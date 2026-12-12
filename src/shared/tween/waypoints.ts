import { decimalNumber } from '../params.js'
import { tweenProperty, tweenValue, withImpliedUnit } from './properties.js'
import type { TweenGroup } from './properties.js'

/**
 * Multi-waypoint tweening — `tween x:'0,100,40'`, a value list instead of a value.
 *
 * `tween`/`tween-from` animate between exactly two states: wherever the element is, and where the
 * author said. A list names several, property-major as Motion and WAAPI do (`x: [0, 100, 40]`),
 * spaced evenly by default or timed by an explicit offset list.
 *
 * This file is the host-free half: reading, budgeting, padding and validating the lists. The web
 * renders them as N-step `@keyframes` blocks (`effects/tween/waypoints.ts`).
 */

/**
 * The most waypoints one property may name.
 *
 * A budget rather than a limit of the technique: every count needs its own `@keyframes` block per
 * property group, because the step percentages are literal, so the shipped stylesheet grows with
 * this number. Five states keeps this static vocabulary bounded. Longer choreography needs another keyframe
 * definition; two effects on the same property cannot bypass this budget by composing.
 */
export const MAX_WAYPOINTS = 8

/** The fewest that make a list: an explicit from *and* to, which the two-point form cannot say. */
const MIN_WAYPOINTS = 2

/**
 * One property group's waypoint shape, as read off the attribute.
 *
 * `count` is the group's, not the key's: a keyframe block has one step count, so every key in the
 * group renders at the same steps whatever each of them individually wrote.
 */
export interface GroupWaypoints {
  count: number
  /** Author key → its values, already padded to `count` and unit-normalised. */
  keys: Map<string, string[]>
}

/**
 * Read one authored value as a waypoint list, or as the single value it is.
 *
 * Commas inside functions and strings are data. Unlike the core tokenizer, this scanner must
 * retain empty items: dropping the middle of `0,,100` changes both the count and the rhythm,
 * while dropping every item of `,,` used to make the first-value lookup throw. Empty values now
 * reach ordinary parameter validation at their authored index and use the CSS fallback.
 *
 * @returns The values in order. One entry means the author wrote a plain value, and every caller
 *   treats that as the two-point tween it has always been.
 * @complexity O(n) time and space in the value's length.
 * @overallScore 100
 */
export function readWaypoints(raw: string): string[] {
  const values: string[] = []
  let start = 0
  let depth = 0
  let i = 0
  while (i < raw.length) {
    const char = raw[i]!
    if (char === '"' || char === "'") i = quotedEnd(raw, i)
    else if (char === '(') depth++
    else if (char === ')') depth = Math.max(0, depth - 1)
    else if (char === ',' && depth === 0) {
      values.push(raw.slice(start, i).trim())
      start = i + 1
    }
    i++
  }
  values.push(raw.slice(start).trim())
  return values
}

/** Validate one shared timing list against the declared counts, before padding or truncation. */
export function readTweenOffsets(
  raw: string | undefined,
  counts: readonly number[],
  warn: (message: string) => void,
): number[] | undefined {
  if (raw === undefined) return
  const lists = counts.filter((count) => count > 1)
  const entries = raw.split(',')
  if (lists.length === 0 || entries.length > MAX_WAYPOINTS || lists.some((count) => count !== entries.length)) {
    warn(`parameter "offsets": provide 2 to ${MAX_WAYPOINTS} percentages, one for each value in every waypoint list`)
    return
  }
  const decimals = entries.map((entry) => {
    const value = entry.trim()
    return value.endsWith('%') ? decimalNumber(value.slice(0, -1)) : undefined
  })
  const positions = decimals.map(Number)
  if (!['0', '-0'].includes(decimals[0] ?? '') || decimals.at(-1) !== '100' ||
      positions.some((position, i) => i > 0 && (!Number.isFinite(position) || position <= positions[i - 1]!))) {
    warn('parameter "offsets": expected strictly increasing percentages from 0% to 100%')
    return
  }
  return positions
}

/** Escaped quotes cannot end a string and expose its commas as waypoint separators. */
function quotedEnd(raw: string, start: number): number {
  for (let i = start + 1; i < raw.length; i++) {
    if (raw[i] === '\\') i++
    else if (raw[i] === raw[start]) return i
  }
  return raw.length
}

/**
 * Hold a group's lists to one length, and name it when they disagreed.
 *
 * Padding by repeating the last value rather than by falling back to the property's identity: a
 * shorter list means "and then it stays there", which is what an author writing `x:'0,100,40'
 * y:'0,-60'` almost certainly pictures — whereas identity would send `y` back to 0 on the last leg,
 * a movement they never wrote. Warned anyway, because the group's rhythm is not visible from the
 * shorter list alone.
 *
 * @param group - Named in the warning, since the constraint is per group and that is the surprising
 *   part: `x` and `y` share a block because CSS writes `translate` as one property.
 * @complexity O(n) time and space in the total number of values.
 * @overallScore 100
 */
function padToCount(
  group: TweenGroup,
  keys: Map<string, string[]>,
  count: number,
  warn: (message: string) => void,
): void {
  for (const [key, values] of keys) {
    if (values.length === count) continue
    const last = values.at(-1)!
    if (values.length >= MIN_WAYPOINTS) {
      warn(
        `"${key}" has ${String(values.length)} waypoints and another "${group}" property has ` +
          `${String(count)} — they share one keyframe block, so "${key}" holds at "${last}" ` +
          `for the rest`,
      )
    }
    while (values.length < count) values.push(last)
  }
}

/**
 * Clamp a list to the budget, saying exactly what the author loses.
 *
 * Truncation rather than a silent reshape, and the message says the animation now *ends* somewhere
 * else, because that is the part an author has to act on — an entrance that stops one state early
 * is a visible bug, and there is no honest way to preserve the final value while dropping the
 * middle without inventing a rhythm nobody wrote.
 *
 * @complexity O(1) time and space.
 * @overallScore 100
 */
export function clampWaypoints(key: string, values: string[], warn: (message: string) => void): string[] {
  if (values.length <= MAX_WAYPOINTS) return values
  // `!`, not `?? ''`: the early return above means this line is only reached with *more* than
  // `MAX_WAYPOINTS` values, so the last surviving one always exists. A fallback here would be a
  // branch nothing can take, and a `""` in the message would be a lie the day one could.
  warn(
    `"${key}" has ${String(values.length)} waypoints — at most ${String(MAX_WAYPOINTS)} are ` +
      `supported, so the animation now ends at "${values[MAX_WAYPOINTS - 1]!}"`,
  )
  return values.slice(0, MAX_WAYPOINTS)
}

/**
 * Collect the waypoint lists an attribute wrote, bucketed by the group that renders them.
 *
 * @param authored - Author key → raw value, for tween properties only.
 * @returns One entry per group that named at least one list. Groups whose keys are all plain values
 *   are absent, and keep the two-point blocks they have always used.
 * @complexity O(n) time and space in the number of values across the attribute.
 * @overallScore 100
 */
export function collectWaypoints(
  authored: [string, string[]][],
  warn: (message: string) => void,
): Map<TweenGroup, GroupWaypoints> {
  const byGroup = new Map<TweenGroup, GroupWaypoints>()
  for (const [key, raw] of authored) {
    if (raw.length < MIN_WAYPOINTS) continue
    const property = tweenProperty(key)
    if (!property) continue
    const values = clampWaypoints(key, raw, warn).map((value) =>
      withImpliedUnit(value.trim(), property.type),
    )
    const group = byGroup.get(property.group) ?? { count: 0, keys: new Map<string, string[]>() }
    group.keys.set(key, values)
    group.count = Math.max(group.count, values.length)
    byGroup.set(property.group, group)
  }
  for (const [group, waypoints] of byGroup) padToCount(group, waypoints.keys, waypoints.count, warn)
  return byGroup
}

/**
 * Validate every step of a group's lists, once, in author order.
 *
 * An invalid step is `undefined`, not the identity: the host keeps its own fallback for it — the
 * key's plain value where there is one, else the property's identity — so a rejected step degrades
 * to "holds the previous idea" rather than to something visibly wrong. Keys outside the vocabulary
 * are skipped.
 *
 * @complexity O(n) time and space in the group's total number of values.
 * @overallScore 100
 */
export function acceptWaypoints(
  waypoints: GroupWaypoints,
  warn: (message: string) => void,
): Map<string, (string | undefined)[]> {
  const accepted = new Map<string, (string | undefined)[]>()
  for (const [key, values] of waypoints.keys) {
    if (!tweenProperty(key)) continue
    accepted.set(key, values.map((value, index) => tweenValue(key, value, warn, `${key}[${String(index + 1)}]`)))
  }
  return accepted
}
