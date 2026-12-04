import type { Primitive } from '../../core/types.js'
import type { PrimitiveDescriptor } from '../../shared/motion/descriptors.js'
import { cssPrimitive } from '../shared.js'

export { presetFromDescriptor } from '../../core/descriptor-bindings.js'

/**
 * The web half of a descriptor: the `Primitive` and `Preset` rows the registry takes, built from
 * the shared description plus what only the web knows (the CSS renderer, and the keyframe ident a
 * stylesheet looks the track up by, which is the track's id).
 */

/** A `css-keyframes` primitive from its descriptor. */
export function primitiveFromDescriptor(descriptor: PrimitiveDescriptor): Primitive {
  return cssPrimitive(descriptor.id, [...descriptor.channels], {
    parameters: descriptor.parameters, // `cssPrimitive` deep-copies it
    // Each row gets its own copy of the timelines on purpose: rows must never propagate by mutation.
    ...(descriptor.timelines ? { timelines: [...descriptor.timelines] } : {}),
    ...(descriptor.activations ? { activations: [...descriptor.activations] } : {}),
    ...(descriptor.reducedMotion ? { reducedMotion: descriptor.reducedMotion } : {}),
    ...(descriptor.perfClass ? { perfClass: descriptor.perfClass } : {}),
  })
}
