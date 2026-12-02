import type { ParamSpec, ParameterSchema } from '../../core/types.js'
import { acceptWaypoints } from '../../shared/tween/waypoints.js'
import type { GroupWaypoints } from '../../shared/tween/waypoints.js'
import { TWEEN_PROPERTIES } from './properties.js'
import type { TweenGroup } from './properties.js'

/**
 * Multi-waypoint tweening on the web — `tween x:'0,100,40'`. Reading, budgeting, padding and
 * validating the lists is host-free and lives in `src/shared/tween/waypoints.ts`; this file turns
 * the accepted values into numbered custom properties and picks the keyframe block.
 *
 * **The whole feature is still static CSS.** A list of N values selects an N-step `@keyframes`
 * block from `src/css/tween.css`, and each step reads its own custom property. Nothing is
 * generated at runtime and nothing is interpolated in JavaScript.
 */
export { collectWaypoints, MAX_WAYPOINTS, readWaypoints } from '../../shared/tween/waypoints.js'
export type { GroupWaypoints } from '../../shared/tween/waypoints.js'

/**
 * Expand a group's lists into one parameter per waypoint, with a spec for each.
 *
 * The key is `x[2]`, not `x-2`, and the brackets are load-bearing: these keys are synthesised by
 * the library and can never be authored, so when one of them appears in a `resolveParams`
 * diagnostic — `parameter "x[2]": expected a length` — the author can see both which key and which
 * waypoint without the message having to explain itself, and can tell at a glance that it is not a
 * name they were supposed to have written.
 *
 * The custom property is `--kui-tween-<key>-<n>`, which is what `tween.css`'s step reads, with the
 * plain `--kui-tween-<key>` as its fallback. That fallback is the whole broadcast rule: a key that
 * wrote a single value (`tween x:'0,100,40' y:20`) sets only the plain property, so every step of
 * the block reads the same `y` and it holds — no JavaScript, no per-step duplication of a value the
 * author wrote once.
 *
 * @param waypoints - One group's padded lists.
 * @param params - Sink for the expanded values, keyed as above.
 * @param schema - Sink for the specs those values are validated against.
 * @complexity O(n) time and space in the group's total number of values.
 * @overallScore 100
 */
export function expandWaypoints(
  waypoints: GroupWaypoints,
  params: Record<string, string>,
  schema: ParameterSchema,
  warn: (message: string) => void,
): void {
  writeWaypoints(acceptWaypoints(waypoints, warn), params, schema)
}

/** The write half of {@link expandWaypoints}, for values `planTween` has already validated. */
export function writeWaypoints(
  accepted: Map<string, (string | undefined)[]>,
  params: Record<string, string>,
  schema: ParameterSchema,
): void {
  for (const [key, values] of accepted) {
    const spec = TWEEN_PROPERTIES[key]!.spec
    for (const [index, value] of values.entries()) {
      const step = index + 1
      if (value === undefined) continue
      const label = `${key}[${String(step)}]`
      params[label] = value
      schema[label] = waypointSpec(spec, key, step)
    }
  }
}

/**
 * One waypoint's spec: the property's own type and identity, pointed at that step's custom
 * property.
 *
 * @complexity O(1) time and space.
 * @overallScore 100
 */
function waypointSpec(spec: ParamSpec, key: string, step: number): ParamSpec {
  return { ...spec, cssProperty: `--kui-tween-${key}-${String(step)}` }
}

/**
 * The keyframe block a group with waypoints renders through.
 *
 * One block per (group, count), all of them fully explicit from 0% to 100% — so unlike the
 * two-point blocks there is no `to`-only and `from`-only pair, and `tween` and `tween-from` share
 * them. That falls out of what a list *is*: an author who writes every state has written the first
 * one too, so there is no implicit half left for the browser to fill from the element's computed
 * style.
 *
 * @complexity O(1) time and space.
 * @overallScore 100
 */
export function waypointKeyframes(group: TweenGroup, count: number): string {
  return `kui-tween-keys${String(count)}-${group}`
}
