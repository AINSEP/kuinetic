import type { TierCatalog } from './tier.js'

/**
 * The opt-in 3D tier (`register3D`) registers one name, `model-3d`, and every fact about it (its
 * parameters, activations and renderer) is written beside the WebGL code that draws it, so the
 * shared catalog has no descriptor to give. The shared half of `model-3d` is the settings
 * arithmetic in `geometry/three-d/model.ts`, which is not a descriptor.
 */
export const THREE_D_TIER_CATALOG: TierCatalog = { primitives: [], presets: [], tracks: [] }
