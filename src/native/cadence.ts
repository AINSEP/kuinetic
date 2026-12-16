import { useContext, useLayoutEffect } from 'react'
import { cadenceAction, clampPeriod, everyToMs, MIN_PERIOD_MS } from '../shared/timing/cadence.js'
import type { Director } from './activation.js'
import { KuiContext, KuiPlaybackScope } from './context.js'
import { deviceAllowsMotion, deviceSnapshot, useDevice } from './device.js'
import { cadenceState } from './playhead/index.js'
import type { KuiController } from './playhead/index.js'

export function cadencePeriod(every: string | undefined): { period: number; warnings?: string[] } {
  if (every === undefined) return { period: 0 }
  const authored = everyToMs(every)
  const period = clampPeriod(authored)
  if (period <= 0) return { period: 0, warnings: ['every: needs a period above zero, such as every:3s; no cadence started'] }
  if (period !== authored) return { period, warnings: [`every: minimum is ${MIN_PERIOD_MS / 1000}s; clamped to ${period / 1000}s`] }
  return { period }
}

interface CadenceOptions {
  active: boolean
  period: number
  onscreen: boolean
  playhead: KuiController
  director: Pick<Director, 'forward' | 'restart'>
  finite: boolean
  cycle?: () => void
}

/** Run one timer per eligible attachment. After a hold the next tick needs a full period. */
export function useCadence({ active, period, onscreen, playhead, director, finite, cycle }: CadenceOptions): void {
  const { focused } = useContext(KuiContext)
  const { paused } = useContext(KuiPlaybackScope)
  const device = useDevice()
  const eligible = active && period > 0 && !device.reducedMotion && deviceAllowsMotion(device, onscreen && focused, paused)
  useLayoutEffect(() => {
    if (!eligible) return
    let timer = globalThis.setTimeout(tick, period)
    return () => globalThis.clearTimeout(timer)

    function tick() {
      timer = globalThis.setTimeout(tick, period)
      // An OS event can arrive before React commits the effect cleanup.
      const current = deviceSnapshot()
      if (!deviceAllowsMotion(current, true) || current.reducedMotion) return
      const state = cadenceState(playhead)
      if (state === 'paused') return
      const status = state === 'idle' ? 'ready' : 'active'
      const action = cadenceAction(status, cycle !== undefined, [{ status, done: finite ? state === 'finished' : undefined }])
      if (action === 'activate') director.forward()
      else if (action === 'cycle') cycle!()
      else if (action === 'replay') director.restart()
    }
  }, [eligible, period, playhead, director, finite, cycle])
}
