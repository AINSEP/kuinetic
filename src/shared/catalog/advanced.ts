import { SHADERS_PRESETS } from '../shader/options.js'
import type { TierCatalog } from './tier.js'

/**
 * The advanced tier (`registerAdvanced`). Only the shader presets have a host-free descriptor; the
 * `shaders` primitive's schema is shared as `SHADER_PARAMETERS` but its channels and activations
 * live with the WebGL renderer, so no primitive descriptor can be built for it without inventing
 * them. Audio, camera, fluid, particle and scene names keep their descriptors in web code.
 */
export const ADVANCED_TIER_CATALOG: TierCatalog = { primitives: [], presets: SHADERS_PRESETS, tracks: [] }
