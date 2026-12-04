import type { Timeline } from '../types.js'

/**
 * Scroll and view range decisions. Pure data and string choices only: the `scroll()`/`view()`
 * timeline functions, `animation-timeline` and `animation-range` themselves are CSS and stay in
 * `core/style-plan.ts`; this is which range an element gets when its author wrote none.
 */

/**
 * The named ranges a `view()` progress timeline defines. `entry` and `exit` are the two phases of
 * crossing the scrollport edge, `cover` spans entry through exit and `contain` is the stretch
 * where the element is fully inside. A `scroll()` timeline has none of them.
 */
export const VIEW_RANGE_NAMES = ['cover', 'contain', 'entry', 'exit', 'entry-crossing', 'exit-crossing'] as const

export type ViewRangeName = (typeof VIEW_RANGE_NAMES)[number]

/** The default range of a `scroll()` timeline: the scroller's own whole offset. */
export const SCROLL_RANGE = '0% 100%'

/** The default range of a `view()` timeline: from first entering to 60% of the way through cover. */
export const VIEW_RANGE = 'entry 0% cover 60%'

/**
 * The range an element gets when its author wrote none.
 *
 * Named ranges like `entry`/`cover` exist only for `view()` progress timelines. A `scroll()`
 * timeline tracks the scroller's own 0%-100% offset, and the `view()` default there resolves out
 * of range, which browsers treat as already complete: the effect renders pinned at its end state.
 *
 * @complexity O(1) time and space.
 * @overallScore 100
 */
export function defaultAnimationRange(timeline: Timeline): string {
  return timeline === 'scroll' ? SCROLL_RANGE : VIEW_RANGE
}

/** The authored range when there is one (an empty string is none), else the timeline's default. */
export function resolveAnimationRange(authored: string | undefined, timeline: Timeline): string {
  return authored || defaultAnimationRange(timeline)
}

/** A range edge: a named phase (view timelines only) and how far through it, in percent. */
export interface RangeEdge {
  readonly name?: ViewRangeName
  readonly percent: number
}

/** One edge as CSS writes it: `entry 0%`, or a bare `40%` for a plain scroll offset. */
export function formatRangeEdge(edge: RangeEdge): string {
  const percent = `${edge.percent}%`
  return edge.name ? `${edge.name} ${percent}` : percent
}

/** A start and end edge as an `animation-range` value. */
export function formatAnimationRange(start: RangeEdge, end: RangeEdge): string {
  return `${formatRangeEdge(start)} ${formatRangeEdge(end)}`
}

/**
 * The `view()` inset arguments: how far the scrollport's edges are moved in before the element is
 * judged to have entered. One inset applies to both edges; none is left out, so `view()` reads
 * its own `auto`.
 */
export function formatViewInset(start: string | undefined, end?: string): string {
  if (!start) return ''
  return end ? `${start} ${end}` : start
}
