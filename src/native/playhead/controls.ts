import type { FrameCallback, SharedValue } from 'react-native-reanimated'
import { scheduleOnUI } from 'react-native-worklets'
import type { Reporter } from '../diagnostics.js'
import type { KuiController } from './index.js'
import type { Plan } from './sample.js'

export type PlayheadState = 'idle' | 'running' | 'paused' | 'finished'

/** JS-thread bookkeeping that outlives a render: the run counter, listeners, frame handle, reporter. */
export interface Host {
  plan: Plan
  /** Bumped by every play, restart and cancel, so a finish still in flight can tell it is stale. */
  runs: number
  cancellations: number
  listeners: Set<() => void>
  intentListeners: Set<() => void>
  frame: FrameCallback | undefined
  reporter: Reporter
  /** The app is backgrounded or the screen unfocused: the frame loop stays off and `play` only arms it. */
  held: boolean
  awaitingTextLayout: boolean
  pendingStart?: () => void
  /** A run is going (started and not paused, finished or cancelled), so releasing a hold restarts the frame loop. */
  live: boolean
  /** Explicit pause, independent of whether the device is holding the run. */
  paused: boolean
  /** The current run has completed (or settled), so a settle that follows it must not complete again. */
  done: boolean
  /** Direction requested on JS, including a reverse queued for the UI thread. */
  forward: boolean
  /** Last effective speed requested on JS. Direction is tracked independently. */
  rate: number
  /** Reduced motion: `settle` jumps to the end; a number runs the whole declaration in that many ms. */
  reduce: 'settle' | number | undefined
  /** Lead-in (ms) a run starting from 0 waits before the declaration begins: the parent cascade's offset. */
  delayMs: number
}

/** What the controls act on: the UI-thread shared values and the JS-side host. */
export interface Core {
  host: Host
  frame: FrameCallback
  elapsed: SharedValue<number>
  boost: SharedValue<number>
  state: SharedValue<PlayheadState>
  speed: SharedValue<number>
  direction: SharedValue<number>
  runId: SharedValue<number>
}

type Transport = Pick<KuiController, 'play' | 'pause' | 'restart' | 'cancel' | 'reverse'>
type Tuning = Pick<KuiController, 'rate' | 'seek' | 'onComplete'>

/** Continuous inputs follow JS transport intent even after the timed tracks finish. */
function publishIntent(host: Host) {
  for (const listener of host.intentListeners) listener()
}

/**
 * Reduced motion's `disable`: jump to the end the playhead is heading for (the start, when
 * reversing) and complete at once. A loop rests where its finite steps end. A recycled row
 * uses the full finite span and settles silently.
 */
export function settleRun({ host, frame, elapsed, state, direction, runId }: Core, forward = false, notify = true): void {
  host.runs += 1
  const id = host.runs
  host.done = true
  host.live = false
  if (forward) host.forward = true
  const { restMs, spanMs } = host.plan
  const rest = notify ? restMs : spanMs ?? restMs
  scheduleOnUI(() => {
    'worklet'
    runId.value = id
    if (forward) direction.value = 1
    elapsed.value = direction.value > 0 ? rest : 0
    state.value = 'finished'
  })
  frame.setActive(false)
  publishIntent(host)
  if (notify) for (const listener of Array.from(host.listeners)) listener()
}

/** Cancel and reverse. */
function rewinds({ host, frame, elapsed, state, direction, runId }: Core, begin: () => number): Pick<KuiController, 'cancel' | 'reverse'> {
  return {
    cancel() {
      host.cancellations += 1
      host.pendingStart = undefined
      const id = begin()
      host.forward = true
      scheduleOnUI(() => {
        'worklet'
        direction.value = 1
        elapsed.value = 0
        state.value = 'idle'
        runId.value = id
      })
      host.live = false
      host.paused = false
      frame.setActive(false)
      publishIntent(host)
    },
    reverse() {
      host.forward = !host.forward
      scheduleOnUI(() => {
        'worklet'
        direction.value = -direction.value
      })
    },
  }
}

function pauseRun({ host, frame, state }: Core) {
  host.pendingStart = undefined
  const { interactive } = host.plan
  scheduleOnUI(() => {
    'worklet'
    // A touch simulation remains interactive after its authored time span has ended.
    if (state.value === 'running' || (interactive && state.value === 'finished')) state.value = 'paused'
  })
  host.live = false
  host.paused = true
  frame.setActive(false)
  publishIntent(host)
}

function playFromCurrent({ elapsed, state, direction, runId }: Core, id: number, span: number | null, lead: number) {
  scheduleOnUI(() => {
    'worklet'
    runId.value = id
    if (state.value === 'running') return
    const forward = direction.value > 0
    // Resuming at the edge it was heading for starts over from the other end; a fresh run waits its lead-in.
    if (span !== null && (forward ? elapsed.value >= span : elapsed.value <= 0)) elapsed.value = forward ? lead : span
    else if (forward && state.value === 'idle') elapsed.value = lead
    state.value = 'running'
  })
}

/** Each control mutates the shared values in a UI-thread worklet, so it never reads them from JS. */
export function transport(core: Core): Transport {
  const { host, frame, elapsed, state, direction, runId } = core
  const begin = () => {
    host.runs += 1
    host.done = false
    return host.runs
  }
  const start = () => {
    host.live = true
    if (!host.held) frame.setActive(true)
    publishIntent(host)
  }
  const controls: Transport = {
    play() {
      if (host.awaitingTextLayout) {
        host.pendingStart = controls.play
        return
      }
      host.paused = false
      if (host.reduce === 'settle') return settleRun(core)
      const span = host.plan.spanMs
      const id = begin()
      // Subtracting the delay keeps elapsed at +0 when there is no lead-in.
      const lead = 0 - host.delayMs
      playFromCurrent(core, id, span, lead)
      start()
    },
    pause: () => pauseRun(core),
    restart() {
      if (host.awaitingTextLayout) {
        host.pendingStart = controls.restart
        return
      }
      host.paused = false
      host.forward = true
      if (host.reduce === 'settle') return settleRun(core, true)
      const id = begin()
      const lead = 0 - host.delayMs
      scheduleOnUI(() => {
        'worklet'
        direction.value = 1
        elapsed.value = lead
        state.value = 'running'
        runId.value = id
      })
      start()
    },
    ...rewinds(core, begin),
  }
  return controls
}

export function tuning({ host, elapsed, state, speed }: Core): Tuning {
  return {
    rate(next) {
      if (!(next > 0 && next < Infinity)) {
        if (__DEV__) host.reporter.warn(`rate(${next}) ignored: the rate must be a number above 0`)
        return
      }
      host.rate = next
      speed.value = next
    },
    seek(at) {
      const span = host.plan.spanMs
      if (span === null || !Number.isFinite(at)) {
        if (__DEV__) host.reporter.warn('seek ignored: it needs a finite declaration (no repeat:infinite) and a finite progress')
        return
      }
      const to = Math.min(Math.max(at, 0), 1) * span
      if (!host.live) host.paused = true
      scheduleOnUI(() => {
        'worklet'
        elapsed.value = to
        if (state.value !== 'running') state.value = 'paused'
      })
      publishIntent(host)
    },
    onComplete(listener) {
      host.listeners.add(listener)
      return () => {
        host.listeners.delete(listener)
      }
    },
  }
}
