import { useCallback, useContext, useEffect, useMemo, useRef } from 'react'
import { useDerivedValue, useFrameCallback, useSharedValue } from 'react-native-reanimated'
import type { FrameInfo, SharedValue } from 'react-native-reanimated'
import { scheduleOnRN } from 'react-native-worklets'
import type { KuiDeclaration } from '../context.js'
import type { PlayheadState } from './controls.js'
import { KuiContext } from '../context.js'
import { transport, tuning } from './controls.js'
import type { Host } from './controls.js'
import { buildPlan, normalizedProgress, sampleDeclaration } from './sample.js'
import type { StepSample } from './sample.js'

export type { StepSample } from './sample.js'
export type { PlayheadState } from './controls.js'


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

/**
 * The playhead for a declaration: shared values on the UI thread, a frame callback that advances
 * them while running, and the controls. `autoplay` plays on mount (and again when the declaration
 * changes); a host with `motion` leaves that to its controller.
 */
export function usePlayhead(declaration: KuiDeclaration | undefined, autoplay: boolean): KuiController {
  const { reporter } = useContext(KuiContext)
  const compiled = declaration?.compiled
  const { plan, warnings } = useMemo(() => {
    const messages: string[] = []
    return { plan: buildPlan(compiled, (message) => messages.push(message)), warnings: messages }
  }, [compiled])
  const elapsed = useSharedValue(0)
  const state = useSharedValue<PlayheadState>('idle')
  const speed = useSharedValue(1)
  const direction = useSharedValue(1)
  const runId = useSharedValue(0)
  const host = useRef<Host>({ runs: 0, listeners: new Set(), frame: undefined, reporter }).current
  host.reporter = reporter

  // Runs on the JS thread when a run ends. A restart or cancel since then makes `id` stale.
  const finish = useCallback((id: number) => {
    if (id !== host.runs) return
    host.frame!.setActive(false)
    for (const listener of [...host.listeners]) listener()
  }, [host])

  const frame = useFrameCallback(useCallback((info: FrameInfo) => {
    'worklet'
    if (state.value !== 'running') return
    const forward = direction.value > 0
    const next = elapsed.value + (info.timeSincePreviousFrame ?? 0) * speed.value * direction.value
    const edge = forward ? plan.spanMs : 0
    const done = edge !== null && (forward ? next >= edge : next <= edge)
    elapsed.value = done ? edge : next
    if (done) {
      state.value = 'finished'
      scheduleOnRN(finish, runId.value)
    }
  }, [plan, finish, elapsed, state, speed, direction, runId]), false)
  host.frame = frame

  const progress = useDerivedValue(() => normalizedProgress(plan.spanMs, elapsed.value))
  const samples = useDerivedValue(() => sampleDeclaration(plan, elapsed.value))

  const controller = useMemo((): KuiController => {
    const core = { plan, host, frame, elapsed, state, speed, direction, runId }
    return { ...transport(core), ...tuning(core), elapsed, progress, state, samples, declaration }
  }, [plan, host, frame, elapsed, progress, state, samples, speed, direction, runId, declaration])

  useEffect(() => {
    if (__DEV__) for (const message of warnings) reporter.warn(message)
  }, [warnings, reporter])
  useEffect(() => {
    controller.cancel()
    if (autoplay && declaration) controller.play()
  }, [controller, autoplay, declaration])
  // Detach: stop the frame callback and drop completion listeners.
  useEffect(() => () => {
    host.runs += 1
    host.frame!.setActive(false)
    host.listeners.clear()
  }, [host])
  return controller
}
