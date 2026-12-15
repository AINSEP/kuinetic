import { MODEL_3D_DESCRIPTOR, MODEL_3D_PRESET } from '../geometry/three-d/model-descriptor.js'
import type { TierCatalog } from '../motion/descriptors.js'

export const THREE_D_TIER_CATALOG: TierCatalog = {
  primitives: [MODEL_3D_DESCRIPTOR],
  presets: [MODEL_3D_PRESET],
  tracks: [],
}
