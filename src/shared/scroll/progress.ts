import { ABSOLUTE_BASIS, toPixels } from '../js-params.js'
import type { LengthBasis } from '../js-params.js'

/**
 * Scroll progress, pin distances and step decisions. Pure arithmetic on numbers a host measured:
 * `getBoundingClientRect`, `scrollTop`, viewport size, `scrollWidth` and the scroll listener
 * itself stay web. This is what those numbers mean once they have been read.
 */

/**
 * Clamp to the unit interval. NaN is treated as "not started".
 *
 * @complexity O(1) time and space.
 * @overallScore 100
 */
export function clamp01(value: number): number {
  'worklet'
  if (Number.isNaN(value)) return 0
  return Math.min(1, Math.max(0, value))
}

/**
 * Progress of `position` through the range `[start, end]`, clamped.
 *
 * A zero-length range is the degenerate case that matters: an element shorter than its own pin
 * distance, or a track no wider than its viewport. Returning 0 rather than `Infinity`/`NaN` keeps
 * every downstream write finite.
 *
 * @complexity O(1) time and space.
 * @overallScore 100
 */
export function progressBetween(start: number, end: number, position: number): number {
  'worklet'
  const span = end - start
  if (span <= 0) return 0
  return clamp01((position - start) / span)
}

/**
 * Progress from the element's offset and the span it travels.
 *
 * @param top - Element top relative to the scrollport; negative once scrolled past.
 * @param span - Pixels of scrolling the effect covers.
 * @returns Progress in [0, 1]; 0 for a non-positive span.
 * @complexity O(1) time and space.
 * @overallScore 100
 */
export function progressFrom(top: number, span: number): number {
  'worklet'
  if (span <= 0) return 0
  return clamp01(-top / span)
}

/** The viewport a distance is resolved against; a host measures it. */
export interface ViewportSize {
  readonly width: number
  readonly height: number
}

/**
 * Resolve an authored distance to pixels, defaulting to the element's own height.
 *
 * `%` is taken of the element's height, the one basis a tracker has. Values `toPixels` cannot
 * convert fall back to the height too.
 *
 * @complexity O(n) time in the authored value's length; O(1) space.
 * @overallScore 100
 */
export function resolveDistance(
  distance: string | undefined,
  boxHeight: number,
  viewport: ViewportSize,
): number {
  if (!distance) return boxHeight
  const basis: LengthBasis = {
    viewportWidth: viewport.width,
    viewportHeight: viewport.height,
    percentBasis: boxHeight,
    fontSize: 16,
    rootFontSize: 16,
  }
  return toPixels(distance, basis, boxHeight)
}

/**
 * The sticky `top` of a pinned element: the offset, plus a per-index step when one is authored.
 * `--kui-i` is the stagger index the stylesheet already publishes.
 */
export function pinTop(offset: string, step: string): string {
  return step === '0' ? offset : `calc(${offset} + var(--kui-i, 0) * ${step})`
}

/**
 * Whether a pin is honestly holding: inside its range, and the browser resolves it to sticky.
 * Progress alone is arithmetic on a scroll offset; an author's `!important` can still beat sticky.
 */
export function isPinHolding(progress: number, resolvedSticky: boolean): boolean {
  'worklet'
  return progress > 0 && progress < 1 && resolvedSticky
}

/** The step count an author wrote, as a whole number of at least 0. */
export function normalizeStepCount(authored: number): number {
  return Math.max(0, Math.round(authored))
}

/**
 * Which step is live at `progress`: equal slices, the last one closed so progress 1 stays on it.
 * With no steps there is no index.
 */
export function stepIndexAt(progress: number, steps: number): number {
  'worklet'
  if (steps <= 0) return 0
  return Math.min(steps - 1, Math.floor(progress * steps))
}

/**
 * How far a horizontal track must move.
 *
 * An authored length wins (`auto` or empty means measure). Otherwise a positive self-overflow is
 * the answer; failing that, the track's width beyond its container's.
 *
 * @param containerWidth - The track parent's client width, or the document's when it has none.
 */
export function trackTravelFor(
  authored: string,
  scrollWidth: number,
  clientWidth: number,
  containerWidth: number,
): number {
  if (authored && authored !== 'auto') return toPixels(authored, ABSOLUTE_BASIS, 0)
  const selfOverflow = scrollWidth - clientWidth
  if (selfOverflow > 0) return selfOverflow
  return Math.max(0, scrollWidth - containerWidth)
}

export type StepState = 'before' | 'active' | 'after'

/** Bring `index` onto a ring of `size >= 1` places. */
export function indexWithin(index: number, size: number): number {
  return ((index % size) + size) % size
}

/**
 * Where one step sits relative to the live one, as a signed number of places *around a ring*.
 * Shortest path: the far half counts backwards, and an even count's exact half goes positive.
 */
export function circularOffset(position: number, index: number, size: number): number {
  'worklet'
  if (size <= 0) return 0
  const forward = (((position - index) % size) + size) % size
  return forward > Math.floor(size / 2) ? forward - size : forward
}

/** Where one step sits relative to the live one. */
export function stepStateFor(position: number, index: number): StepState {
  if (position < index) return 'before'
  if (position === index) return 'active'
  return 'after'
}
