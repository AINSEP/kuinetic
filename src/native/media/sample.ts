import type { SharedValue } from 'react-native-reanimated'
import type { StepSample } from '../playhead/sample.js'

export interface Paint<T> {
  step: number
  track: T
}

export interface MediaPlayback {
  samples: SharedValue<StepSample[]>
  reduced: boolean
}

const BEFORE: StepSample = { state: 'before', progress: 0 }

export function paintSample(samples: StepSample[], step: number): StepSample {
  'worklet'
  return samples[step] ?? BEFORE
}

export function activePaint<T>(paints: Paint<T>[], samples: StepSample[]) {
  'worklet'
  let current = paints[0]!
  for (const paint of paints) {
    if (paintSample(samples, paint.step).state !== 'before') current = paint
  }
  return current
}

export function mix(a: number, b: number, p: number) {
  'worklet'
  return a + (b - a) * p
}
