import type { EffectName as SharedName, Fx as SharedFx, FxStep as SharedStep, FxStepKeys, FxValue } from '../shared/fx.js'
import type { AUDIO_PARAMETERS } from '../shared/simulation/audio.js'

type AudioName = 'audio-source' | 'audio-reactive' | 'audio-mic'
type AudioParams = Partial<Record<keyof typeof AUDIO_PARAMETERS, FxValue>>

export type EffectName = SharedName | AudioName
export type FxStep<N extends string = EffectName> = N extends AudioName
  ? { readonly effect: N } & FxStepKeys & AudioParams
  : SharedStep<N>
export type Fx = SharedFx | AudioName | FxStep<AudioName> | readonly FxStep[]
