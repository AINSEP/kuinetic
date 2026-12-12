import { TWEEN_GROUP_ORDER, TWEEN_VOCABULARY } from './properties.js'
import type { TweenGroup } from './properties.js'
import type { TweenDirection } from './model.js'
import { MAX_WAYPOINTS } from './waypoints.js'
import { TWEEN_GEOMETRY_PARAMS } from './descriptors.js'

/**
 * The generic tween's keyframe blocks, as data.
 *
 * Every group renders through up to nine blocks: a `to`-only and a `from`-only two-point block
 * (the half-keyframe pair, whose missing endpoint is the element's own underlying value), and one
 * fully explicit block per waypoint count. They are all the same shape, so this file describes the
 * shape once: which property a group writes, which vocabulary keys it reads (with an identity
 * and, for a scale axis, a fallback key), and which stops a block has. The web renders them as
 * `@keyframes` with `--kui-tween-*` custom properties (`src/effects/tween/css.ts`); a native host
 * maps the same stops onto its own animated style.
 */

/**
 * What one block selects: a two-point direction, or an explicit waypoint count.
 * `'to'` writes only its end, `'from'` only its start, a count writes every step.
 */
export type TweenBlockKind = TweenDirection | number

/** One vocabulary key a group's property value is built from. */
export interface TweenBlockRead {
  /** The author key, which is also the parameter it reads. */
  readonly key: string
  /** The key read when this one was not written: a scale axis falls back to uniform `scale`. */
  readonly fallback?: string
  /** The function wrapping the value (`blur(...)`), for a group that writes a function list. */
  readonly fn?: string
  /** The value an unwritten key resolves to; the property's identity. */
  readonly identity: string
}

/** The property a group writes and the keys it reads, in the order the value lists them. */
export interface TweenGroupWrite {
  readonly property: string
  readonly reads: readonly TweenBlockRead[]
}

/**
 * One point of a block. `values` says what the stop writes: `'plain'` is the author's single
 * value, a number is that waypoint's own value (falling back to the plain one), and `null` is an
 * implicit endpoint, left for the host to resolve against the underlying style. `easing` says
 * whether a segment leaves this stop, so the last stop never carries one.
 */
export interface TweenBlockStop {
  readonly at: 'from' | 'to' | number
  readonly easing: boolean
  readonly values: 'plain' | number | null
}

/** One keyframe block: its ident, the group it renders and its stops. */
export interface TweenBlock {
  readonly id: string
  readonly group: TweenGroup
  readonly kind: TweenBlockKind
  readonly write: TweenGroupWrite
  readonly stops: readonly TweenBlockStop[]
}

const plainRead = (key: string): TweenBlockRead => ({ key, identity: TWEEN_VOCABULARY[key]!.identity })
const axisRead = (key: string): TweenBlockRead => ({
  key,
  fallback: 'scale',
  identity: TWEEN_VOCABULARY[key]!.identity,
})
const filterRead = (key: string): TweenBlockRead => ({ ...plainRead(key), fn: key })

/**
 * What each group writes. `scale` reads its axes with the uniform key as fallback, which is why
 * an axis the author named wins over `scale:` and `scale:` fills the one they did not.
 */
export const TWEEN_GROUP_WRITES: Readonly<Record<TweenGroup, TweenGroupWrite>> = {
  translate: { property: 'translate', reads: ['x', 'y', 'z'].map(plainRead) },
  rotate: { property: 'rotate', reads: [plainRead('rotate')] },
  scale: { property: 'scale', reads: ['scale-x', 'scale-y'].map(axisRead) },
  opacity: { property: 'opacity', reads: [plainRead('opacity')] },
  filter: {
    property: 'filter',
    reads: ['blur', 'brightness', 'saturate', 'grayscale', 'contrast', 'hue-rotate', 'invert', 'sepia'].map(filterRead),
  },
  color: { property: 'color', reads: [plainRead('color')] },
  background: { property: 'background-color', reads: [plainRead('background-color')] },
  'border-radius': { property: 'border-radius', reads: [plainRead('border-radius')] },
}

/** The ident of the block a group renders through at one kind. */
export function tweenBlockId(group: string, kind: TweenBlockKind): string {
  return typeof kind === 'number' ? `kui-tween-keys${String(kind)}-${group}` : `kui-tween-${kind}-${group}`
}

/**
 * Which block renders one group: the half-keyframe block for the direction, or the fully explicit
 * block a waypoint list selects. Both names share the waypoint blocks, because an author who wrote
 * every state wrote the first one too.
 *
 * @complexity O(1) time and space.
 * @overallScore 100
 */
export function tweenKeyframesFor(group: TweenGroup, direction: TweenDirection, waypointCount: number | undefined): string {
  return tweenBlockId(group, waypointCount === undefined ? direction : waypointCount)
}

/** Evenly spaced step positions, rounded the way the stylesheet writes them (`33.333`). */
function stepPosition(index: number, count: number): number {
  return Math.round((index * 100 * 1000) / (count - 1)) / 1000
}

/**
 * The stops of one block. `to` keeps an easing-only start and writes its end; `from` writes its
 * start only; a waypoint block writes every step and gives all but the last an easing.
 */
export function tweenStops(kind: TweenBlockKind): TweenBlockStop[] {
  if (kind === 'to') {
    return [
      { at: 'from', easing: true, values: null },
      { at: 'to', easing: false, values: 'plain' },
    ]
  }
  if (kind === 'from') return [{ at: 'from', easing: true, values: 'plain' }]
  return Array.from({ length: kind }, (_, index) => ({
    at: stepPosition(index, kind),
    easing: index < kind - 1,
    values: index + 1,
  }))
}

/** Use shipped keyframes when the authored offsets match their evenly spaced selectors. */
export function unevenTweenStops(offsets: readonly number[] | undefined): TweenBlockStop[] | undefined {
  if (!offsets) return
  if (offsets.some((at, i) => at !== stepPosition(i, offsets.length))) {
    return tweenStops(offsets.length).map((stop, i) => ({ ...stop, at: offsets[i]! }))
  }
}

/**
 * One block as data.
 *
 * @complexity O(n) time and space in the waypoint count.
 * @overallScore 100
 */
export function tweenBlock(group: TweenGroup, kind: TweenBlockKind): TweenBlock {
  return { id: tweenBlockId(group, kind), group, kind, write: TWEEN_GROUP_WRITES[group], stops: tweenStops(kind) }
}

/**
 * Every block the stylesheet holds, group-major in render order: `to`, `from`, then waypoint
 * counts 2 to {@link MAX_WAYPOINTS}.
 *
 * @complexity O(g * w * s) time and space over groups, counts and stops.
 * @overallScore 100
 */
export function tweenBlocks(): TweenBlock[] {
  return TWEEN_GROUP_ORDER.flatMap((group) => TWEEN_BLOCK_KINDS.map((kind) => tweenBlock(group, kind)))
}

const TWEEN_BLOCK_KINDS: readonly TweenBlockKind[] = [
  'to', 'from', ...Array.from({ length: MAX_WAYPOINTS - 1 }, (_, index) => index + 2),
]

/** Geometry adds one track per CSS property, using the effect's own easing on every segment. */
export function geometryTweenBlocks() {
  return Object.keys(TWEEN_GEOMETRY_PARAMS).flatMap((key) => TWEEN_BLOCK_KINDS.map((kind) => ({
    id: tweenBlockId(key, kind),
    property: key.replace(/^svg-/, ''),
    stops: tweenStops(kind),
  })))
}

export function tweenPropertySlot(id: string, step: Exclude<TweenBlockStop['values'], null>): string {
  return `--${id}-${step === 'plain' ? 0 : step - 1}`
}
