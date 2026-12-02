import type { Preset, Primitive } from '../../core/types.js'
import type { PresetDescriptor, PrimitiveDescriptor } from '../../shared/motion/descriptors.js'
import { cssPrimitive } from '../shared.js'

/**
 * The web half of a descriptor: the `Primitive` and `Preset` rows the registry takes, built from
 * the shared description plus what only the web knows (the CSS renderer, and the keyframe ident a
 * stylesheet looks the track up by, which is the track's id).
 */

/** A `css-keyframes` primitive from its descriptor. */
export function primitiveFromDescriptor(descriptor: PrimitiveDescriptor): Primitive {
  return cssPrimitive(descriptor.id, [...descriptor.channels], {
    parameters: descriptor.parameters,
    ...(descriptor.timelines ? { timelines: [...descriptor.timelines] } : {}),
    ...(descriptor.activations ? { activations: [...descriptor.activations] } : {}),
    ...(descriptor.reducedMotion ? { reducedMotion: descriptor.reducedMotion } : {}),
    ...(descriptor.perfClass ? { perfClass: descriptor.perfClass } : {}),
  })
}

/** A preset row from its descriptor. The track id doubles as the stylesheet's `@keyframes` name. */
export function presetFromDescriptor(descriptor: PresetDescriptor): Preset {
  const { name, primitive, track, params, cloak, phase } = descriptor
  return {
    name,
    primitive,
    ...(track ? { keyframes: track } : {}),
    ...(params ? { params: { ...params } } : {}),
    ...(cloak ? { cloak } : {}),
    ...(phase ? { phase } : {}),
  }
}
