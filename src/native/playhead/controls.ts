import type { FrameCallback, SharedValue } from 'react-native-reanimated'
import { scheduleOnUI } from 'react-native-worklets'
import type { Reporter } from '../diagnostics.js'
import type { KuiController } from './index.js'
import type { Plan } from './sample.js'

export type PlayheadState = 'idle' | 'running' | 'paused' | 'finished'

/** JS-thread bookkeeping that outlives a render: the run counter, listeners, frame handle, reporter. */
export interface Host {
  /** Bumped by every play, restart and cancel, so a finish still in flight can tell it is stale. */
  runs: number
  listeners: Set<() => void>
  frame: FrameCallback | undefined
  reporter: Reporter
}

/** What the controls act on: the UI-thread shared values and the JS-side host. */
export interface Core {
  plan: Plan
  host: Host
  frame: FrameCallback
  elapsed: SharedValue<number>
  state: SharedValue<PlayheadState>
  speed: SharedValue<number>
  direction: SharedValue<number>
  runId: SharedValue<number>
}

type Transport = Pick<KuiController, 'play' | 'pause' | 'restart' | 'cancel' | 'reverse'>
type Tuning = Pick<KuiController, 'rate' | 'seek' | 'onComplete'>

/** Each control mutates the shared values in a UI-thread worklet, so it never reads them from JS. */
export function transport({ plan, host, frame, elapsed, state, direction, runId }: Core): Transport {
  const span = plan.spanMs
  const begin = () => {
    host.runs += 1
    return host.runs
  }
  return {
    play() {
      const id = begin()
      scheduleOnUI(() => {
        'worklet'
        runId.value = id
        if (state.value === 'running') return
        const forward = direction.value > 0
        // Resuming at the edge it was heading for starts over from the other end.
        if (span !== null && (forward ? elapsed.value >= span : elapsed.value <= 0)) elapsed.value = forward ? 0 : span
        state.value = 'running'
      })
      frame.setActive(true)
    },
    pause() {
      scheduleOnUI(() => {
        'worklet'
        if (state.value === 'running') state.value = 'paused'
      })
      frame.setActive(false)
    },
    restart() {
      const id = begin()
      scheduleOnUI(() => {
        'worklet'
        direction.value = 1
        elapsed.value = 0
        state.value = 'running'
        runId.value = id
      })
      frame.setActive(true)
    },
    cancel() {
      begin()
      scheduleOnUI(() => {
        'worklet'
        direction.value = 1
        elapsed.value = 0
        state.value = 'idle'
      })
      frame.setActive(false)
    },
    reverse() {
      scheduleOnUI(() => {
        'worklet'
        direction.value = -direction.value
      })
    },
  }
}

export function tuning({ plan, host, elapsed, state, speed }: Core): Tuning {
  const span = plan.spanMs
  return {
    rate(next) {
      if (!(next > 0 && next < Infinity)) {
        if (__DEV__) host.reporter.warn(`rate(${next}) ignored: the rate must be a number above 0`)
        return
      }
      speed.value = next
    },
    seek(at) {
      if (span === null || !Number.isFinite(at)) {
        if (__DEV__) host.reporter.warn('seek ignored: it needs a finite declaration (no repeat:infinite) and a finite progress')
        return
      }
      const to = Math.min(Math.max(at, 0), 1) * span
      scheduleOnUI(() => {
        'worklet'
        elapsed.value = to
        if (state.value !== 'running') state.value = 'paused'
      })
    },
    onComplete(listener) {
      host.listeners.add(listener)
      return () => {
        host.listeners.delete(listener)
      }
    },
  }
}
