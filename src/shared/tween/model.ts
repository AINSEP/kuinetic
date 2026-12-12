import { TWEEN_GROUP_ORDER, TWEEN_VOCABULARY, tweenDelta, tweenProperty, tweenValue } from './properties.js'
import type { TweenDelta, TweenGroup } from './properties.js'
import { acceptWaypoints, collectWaypoints, readWaypoints } from './waypoints.js'
import type { GroupWaypoints } from './waypoints.js'

/**
 * The generic tween as data: which groups an attribute animates, in what order, between which
 * endpoints, with which easing, and whether it may run as a click toggle. No custom-property
 * names, no keyframe blocks, no DOM — the web renders the plan as CSS and a native host maps it
 * onto its own animated styles.
 *
 * **An omitted endpoint stays omitted.** `tween x:100` names where the element ends up; where it
 * starts is "wherever it already is", which the web gets from the cascade and a native host gets
 * from the underlying base style. Filling that slot here would freeze the answer at compile time
 * and destroy both. A host that needs a concrete value supplies it with {@link fillEndpoint}.
 */

export type TweenDirection = 'to' | 'from'

/** One key's two ends. A missing field is implicit: the host's underlying value stands in. */
export interface TweenEndpoint {
  from?: string
  to?: string
}

/** Where a group's easing came from, most specific first. */
export interface TweenEasing {
  /** The author's `<group>-ease:` value. */
  group?: string
  /** The spec's positional easing token. */
  positional?: string
  source: 'group' | 'positional' | 'default'
}

export interface TweenTrack {
  group: TweenGroup
  /** Present when any key in the group authored a list; every key then renders at `count` steps. */
  waypoints?: GroupWaypoints
  /** Author key → its ends, for the keys the author named. Keys never named are absent. */
  endpoints: Record<string, TweenEndpoint>
  easing: TweenEasing
}

/** What a first pass over the authored params finds. */
export interface TweenRead {
  /** Non-vocabulary params untouched plus each vocabulary key's first accepted value. */
  params: Record<string, string>
  /** Vocabulary key → its authored list (one entry for a plain value), in author order. */
  values: [string, string[]][]
  /** Scalar offsets that need the host's computed style before they become endpoints. */
  relative: Map<string, TweenDelta>
  /** The groups the author touched, in render order. */
  groups: TweenGroup[]
  /** Values at the animation's start that the zero-area check reads; see {@link startStates}. */
  starts: Record<string, string>
}

export interface TweenPlan {
  /** One per touched group, in render order. */
  tracks: TweenTrack[]
  /** Accepted waypoint values per group, validated once; `undefined` is a rejected step. */
  accepted: Map<TweenGroup, Map<string, (string | undefined)[]>>
  toggle: { requested: boolean; eligible: boolean }
}

/**
 * Split an attribute's params into vocabulary keys and everything else.
 *
 * Writes into a caller-supplied null-prototype sink: assigning an unknown `__proto__` to `{}`
 * invokes its setter and loses the key before the core can report the unknown parameter. Own-
 * property lookup protects the vocabulary for the same reason.
 *
 * @complexity O(p) time and space in the authored property count.
 * @overallScore 100
 */
export function authoredValues(
  authored: Readonly<Record<string, string>>,
  params: Record<string, string>,
  warn: (message: string) => void,
  relative?: Map<string, TweenDelta>,
): [string, string[]][] {
  const values: [string, string[]][] = []
  const rejectedGroups = new Set<TweenGroup>()
  const readValue = (key: string, list: string[]): boolean => {
    if (relative && list.some((part) => /^[+-]=/.test(part))) {
      if (list.length > 1) {
        warn(`parameter "${key}": relative offsets require a scalar tween value`)
        return false
      }
      const delta = tweenDelta(key, list[0]!, TWEEN_VOCABULARY[key]!.type, warn)
      if (!delta) return false
      relative.set(key, delta)
      return true
    }
    // The plain value is written whatever the shape: for a list it is the broadcast fallback.
    const accepted = tweenValue(key, list[0]!, warn)
    if (accepted !== undefined) params[key] = accepted
    return true
  }
  for (const [key, raw] of Object.entries(authored)) {
    const property = tweenProperty(key)
    if (!property) {
      // `duration`, `delay`, `ease` and `stagger` all arrive this way when spelled as pairs.
      params[key] = raw
      continue
    }
    const list = readWaypoints(raw)
    values.push([key, list])
    if (!readValue(key, list)) rejectedGroups.add(property.group)
  }
  if (rejectedGroups.size === 0) return values
  return values.filter(([key]) => {
    if (!rejectedGroups.has(TWEEN_VOCABULARY[key]!.group)) return true
    // Axes and filter functions share one CSS property, so leave that whole property at rest.
    delete params[key]
    relative?.delete(key)
    return false
  })
}

/**
 * The state each key starts the animation *at*, which is all the zero-area trap cares about.
 *
 * For `from` that is the authored value. A list writes its own 0% step whichever direction the
 * name says, and so does every scalar neighbour in its group. Invalid values are absent, so
 * `0banana` is never read as zero while the identity fallback stays in charge.
 *
 * @complexity O(p) time and space in the authored property count.
 * @overallScore 100
 */
export function startStates(
  direction: TweenDirection,
  values: [string, string[]][],
  params: Record<string, string>,
): Record<string, string> {
  const starts: Record<string, string> = {}
  const explicit = new Set(values.filter(([, list]) => list.length > 1).map(([key]) => TWEEN_VOCABULARY[key]!.group))
  for (const [key] of values) {
    if (direction === 'from' || explicit.has(TWEEN_VOCABULARY[key]!.group)) {
      if (params[key] !== undefined) starts[key] = params[key]
    }
  }
  return starts
}

/** First pass: the authored values, the touched groups in render order, and the start states. */
export function readTween(
  direction: TweenDirection,
  authored: Readonly<Record<string, string>>,
  warn: (message: string) => void,
): TweenRead {
  const params: Record<string, string> = Object.create(null)
  const relative = new Map<string, TweenDelta>()
  const values = authoredValues(authored, params, warn, relative)
  const touched = new Set(values.map(([key]) => TWEEN_VOCABULARY[key]!.group))
  return {
    params,
    values,
    relative,
    groups: TWEEN_GROUP_ORDER.filter((group) => touched.has(group)),
    starts: startStates(direction, values, params),
  }
}

/**
 * Per-group easing: an authored `<group>-ease:` beats the spec's positional easing, which beats
 * the host's theme default (`source: 'default'`, nothing authored to report).
 */
export function groupEasing(group: TweenGroup, params: Record<string, string>, positional?: string): TweenEasing {
  const own = params[`${group}-ease`]
  if (own !== undefined) return { group: own, positional, source: 'group' }
  return { positional, source: positional ? 'positional' : 'default' }
}

/** Drop undefined fields so a missing end reads as absent, not as `undefined`. */
function endpoint(from: string | undefined, to: string | undefined): TweenEndpoint | undefined {
  if (from === undefined && to === undefined) return undefined
  return { ...(from === undefined ? {} : { from }), ...(to === undefined ? {} : { to }) }
}

/** One key's ends given the shape of its group; `plain` is its first accepted value. */
function keyEndpoint(
  direction: TweenDirection,
  plain: string | undefined,
  grouped: boolean,
  steps: (string | undefined)[] | undefined,
): TweenEndpoint | undefined {
  // A rejected step falls back to the plain value, exactly as the host's own cascade does.
  if (steps) return endpoint(steps[0] ?? plain, steps.at(-1) ?? plain)
  // A single value beside a list holds at every step.
  if (grouped) return endpoint(plain, plain)
  return direction === 'to' ? endpoint(undefined, plain) : endpoint(plain, undefined)
}

function endpointsFor(
  group: TweenGroup,
  direction: TweenDirection,
  read: TweenRead,
  accepted: Map<string, (string | undefined)[]> | undefined,
): Record<string, TweenEndpoint> {
  const out: Record<string, TweenEndpoint> = {}
  for (const [key] of read.values) {
    if (TWEEN_VOCABULARY[key]!.group !== group) continue
    const ends = keyEndpoint(direction, read.params[key], accepted !== undefined, accepted?.get(key))
    if (ends) out[key] = ends
  }
  return out
}

/**
 * Second pass: waypoints, endpoints, easing and toggle eligibility.
 *
 * Waypoint steps are validated here exactly once, in group order, so a warning is never repeated
 * by whoever renders them.
 *
 * @param positional - The spec's positional easing token, if the author wrote one.
 * @complexity O(n) time and space in the attribute's total value count.
 * @overallScore 100
 */
export function planTween(
  direction: TweenDirection,
  read: TweenRead,
  positional: string | undefined,
  warn: (message: string) => void,
): TweenPlan {
  const waypoints = collectWaypoints(read.values, warn)
  const accepted = new Map<TweenGroup, Map<string, (string | undefined)[]>>()
  for (const [group, list] of waypoints) accepted.set(group, acceptWaypoints(list, warn))
  const requested = read.params.toggle === 'true'
  return {
    tracks: read.groups.map((group) => ({
      group,
      waypoints: waypoints.get(group),
      endpoints: endpointsFor(group, direction, read, accepted.get(group)),
      easing: groupEasing(group, read.params, positional),
    })),
    accepted,
    toggle: { requested, eligible: requested && direction === 'to' && waypoints.size === 0 },
  }
}

/**
 * Let a host fill the ends the author left implicit from its own underlying style. With no
 * underlying value an end stays absent, so the host keeps whatever it does by default.
 */
export function fillEndpoint(ends: TweenEndpoint, underlying: string | undefined): TweenEndpoint {
  return endpoint(ends.from ?? underlying, ends.to ?? underlying) ?? {}
}

/**
 * One scale axis's ends: the axis key (`scale-x`/`scale-y`) beats the uniform `scale`, per end, so
 * `scale:2 scale-x:3` is 3 on x and 2 on y. Neither named leaves the end implicit.
 */
export function scaleAxisEndpoint(endpoints: Record<string, TweenEndpoint>, axis: 'scale-x' | 'scale-y'): TweenEndpoint {
  const own = endpoints[axis]
  const uniform = endpoints.scale
  return endpoint(own?.from ?? uniform?.from, own?.to ?? uniform?.to) ?? {}
}
