import type { EffectName as SharedName, Fx as SharedFx, FxStep as SharedStep, FxStepKeys, FxValue } from '../shared/fx.js'
import type { CAMERA_LAYER_PARAMETERS, CAMERA_PARAMETERS } from '../shared/scene/camera.js'
import type { SCENE_PARAMETERS, SCENE_STEP_PARAMETERS } from '../shared/scene/scenes.js'
import type { AUDIO_PARAMETERS } from '../shared/simulation/audio.js'

type AdvancedParameters = {
  'audio-source': typeof AUDIO_PARAMETERS
  'audio-reactive': typeof AUDIO_PARAMETERS
  'audio-mic': typeof AUDIO_PARAMETERS
  scene: Omit<typeof SCENE_PARAMETERS, 'duration'>
  'scene-step': typeof SCENE_STEP_PARAMETERS
  'camera-scene': typeof CAMERA_PARAMETERS
  'camera-layer': typeof CAMERA_LAYER_PARAMETERS
}
type AdvancedName = keyof AdvancedParameters

export type EffectName = SharedName | AdvancedName
export type FxStep<N extends string = EffectName> = N extends AdvancedName
  ? { readonly effect: N } & FxStepKeys & Partial<Record<keyof AdvancedParameters[N], FxValue>>
  : SharedStep<N>
export type Fx = SharedFx | AdvancedName | FxStep<AdvancedName> | readonly FxStep[]
