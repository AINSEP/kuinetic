import type { KuiController, StepSample } from '../playhead/index.js'

export interface Paint<T> {
  mark: T
  step: number
}

export interface Layer<T> {
  paints: Paint<T>[]
  samples: KuiController['samples']
  settle: boolean
}

/** Paints are in scheduled order, while step indices still address the original sample slots. */
export function paintAt<T>(paints: Paint<T>[], samples: StepSample[], settle: boolean) {
  'worklet'
  let current = paints[0]!
  for (const paint of paints) {
    if (samples[paint.step]?.state === 'before') continue
    current = paint
  }
  const progress = settle ? 1 : samples[current.step]?.progress ?? 0
  return { mark: current.mark, progress }
}
