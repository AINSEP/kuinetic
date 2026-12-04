import type { ParameterSchema } from '../../types.js'
import type { JavascriptPrimitiveDescriptor, PresetDescriptor } from '../../motion/descriptors.js'
import { MODEL_AXES, MODEL_LIGHT_RIGS } from './model.js'

export const MODEL_3D_PARAMETERS: ParameterSchema = {
  /**
   * The glTF/GLB URL. `text` is correct and honest about itself: it validates nothing, is consumed
   * only by JS, and `resolveParams` drops it before the stylesheet. A URL is the case that names.
   */
  src: { type: 'text', default: '', cssProperty: '--kui-model-src' },
  /**
   * **Total** turn across the element's scroll pass, not a rate: `spin:360deg` is one full turn
   * from entering to leaving. A real CSS unit, so it obeys the standing rule that normalised
   * scalar ranges are ruled out.
   */
  spin: { type: 'angle', default: '0deg', cssProperty: '--kui-model-spin' },
  axis: { type: 'keyword', default: 'y', keywords: MODEL_AXES, cssProperty: '--kui-model-axis' },
  /** Camera elevation. Positive is above, looking down — the carousel's exact convention. */
  tilt: { type: 'angle', default: '0deg', cssProperty: '--kui-model-tilt' },
  /**
   * Named rigs, not coordinates. A designer says "studio lighting"; nobody hand-places three
   * lights in an HTML attribute.
   */
  light: {
    type: 'keyword',
    default: 'studio',
    keywords: MODEL_LIGHT_RIGS,
    cssProperty: '--kui-model-light',
  },
  /** Names an element already inside the host to use as the fallback. The preferred spelling. */
  target: { type: 'text', default: '', cssProperty: '--kui-target' },
  /** Still-image URL, for an author with no element to point at.  */
  poster: { type: 'text', default: '', cssProperty: '--kui-model-poster' },
}

export const MODEL_3D_HOST_STYLE = [
  ['position', 'relative'],
  ['isolation', 'isolate'],
] as const

export const MODEL_3D_DESCRIPTOR: JavascriptPrimitiveDescriptor = {
  id: 'model-3d',
  channels: MODEL_3D_HOST_STYLE.map(([property]) => property),
  parameters: MODEL_3D_PARAMETERS,
  timelines: ['view', 'scroll', 'time'],
  activations: ['load', 'enter'],
  defaultActivation: 'load',
  perfClass: 'continuous',
  reducedMotion: 'disable',
}

export const MODEL_3D_PRESET: PresetDescriptor = { name: MODEL_3D_DESCRIPTOR.id, primitive: MODEL_3D_DESCRIPTOR.id }
