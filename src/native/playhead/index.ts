import { useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useSyncExternalStore } from 'react'
import { useAnimatedReaction, useDerivedValue, useFrameCallback, useSharedValue } from 'react-native-reanimated'
import type { FrameInfo, SharedValue } from 'react-native-reanimated'
import { scheduleOnRN, scheduleOnUI } from 'react-native-worklets'
import { restoredRate, slowedRate } from '../../shared/showcase/controls.js'
import type { ReducedMotionPolicy } from '../../shared/types.js'
import type { CompiledDeclaration, PlaybackBinding } from '../compile/index.js'
import type { Reporter } from '../diagnostics.js'
import type { KuiDeclaration } from '../context.js'
import type { Core, Host, PlayheadState } from './controls.js'
import { KuiContext, KuiPlaybackScope, useWarnings } from '../context.js'
import { deviceAllowsMotion, useDevice } from '../device.js'
import { settleRun, transport, tuning } from './controls.js'
import { buildPlan, normalizedProgress, sampleDeclaration } from './sample.js'
import type { Plan, StepSample } from './sample.js'

export type { StepSample } from './sample.js'
export type { PlayheadState } from './controls.js'


/**
 * What reduced motion does to the playhead. `disable` settles (jump to the end, complete once);
 * `shorten` runs the whole declaration in 1ms, like web's `animation-duration: 1ms`; `crossfade`
 * in 200ms, the length of web's `kui-in` fade. The fade itself is a style, left to row 8.
 */
const REDUCED_MS: Readonly<Record<ReducedMotionPolicy, 'settle' | number>> = { disable: 'settle', shorten: 1, crossfade: 200 }

/**
 * Controls and readouts for one declaration, returned by `useKui` and attached with
 * `motion={controller}`. One UI-thread playhead (elapsed ms) drives every step.
 */
export interface KuiController {
  play(): void
  pause(): void
  /** Forward from 0, playing. */
  restart(): void
  /** Back to 0 and idle, forward again. */
  cancel(): void
  /** Flip direction; a running playhead turns around and finishes at 0. */
  reverse(): void
  /** Playback speed multiplier, above 0. */
  rate(speed: number): void
  /** Jump to `progress` (0 to 1) of the whole span. A no-op, with a dev diagnostic, when the declaration never ends. */
  seek(progress: number): void
  /** Called on the JS thread each time playback runs out (forward at the end, reverse at 0). Returns an unsubscribe. */
  onComplete(listener: () => void): () => void
  /** Whole-declaration playhead, ms. */
  readonly elapsed: SharedValue<number>
  /** `elapsed` over the span, 0 to 1; `undefined` when the declaration never ends. */
  readonly progress: SharedValue<number | undefined>
  readonly state: SharedValue<PlayheadState>
  /** Per-step eased progress and phase, in compiled order. Row 8 maps these to styles. */
  readonly samples: SharedValue<StepSample[]>
  readonly declaration: KuiDeclaration | undefined
}

type VisibleBinding = PlaybackBinding & { visible: boolean; rate?: number; scope?: symbol }

const INTERNAL = Symbol('nativePlayhead')
type NativeController = KuiController & {
  [INTERNAL]: {
    restore(): void; state(): PlayheadState; bindings: ReturnType<typeof bindingStore>
    releaseHoverLoop(): boolean
    cancellation(): number; forward(): boolean; direction: SharedValue<number>; intent: ReturnType<typeof transportIntent>; runId: SharedValue<number>; generation(): number
  }
}

function transportIntent(host: Host) {
  return {
    getSnapshot: () => !host.paused && (host.live || host.done) ? host.runs : 0,
    subscribe(listener: () => void) {
      host.intentListeners.add(listener)
      return () => { host.intentListeners.delete(listener) }
    },
  }
}

export function playbackIntent(playhead: KuiController) {
  return (playhead as NativeController)[INTERNAL].intent
}

/** Keep one transport for all attached hosts, including steps only some of them can paint. */
export function usePlayheadBinding(motion: KuiController | undefined, compiled: CompiledDeclaration | undefined, visible: boolean) {
  const { paused, rate, id } = useContext(KuiPlaybackScope)
  const mask = compiled?.steps.map((step) => {
    if (step.support === 'supported') return '1'
    return step.omitFromSequence ? 'x' : '0'
  }).join('')
  const awaitingTextLayout = compiled?.awaitingTextLayout
  const encoded = JSON.stringify(compiled?.steps.map((step) =>
    (step.renderer === 'split' || step.renderer === 'text-playback') && step.endMs !== null ? step.durationMs : null))
  useLayoutEffect(() => {
    if (motion && mask !== undefined) return (motion as NativeController)[INTERNAL].bindings.attach({ mask, durations: JSON.parse(encoded!), visible: visible && !paused, awaitingTextLayout, rate, scope: id })
  }, [motion, mask, encoded, visible, awaitingTextLayout, paused, rate, id])
}

/** Reapply a retained row's finished pose without starting or completing a run. */
export function restorePlayhead(playhead: KuiController): void {
  (playhead as NativeController)[INTERNAL].restore()
}

/** Read transport intent on JS, including controls queued for the UI thread. */
export function cadenceState(playhead: KuiController): PlayheadState {
  return (playhead as NativeController)[INTERNAL].state()
}

export function playbackForward(playhead: KuiController): boolean {
  return (playhead as NativeController)[INTERNAL].forward()
}

function trimHoverLoop({ host, elapsed }: Core, cancel: () => void): boolean {
  const { gatedHoverLoop, restMs } = host.plan
  if (!gatedHoverLoop) return false
  if (restMs === 0) {
    cancel()
    return true
  }
  scheduleOnUI(() => {
    'worklet'
    elapsed.value = Math.min(elapsed.value, restMs)
  })
  return false
}

/** Drop invisible beam laps before a hover-pair exit. Returns true if no reverse is needed. */
export function releaseHoverLoop(playhead: KuiController): boolean {
  return (playhead as NativeController)[INTERNAL].releaseHoverLoop()
}

export function playbackDirection(playhead: KuiController): SharedValue<number> {
  return (playhead as NativeController)[INTERNAL].direction
}

/** Playback generations let JS text distinguish a replay at time zero from an old frame. */
export function playbackRunId(playhead: KuiController): SharedValue<number> {
  return (playhead as NativeController)[INTERNAL].runId
}

/** Check a queued UI message against JS intent, even before a restart reaches the UI. */
export function isPlaybackRun(playhead: KuiController, id: number): boolean {
  return (playhead as NativeController)[INTERNAL].generation() === id
}

/** Focus follows the panel's endpoint, even when a disjoint track is still running. */
export function useForwardEndpoint(playhead: KuiController, end: number | null | undefined, present: boolean, onOpened?: () => void) {
  const attachment = useMemo(() => ({}), [playhead, end, present])
  const latest = useRef<{ attachment?: object; opened: boolean; onOpened?: () => void }>({ opened: false }).current
  useLayoutEffect(() => {
    latest.attachment = attachment
    if (!present) latest.opened = false
    return () => { latest.attachment = undefined }
  }, [attachment, latest, present])
  useLayoutEffect(() => { latest.onOpened = onOpened }, [latest, onOpened])
  const { elapsed, state } = playhead
  const run = playbackRunId(playhead)
  const direction = playbackDirection(playhead)
  const receive = (id: number) => {
    if (latest.attachment !== attachment || latest.opened || !isPlaybackRun(playhead, id) || !playbackForward(playhead)) return
    latest.opened = true
    latest.onOpened?.()
  }
  useAnimatedReaction(() =>
    present && end != null && direction.value > 0 && state.value !== 'idle' && elapsed.value >= end ? run.value : null,
  (id, previous) => {
    if (id !== null && id !== previous) scheduleOnRN(receive, id)
  })
}

/** JS-side cancellation, including a cancel not yet applied on the UI thread. */
export function playbackCancellation(playhead: KuiController): number {
  return (playhead as NativeController)[INTERNAL].cancellation()
}

function transportState(host: Host): PlayheadState {
  if (host.paused) return 'paused'
  if (host.live) return 'running'
  return host.done ? 'finished' : 'idle'
}

/** The JS-side bookkeeping, refreshed each render with the reporter and what the OS and screen say now. */
function useHost(reporter: Reporter, compiled: CompiledDeclaration | undefined, plan: Plan,
  { delayMs, visible, awaitingTextLayout, attached }: { delayMs: number; visible: boolean; awaitingTextLayout: boolean; attached: boolean },
): Host {
  const { focused } = useContext(KuiContext)
  const { paused } = useContext(KuiPlaybackScope)
  const device = useDevice()
  const host = useRef<Host>({
    plan, runs: 0, cancellations: 0, listeners: new Set(), intentListeners: new Set(), frame: undefined, reporter, held: false, awaitingTextLayout: false, live: false, paused: false, done: false, forward: true, rate: 1, reduce: undefined, delayMs,
  }).current
  host.plan = plan
  host.reporter = reporter
  host.delayMs = delayMs
  // Offscreen (an unfocused screen) and hidden (a backgrounded app) are shared's own pause reasons.
  // So is `held`, used here until the OS has said whether reduced motion is on: nothing plays
  // frames it might have to settle, and the policy applies once the answer lands.
  host.awaitingTextLayout = awaitingTextLayout
  host.held = awaitingTextLayout || !deviceAllowsMotion(device, focused && visible, !attached && paused)
  host.reduce = device.reducedMotion && compiled ? REDUCED_MS[compiled.reducedMotion] : undefined
  // Detach: stop the frame callback and drop completion listeners.
  useEffect(() => () => {
    host.runs += 1
    host.frame!.setActive(false)
    host.listeners.clear()
  }, [host])
  return host
}

/**
 * What the OS does to a running playhead. Reduced motion, live: a compressed run speeds up (or
 * back down); `disable` settles a run that is going, once (a host still waiting for its trigger stays idle until `play()`); turning it off replays nothing. Runs
 * after the autoplay effect, which has already settled a host that mounts reduced. Lifecycle: a
 * hold stops the frame loop (elapsed stays); lifting it resumes from there.
 */
function useDeviceEffects(host: Host, boost: SharedValue<number>, core: Core): void {
  const { spanMs } = host.plan
  const { awaitingTextLayout } = host
  useEffect(() => {
    const target = host.reduce
    boost.value = typeof target === 'number' && spanMs ? Math.max(1, spanMs / target) : 1
    if (!awaitingTextLayout && target === 'settle' && host.live) settleRun(core)
  }, [host.reduce, spanMs, boost, core, host, awaitingTextLayout])
  useEffect(() => {
    if (awaitingTextLayout) return
    const start = host.pendingStart
    host.pendingStart = undefined
    start?.()
  }, [awaitingTextLayout, host])
  useEffect(() => {
    if (host.held) host.frame!.setActive(false)
    else if (host.live) host.frame!.setActive(true)
  }, [host.held, host])
}

function useInitialPlayback(controller: KuiController, autoplay: boolean): void {
  // Initialize before a row attaches its controller and reads cached viewability in an effect.
  useLayoutEffect(() => controller.cancel(), [controller, autoplay])
  useEffect(() => {
    if (autoplay && controller.declaration) controller.play()
  }, [controller, autoplay])
}

function crossScope(hosts: readonly VisibleBinding[]) {
  return hosts.some(({ scope }) => scope !== hosts[0]!.scope)
}

function bindingStore() {
  let hosts: readonly VisibleBinding[] = []
  const listeners = new Set<() => void>()
  function publish(next: readonly VisibleBinding[]) {
    hosts = next
    for (const listener of listeners) listener()
  }
  return {
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    hosts: () => hosts,
    conflict: () => crossScope(hosts),
    attach(binding: VisibleBinding) {
      publish([...hosts, binding])
      return () => publish(hosts.filter(host => host !== binding))
    },
  }
}

const noBindings = bindingStore()

/** A controller cannot meaningfully paint two independently held or slowed scopes. */
export function useCrossScopeMotion(motion: KuiController | undefined) {
  const store = motion ? (motion as NativeController)[INTERNAL].bindings : noBindings
  return useSyncExternalStore(store.subscribe, store.conflict)
}

function useBindings() {
  const store = useMemo(bindingStore, [])
  const hosts = useSyncExternalStore(store.subscribe, store.hosts)
  const conflict = crossScope(hosts)
  useWarnings(conflict ? ['motion: cannot attach one controller across different playback scopes; use separate controllers'] : undefined)
  const painting = hosts.filter(({ mask }) => mask.includes('1'))
  // Visibility changes keep the playback plan stable. Only a host that paints can keep it running.
  const bindingsForPlan = hosts.map(({ mask, durations }) => JSON.stringify({ mask, durations })).sort((a, b) => a.localeCompare(b))
  return { store, attached: hosts.length > 0, encodedBindings: hosts.length ? `[${bindingsForPlan.join(',')}]` : undefined,
    awaitingTextLayout: painting.some((binding) => binding.awaitingTextLayout),
    visible: !conflict && (painting.length === 0 || painting.some(({ visible }) => visible)), rate: conflict ? undefined : painting[0]?.rate }
}

function usePlaybackPlan(
  declaration: KuiDeclaration | undefined, bound: CompiledDeclaration | undefined, encodedBindings: string | undefined,
) {
  const compiled = useMemo(() => {
    if (encodedBindings !== undefined && declaration?.prepared) return declaration.prepared.attachedPlayback(JSON.parse(encodedBindings))
    return bound ?? declaration?.compiled
  }, [bound, declaration, encodedBindings])
  const { plan, warnings } = useMemo(() => {
    const messages: string[] = []
    return { plan: buildPlan(compiled, (message) => messages.push(message)), warnings: messages }
  }, [compiled])
  return { compiled, plan, warnings }
}

function useScopedRate(host: Host, controller: KuiController, compiled: CompiledDeclaration | undefined, bindings: { attached: boolean; rate?: number }) {
  const { rate: scopedRate } = useContext(KuiPlaybackScope)
  const effectiveRate = bindings.attached ? bindings.rate : scopedRate
  const rate = compiled?.scroll ? undefined : effectiveRate
  useLayoutEffect(() => {
    if (rate === undefined) return
    const prior = host.rate
    controller.rate(slowedRate(prior, rate))
    return () => {
      const restored = restoredRate(host.rate, prior, rate)
      if (restored !== null) controller.rate(restored)
    }
  }, [rate, host, controller])
}

function usePlaybackFrame(
  host: Host, plan: Plan, { elapsed, state, speed, boost, direction, runId }: Omit<Core, 'host' | 'frame'>,
) {
  // Runs on the JS thread when a run ends. A restart or cancel since then makes `id` stale.
  const finish = useCallback((id: number) => {
    if (id !== host.runs) return
    host.done = true
    host.live = false
    host.frame!.setActive(false)
    for (const listener of Array.from(host.listeners)) listener()
  }, [host])

  return useFrameCallback(useCallback((info: FrameInfo) => {
    'worklet'
    if (state.value !== 'running') return
    const forward = direction.value > 0
    const next = elapsed.value + (info.timeSincePreviousFrame ?? 0) * speed.value * boost.value * direction.value
    const edge = forward ? plan.spanMs : 0
    const done = edge !== null && (forward ? next >= edge : next <= edge)
    elapsed.value = done ? edge : next
    if (done) {
      state.value = 'finished'
      scheduleOnRN(finish, runId.value)
    }
  }, [plan, finish, elapsed, state, speed, boost, direction, runId]), false)
}

/**
 * The playhead for a declaration: shared values on the UI thread, a frame callback that advances
 * them while running, and the controls. `autoplay` plays on mount (and again when the declaration
 * changes); a host with `motion` leaves that to its controller. `delayMs` is a lead-in before the
 * playhead reaches 0 (a parent cascade's offset): read when a run starts, so a changed delay never
 * replays a host that already ran.
 */
export function usePlayhead(
  declaration: KuiDeclaration | undefined, autoplay: boolean, delayMs = 0,
  { bound, visible = true }: { bound?: CompiledDeclaration; visible?: boolean } = {},
): KuiController {
  const { reporter } = useContext(KuiContext)
  const { store, attached, encodedBindings, visible: bindingVisible, awaitingTextLayout: bindingPending, rate: bindingRate } = useBindings()
  const { compiled, plan, warnings } = usePlaybackPlan(declaration, bound, encodedBindings)
  const elapsed = useSharedValue(0)
  const state = useSharedValue<PlayheadState>('idle')
  const speed = useSharedValue(1)
  const direction = useSharedValue(1)
  const runId = useSharedValue(0)
  const boost = useSharedValue(1)
  const host = useHost(reporter, compiled, plan, { delayMs, visible: visible && bindingVisible, attached, awaitingTextLayout: compiled?.awaitingTextLayout === true || bindingPending })
  const intent = useMemo(() => transportIntent(host), [host])

  const frame = usePlaybackFrame(host, plan, { elapsed, state, speed, boost, direction, runId })
  host.frame = frame

  const progress = useDerivedValue(() => normalizedProgress(plan.spanMs, Math.max(0, elapsed.value)))
  const samples = useDerivedValue(() => sampleDeclaration(plan, Math.max(0, elapsed.value), direction.value))

  const core = useMemo(
    () => ({ host, frame, elapsed, boost, state, speed, direction, runId }),
    [host, frame, elapsed, boost, state, speed, direction, runId],
  )
  const controller = useMemo((): NativeController => {
    const controls = transport(core)
    return {
      ...controls, ...tuning(core), elapsed, progress, state, samples, declaration,
      [INTERNAL]: { restore: () => settleRun(core, true, false), state: () => transportState(host), bindings: store,
        cancellation: () => host.cancellations, forward: () => host.forward, direction, intent, runId, generation: () => host.runs, releaseHoverLoop: () => trimHoverLoop(core, controls.cancel) },
    }
  }, [core, elapsed, progress, state, samples, declaration, host, store, direction, intent, runId])

  useEffect(() => {
    if (__DEV__) for (const message of warnings) reporter.warn(message)
  }, [warnings, reporter])
  useInitialPlayback(controller, compiled?.scroll ? false : autoplay)
  useDeviceEffects(host, boost, core)
  useScopedRate(host, controller, compiled, { attached, rate: bindingRate })
  return controller
}
