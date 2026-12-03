/**
 * Text segmentation as pure functions: where the grapheme and word boundaries of a string are, and
 * which measured nodes share a rendered line.
 *
 * `Intl.Segmenter` is a host global (`src/shared` is lint-restricted from reading globals), so
 * the host passes in a factory for it. The factory is typed structurally, so any engine's
 * segmenter fits. Building spans from these results, and measuring `offsetTop`, is DOM work and
 * stays in `effects/catalog/text-shared.ts`; the line bucketing here takes the measured positions
 * as input so the same grouping serves any host that can measure.
 */

/** What this module reads of an `Intl.Segmenter` result. */
export interface SegmentData {
  readonly segment: string
  readonly isWordLike?: boolean
}

/** Host-supplied segmenter for one granularity, e.g. `(g) => new Intl.Segmenter(undefined, { granularity: g })`. */
export type SegmenterFactory = (granularity: 'grapheme' | 'word') => { segment(text: string): Iterable<SegmentData> }

/** One word-granularity segment: its text, and whether it is word-like rather than space or punctuation. */
export interface WordToken {
  readonly text: string
  readonly isWord: boolean
}

/**
 * Grapheme clusters, not UTF-16 code units: an emoji, a flag, or a base letter plus combining mark
 * stays one unit instead of being torn across two "characters".
 *
 * @complexity O(n) time in text length; O(n) space for the returned array.
 */
export function segmentGraphemes(text: string, segmenter: SegmenterFactory): string[] {
  return Array.from(segmenter('grapheme').segment(text), (entry) => entry.segment)
}

/**
 * Word-like segments plus the whitespace and punctuation between them. A naive `split(' ')`
 * mishandles scripts with no spaces and drops multi-space runs.
 *
 * @complexity O(n) time in text length; O(n) space.
 */
export function segmentWords(text: string, segmenter: SegmenterFactory): WordToken[] {
  return Array.from(segmenter('word').segment(text), (entry) => ({
    text: entry.segment,
    isWord: entry.isWordLike === true,
  }))
}

/** Two measured tops within this many pixels are one line: sub-pixel rounding, not a wrap. */
export const LINE_TOLERANCE_PX = 1

/**
 * Group nodes by rendered line from tops the host has already measured.
 *
 * `tops[i]` is the measured top of `items[i]`, or `null` for a node that has no box of its own
 * (a text node). A measured item opens a new line when it is more than `tolerance` away from the
 * line it would otherwise join, so ties and sub-pixel jitter stay together. An unmeasured item
 * joins the current line; one that comes before any measured item opens the first line itself, so
 * leading whitespace is never dropped.
 *
 * @param items - Nodes in document order.
 * @param tops - Measured top of each item, parallel to `items`.
 * @param tolerance - Largest top difference that still counts as the same line.
 * @complexity O(n) time and space in item count.
 */
export function bucketByLine<T>(items: readonly T[], tops: readonly (number | null)[], tolerance = LINE_TOLERANCE_PX): T[][] {
  const buckets: T[][] = []
  let currentTop: number | null = null
  items.forEach((item, index) => {
    const top = tops[index] ?? null
    if (top !== null) {
      if (currentTop === null || Math.abs(top - currentTop) > tolerance) {
        buckets.push([])
        currentTop = top
      }
    } else if (buckets.length === 0) {
      buckets.push([])
    }
    buckets.at(-1)!.push(item)
  })
  return buckets
}
