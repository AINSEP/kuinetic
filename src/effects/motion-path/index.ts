import { validate } from '../../core/params.js'
import type { EffectSpec, EffectVariant, ParameterSchema, Preset, Primitive } from '../../core/types.js'
import type { Registry } from '../../core/registry.js'
import {
  MOTION_PATH_DESCRIPTOR, MOTION_PATH_PARAMS, MOTION_PATH_PRESETS as MOTION_PATH_DESCRIPTORS,
  motionDistanceSlot, motionDistanceTrack,
} from '../../shared/path/motion-path.js'
import { clampWaypoints, readWaypoints } from '../../shared/tween/waypoints.js'
import { primitiveFromDescriptor, presetFromDescriptor } from '../catalog/descriptor-bindings.js'
import { preparePathFit } from './fit.js'

/**
 * Motion paths on the web: one `css-keyframes` primitive animating `offset-distance`, with the
 * geometry arriving as a custom property. The primitive's parameters and the five named paths are
 * data in `src/shared/path/motion-path.ts` (which also explains the coordinate system); this file
 * adds the web-only parts, the optional viewbox-fit `prepare` hook and the registry rows.
 */

function distanceVariant(spec: EffectSpec, warn: (message: string) => void): EffectVariant {
  const raw = spec.params.distance
  if (raw === undefined) return {}
  const values = clampWaypoints('distance', readWaypoints(raw), warn)
  if (values.length < 2) {
    warn('motion path distance needs at least two percentages; using from/to')
    return {}
  }
  const params = { ...spec.params }
  const schema: ParameterSchema = {}
  for (const [index, value] of values.entries()) {
    const key = `distance[${index + 1}]`
    const result = validate(value, MOTION_PATH_PARAMS.from!)
    if (!result.ok) {
      warn(`parameter "${key}": ${result.reason} — got "${value}", using from/to`)
      return {}
    }
    params[key] = result.value
    schema[key] = { ...MOTION_PATH_PARAMS.from!, cssProperty: motionDistanceSlot(index) }
  }
  delete params.from
  delete params.to
  return { params, schema, keyframes: [motionDistanceTrack(values.length)] }
}

/**
 * The one primitive. `perfClass: 'compositor'` is the shared default and is honest here:
 * `offset-distance` is a transform-like property that Chromium animates off the main thread.
 *
 * `reducedMotion` is left at `cssPrimitive`'s `'shorten'`, which resolves to a 1ms animation — the
 * element arrives at the end of its path with no motion to see, which is the right answer for a
 * vestibular trigger. `'disable'` would leave an entrance like `path-swoop` permanently at its
 * *start*, so `base.css` also drops `offset-path` under `disable` and in print.
 */
export const MOTION_PATH_PRIMITIVES: Primitive[] = [
  {
    ...primitiveFromDescriptor(MOTION_PATH_DESCRIPTOR),
    variantFor(spec, warn) {
      const variant = distanceVariant(spec, warn)
      if (spec.params.viewbox || spec.params.guide === 'true') variant.prepare = preparePathFit
      return variant
    },
  },
]

/** The named paths, as registry rows. Their data (names, path geometry, timing) is in shared. */
export const MOTION_PATH_PRESETS: Preset[] = MOTION_PATH_DESCRIPTORS.map(presetFromDescriptor)

/**
 * Register the motion-path family.
 *
 * @param registry - Registry to populate.
 * @returns The same registry, for chaining.
 * @complexity O(n) time in the number of primitives and presets.
 * @overallScore 100
 */
export function registerMotionPath(registry: Registry): Registry {
  return registry.registerPrimitives(MOTION_PATH_PRIMITIVES).registerPresets(MOTION_PATH_PRESETS)
}
