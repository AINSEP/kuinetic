import type { EffectName as SharedName, FxStep as SharedStep, FxStepKeys } from '../shared/fx.js'
import type { EffectParamsMap } from './fx-params.generated.js'

export type EffectName = SharedName | keyof EffectParamsMap
export type FxStep<N extends string = EffectName> = N extends keyof EffectParamsMap
  ? { readonly effect: N } & FxStepKeys & EffectParamsMap[N]
  : SharedStep<N>
export type Fx = EffectName | (string & {}) | FxStep | readonly FxStep[]
