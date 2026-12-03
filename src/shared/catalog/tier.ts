import type { PresetDescriptor, PrimitiveDescriptor, TrackDescriptor } from '../motion/descriptors.js'

/**
 * The host-free description of one tier of the catalog: every primitive, preset and keyframe track
 * that tier registers, as data. A second renderer can consume a tier without the web registry.
 */
export interface TierCatalog {
  readonly primitives: readonly PrimitiveDescriptor[]
  readonly presets: readonly PresetDescriptor[]
  readonly tracks: readonly TrackDescriptor[]
}
