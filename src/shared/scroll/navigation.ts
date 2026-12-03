import { toPixels } from '../js-params.js'
import { indexWithin } from './progress.js'

/**
 * Section-index and snap decisions on numbers a host measured: rects, scroll offsets, viewport
 * size. Reading them stays web.
 */

/** `offset-top` resolved to pixels against a viewport (`50vh` follows resize). */
export function offsetTopPixels(authored: string, viewportWidth: number, viewportHeight: number): number {
  return toPixels(
    authored,
    { viewportWidth, viewportHeight, percentBasis: 0, fontSize: 16, rootFontSize: 16 },
    0,
  )
}

/**
 * The highest index whose content-relative top has reached the reference line.
 *
 * `-1` when none has. Unsorted tops are fine: the last index that qualifies wins.
 */
export function highestReachedIndex(tops: readonly number[], scrollTop: number, line: number): number {
  let index = -1
  for (let i = 0; i < tops.length; i++) {
    if (tops[i]! - scrollTop - line <= 0) index = i
  }
  return index
}

export type SnapAlign = 'start' | 'center' | 'end'

/** What a host measured about a snap item and its scroller along one axis. */
export interface SnapMeasure {
  /** Item start relative to the host's start, plus the current scroll. */
  readonly start: number
  /** Item size along the axis. */
  readonly size: number
  /** Host client size along the axis. */
  readonly client: number
  /** Host scroll size along the axis. */
  readonly scrollSize: number
}

/** The scroll offset at which an item sits on its snap line, clamped to the scrollable range. */
export function snapOffset(measure: SnapMeasure, align: SnapAlign): number {
  const { start, size, client } = measure
  const max = measure.scrollSize - client
  let raw = start
  if (align === 'center') raw = start + size / 2 - client / 2
  else if (align === 'end') raw = start + size - client
  return Math.min(Math.max(raw, 0), Math.max(max, 0))
}

/** The target nearest `scroll`; on a tie the later one wins (clamped targets tie at the end). */
export function nearestSnapIndex(targets: readonly number[], scroll: number): number {
  let current = 0
  let best = Infinity
  targets.forEach((t, i) => {
    const d = Math.abs(t - scroll)
    if (d <= best) {
      best = d
      current = i
    }
  })
  return current
}

/** The index `direction` places from `current`, wrapping around a ring of `count`. */
export function nextSnapIndex(current: number, direction: number, count: number): number {
  return indexWithin(current + direction, count)
}
