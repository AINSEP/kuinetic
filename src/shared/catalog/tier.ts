import type { PresetDescriptor, PrimitiveDescriptor, TrackDescriptor } from '../motion/descriptors.js'

/**
 * The host-free primitives, presets and fixed keyframe tracks of one tier. Tween presets select
 * tracks using their declared direction and the shared tween vocabulary.
 */
export interface TierCatalog {
  readonly primitives: readonly PrimitiveDescriptor[]
  readonly presets: readonly PresetDescriptor[]
  readonly tracks: readonly TrackDescriptor[]
}
