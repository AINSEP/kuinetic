import type { PrepareContext } from '../../core/effect-context.js'
import { toPixels } from '../../core/js-params.js'
import type { LengthBasis } from '../../core/js-params.js'
import { createMeasureCache } from '../../core/scroll-scheduler.js'
import { progressFrom, resolveDistance as resolveSharedDistance } from '../../shared/scroll/progress.js'
import type { ScrollFrame } from '../../core/scroll-scheduler.js'
import type { Cleanup } from '../../core/types.js'

/**
 * Progress tracking — the single mechanism every scroll-mechanics effect is built on.
 *
 * Pinning, scrollytelling, horizontal scroll, and media scrubbing differ only in what they *do*
 * with a number between 0 and 1. Computing that number once, in one place, is what keeps the whole
 * category to one listener, one rAF, and one measurement per resize.
 *
 * Geometry is read through an injected measurer: jsdom reports zeroes for every rect, so a tracker
 * that called `getBoundingClientRect` directly could not be tested at all.
 */

export interface ElementGeometry {
  /** Distance from the scrollport's top edge to the element's top edge. Negative once past it. */
  top: number
  height: number
}

export type Measurer = (el: Element) => ElementGeometry

export const domGeometry: Measurer = (el) => {
  const rect = el.getBoundingClientRect()
  return { top: rect.top, height: rect.height }
}

/** Resolved `position` for one element. Injected for the same reason `Measurer` is. */
export type PositionReader = (el: Element) => string

export const domPosition: PositionReader = (el) => {
  const view = el.ownerDocument?.defaultView
  return view ? view.getComputedStyle(el).position : 'static'
}

/**
 * Resolved `top`, in pixels, for whichever element is actually `position: sticky`. Injected for
 * the same reason `Measurer` and `PositionReader` are, and for an extra one of its own: the value
 * is routinely an unresolved CSS expression — `demo/system.css` sets `--kui-pin-offset: 5.5rem`
 * and every pin's `offset-top` defaults to `var(--kui-pin-offset, 0px)` — so a static parse of the
 * authored string cannot recover it. `getComputedStyle` can, because the browser has already
 * resolved the `var()`, the `calc()`, and any `vh` in it.
 */
export type OffsetReader = (el: Element) => number

export const domOffsetTop: OffsetReader = (el) => {
  const view = el.ownerDocument?.defaultView
  if (!view) return 0
  const parsed = Number.parseFloat(view.getComputedStyle(el).top)
  return Number.isFinite(parsed) ? parsed : 0
}

export interface TrackOptions {
  /**
   * Scroll distance the effect spans, as an authored CSS length. Defaults to the element's own
   * height, which is what makes `pin-section` behave sensibly with no configuration.
   */
  distance?: string
  /** Signed pixels added to the scroll position where progress starts. */
  startOffset?: number
  measure?: Measurer
  positionOf?: PositionReader
  /**
   * A spacer the caller inserted immediately after `el`, used instead of `geometrySource` to say
   * where `el` really sits in the content.
   *
   * `geometrySource` escapes a sticky subtree by taking its parent, which is only honest when the
   * parent is a tight box around the effect. Pages used to guarantee that by hand-writing a
   * wrapper — `demo/scroll.html` carried a `.scrub-stage` whose entire job was `height: 260vh`.
   * Delete the wrapper and the parent becomes whatever section happens to contain the scrub:
   * measured there, the parent started 926px above it against a 1817px distance, so progress read
   * 51% before the element had even stuck and half the sequence played off screen.
   *
   * The spacer has neither problem. The library inserts it, it is exactly `distance` tall, it is
   * never sticky, and it moves with the content — so it describes the scroll the effect spans
   * without depending on how the author nested anything.
   *
   * It sits *after* `el`, so its top is `el`'s bottom; subtracting `el`'s own height recovers the
   * flow position sticky is hiding. That assumes no margin between the two, which holds because
   * both boxes are the library's own.
   */
  contentAnchor?: Element
  /**
   * The element that is actually `position: sticky`, so its resolved `top` can be read back and
   * subtracted from progress.
   *
   * Every caller above computes "the flow position sticky is hiding" — `sourceTop` or
   * `contentAnchor` — but that flow position is where the element's top reaches the *viewport's*
   * top edge, y = 0. Sticky does not wait for that: it engages the instant the flow top reaches
   * `top: <offset>`, `offset` pixels earlier. Without this, progress read 0 for the first `offset`
   * pixels the element was visibly stuck (an author with `--kui-pin-offset: 5.5rem` set — the
   * showcase default — got 88px of dead pin at the start of every `pin-*` and managed
   * `media-scrub`/`horizontal-scroll` effect, and 88px of dead pin at the end, since the same
   * untouched flow top also gated when progress reached 1). Measured on `demo/scroll.html`'s
   * `pin-spacer` card: 71 of those 88px, the rest eaten by an unrelated layout shift in the probe
   * — see `docs/live-testing-backlog.md` D8.
   *
   * Left undefined for primitives that never call `installSticky` themselves (`scroll-progress`,
   * `scroll-spy`, the bare `horizontal-scroll` form, `video-scrub`) — a page-authored sticky
   * ancestor is still escaped by `geometrySource`, but its offset is unknowable from here, so
   * progress there is unchanged: 0 at the sticky ancestor's untouched flow top, same as before.
   */
  stickyEl?: Element
  /** Injected for the same reason `measure`/`positionOf` are; see `OffsetReader`. */
  offsetOf?: OffsetReader
}

/**
 * The element whose position honestly describes how far `el` has travelled through the scroller.
 *
 * Usually `el` itself. The exception is a `position: sticky` subtree, and it is not a small one.
 * Sticky exists precisely to stop an element moving relative to the viewport, so once it is stuck
 * neither it nor anything inside it reports a rect that still says where it sits in the content
 * flow — `rect.top` becomes "where it is parked", not "how far down the document it lives".
 * Re-measure while stuck and `contentTop` comes back as roughly the *current scroll position*,
 * which makes progress negative, `clamp01` floors it to 0, and — because the measurement is cached
 * for the whole epoch — it stays 0 for the rest of the effect's life.
 *
 * `preparePin` already dodges this for the element it makes sticky itself, by tracking the parent
 * when it has no spacer to measure instead (`contentAnchor` covers the spacer case; see
 * `TrackOptions.contentAnchor`). This function is the same move generalised to anything nested
 * *inside* someone else's sticky subtree, which is exactly what `horizontal-scroll`'s track and
 * `sequence-scrub`'s image are.
 *
 * The outermost sticky ancestor is the one to escape from: its parent is the box that actually
 * scrolls. For the demo's `.track`, that walk lands on `.track-stage`, which is never stuck.
 *
 * @complexity O(d) time in the element's depth, once per geometry epoch; O(1) space.
 * @overallScore 100
 */
function geometrySource(el: Element, positionOf: PositionReader): Element {
  let outermostSticky: Element | null = null
  for (let node: Element | null = el; node; node = node.parentElement) {
    if (positionOf(node) === 'sticky') outermostSticky = node
  }
  return outermostSticky?.parentElement ?? el
}

/** `el`'s viewport-relative top, read from whichever box honestly moves with the content. */
function sourceTop(
  el: Element,
  box: ElementGeometry,
  measure: Measurer,
  positionOf: PositionReader,
): number {
  const source = geometrySource(el, positionOf)
  return source === el ? box.top : measure(source).top
}

export type ProgressHandler = (progress: number, frame: ScrollFrame, raw: number) => void

/** Hold the endpoint while still publishing on resize so geometry-driven outputs can update. */
export function latchProgress(handler: ProgressHandler, latch?: boolean): ProgressHandler {
  if (!latch) return handler
  let complete = false
  return (progress, frame) => {
    if (progress === 1) complete = true
    handler(complete ? 1 : progress, frame, progress)
  }
}

/**
 * Drive `onProgress` with the element's scroll progress in [0, 1].
 *
 * Progress is 0 when the tracked flow position reaches `options.stickyEl`'s sticky offset (the
 * scrollport's top edge, y = 0, when there is no `stickyEl`) and 1 once the scroll has advanced by
 * `distance`. Measurements are cached against the scheduler's epoch, so a frame costs arithmetic
 * rather than a layout flush.
 *
 * @param el - Element whose position drives progress.
 * @param ctx - Prepare context supplying the scheduler and root resolver.
 * @param options - Distance and an optional injected measurer.
 * @param onProgress - Called once per scheduled frame.
 * @returns Teardown that unsubscribes from the scheduler.
 * @complexity O(1) per frame after the first measurement of each epoch; O(1) space.
 * @overallScore 100
 */
export function trackProgress(
  el: Element,
  ctx: PrepareContext,
  options: TrackOptions,
  onProgress: ProgressHandler,
): Cleanup {
  const measure = options.measure ?? domGeometry
  const positionOf = options.positionOf ?? domPosition
  const offsetOf = options.offsetOf ?? domOffsetTop
  const publish = latchProgress(onProgress, ctx.scrollLatch)
  let scrollTop = 0

  let scrollportTop = 0

  /*
   * Cache the element's offset within the scroller's *content*, not its viewport-relative one.
   *
   * Two things are going on. First, the epoch only advances on resize, so caching `rect.top` —
   * the one number that changes on every scroll — would freeze progress at its first-frame value.
   * Content offset is epoch-stable *for an element that moves with the content*. Second, `measure`
   * is viewport-relative while `scrollTop` is local to the resolved root, so subtracting the
   * scrollport's own viewport offset converts between the two; without it, every nested
   * `overflow: auto` container is wrong by exactly the scroller's position on screen.
   *
   * The "moves with the content" caveat is load-bearing and used to be missing — see
   * `geometrySource`. Height still comes from `el` itself, so `resolveDistance`'s default and its
   * percentage basis are unchanged.
   *
   * `stickyOffset` is the third correction, folded in here rather than at the call site, so it is
   * re-read on the same schedule as everything else: once per epoch, alongside a resize, not once
   * at setup and never again — an `offset-top` authored in `vh` changes with the viewport exactly
   * as `distance` does. See `TrackOptions.stickyEl` for why it has to be subtracted at all.
   */
  const geometry = createMeasureCache(() => {
    const box = measure(el)
    const anchor = options.contentAnchor ? measure(options.contentAnchor) : null
    const top = anchor ? anchor.top - box.height : sourceTop(el, box, measure, positionOf)
    const stickyOffset = options.stickyEl ? offsetOf(options.stickyEl) : 0
    return {
      contentTop: top - stickyOffset - scrollportTop + scrollTop,
      height: box.height,
      // Only read on the `spacerIsAuthoritative` path below, but measured here so it shares the
      // one layout flush per epoch that everything else in this cache already pays for.
      anchorHeight: anchor?.height ?? 0,
    }
  })

  /*
   * Decided once, because it is a property of the authored string rather than of the viewport.
   *
   * `calc(100vh - 4rem)` is a valid `type: 'length'` (see `core/params.ts`) and reaches the
   * spacer's `height` intact, where the browser resolves it perfectly. `toPixels` cannot: it owns
   * no CSS expression engine on purpose, so it handed back its fallback — the element's own height
   * — and progress scrubbed over a range that had nothing to do with the reserved scroll room. One
   * authored distance, two different numbers, and nothing said so.
   */
  const authoredDistance = options.distance ?? ''
  const opaqueDistance = authoredDistance !== '' && !resolvesToPixels(authoredDistance)
  if (opaqueDistance && !options.contentAnchor) warnUnmeasurable(ctx, authoredDistance)

  /*
   * Broader than `opaqueDistance`, on purpose, and only consulted below when a spacer exists to
   * measure. A `calc()` `toPixels` cannot evaluate is already caught by `resolvesToPixels`, but
   * `50%` is not — `toPixels` converts it without complaint, against whichever element
   * `trackProgress` happens to be measuring. `%` means "of my own containing block", a fact fixed by
   * the CSS box the value is applied to, not by any basis this module passes in: the spacer's own
   * `height: 50%` resolves against its own containing block, and nothing keeps that the same box as
   * `resolveDistance`'s `percentBasis` here. A percentage is exactly as untrustworthy as a `calc()`
   * the moment a spacer exists to disagree with — it just fails silently instead of falling back
   * visibly, which is worse.
   *
   * This never widens the warning above: without a spacer there is nothing for a percentage to
   * disagree with, and `resolveDistance` already answers it correctly against the one basis that
   * exists — `box.height`, the same element the percentage was authored against.
   */
  const spacerIsAuthoritative = authoredDistance !== '' && usesPercentBasis(authoredDistance)

  return ctx.scheduler.subscribe(ctx.rootFor(el), (frame) => {
    scrollTop = frame.metrics.scrollTop
    scrollportTop = frame.metrics.viewportTop
    const box = geometry.read(frame.epoch)
    /*
     * An expression the browser has already resolved is read back off the spacer rather than
     * re-derived — the same move `domOffsetTop` makes for `offset-top`, and for the same reason.
     * `contentAnchor` is by definition a box the library inserted exactly `distance` tall, so its
     * measured height *is* the authored distance: browser-resolved, re-measured every epoch, and
     * therefore agreeing with the reserved scroll room by construction rather than by coincidence.
     */
    const span =
      spacerIsAuthoritative && options.contentAnchor
        ? box.anchorHeight
        : resolveDistance(options.distance, { top: 0, height: box.height }, frame)
    const progress = progressFrom(box.contentTop + (options.startOffset ?? 0) - scrollTop, span)
    publish(progress, frame, progress)
  })
}

/**
 * Any basis at all, for asking whether a value has a unit `toPixels` knows.
 *
 * The question is about the string's shape — which unit it carries, or whether it is an
 * expression — so the numbers here never reach a result and are arbitrary.
 */
const PROBE_BASIS: LengthBasis = {
  viewportWidth: 1,
  viewportHeight: 1,
  percentBasis: 1,
  fontSize: 16,
  rootFontSize: 16,
}

/**
 * `PROBE_BASIS` with a different `percentBasis`, so comparing `toPixels` against both answers
 * "does this value's result depend on `percentBasis` at all" — see `usesPercentBasis`.
 */
const PROBE_BASIS_ALT_PERCENT: LengthBasis = { ...PROBE_BASIS, percentBasis: 2 }

/**
 * Whether `toPixels` can convert this authored length to a number at all.
 *
 * Asked with `NaN` as the fallback, which is the only way to tell a real conversion apart from
 * `toPixels` giving up — the two are indistinguishable when the fallback is a plausible pixel
 * value, which is exactly how a `calc()` distance passed for a working one.
 *
 * @param value - An authored value already accepted as `type: 'length'`.
 * @returns Whether it is a plain number-and-unit this module can resolve.
 * @complexity O(n) time in value length; O(1) space.
 * @overallScore 100
 */
function resolvesToPixels(value: string): boolean {
  return Number.isFinite(toPixels(value, PROBE_BASIS, Number.NaN))
}

/**
 * Whether an authored distance's resolved pixel value depends on `percentBasis` — a plain `%`, or
 * an expression `toPixels` cannot evaluate at all (which trivially "depends", since nothing rules
 * it out).
 *
 * Answered by probing `toPixels` with two bases that differ only in `percentBasis` and comparing
 * the results, rather than a second regex or exporting `toPixels`'s parsing internals: a value
 * carrying no `%` produces the same number against both, and one that does produces two different
 * numbers. `100vh`, `400px`, and `2rem` all resolve identically for the JS tracker and a CSS
 * spacer — the viewport and the root font size are one global value, not per-element — so this is
 * the one unit family that actually needs the check.
 *
 * @param value - An authored value already accepted as `type: 'length'`.
 * @returns Whether a spacer, if one exists, is the only trustworthy source for this distance.
 * @complexity O(n) time in value length; O(1) space.
 * @overallScore 100
 */
function usesPercentBasis(value: string): boolean {
  const primary = toPixels(value, PROBE_BASIS, Number.NaN)
  if (!Number.isFinite(primary)) return true
  return primary !== toPixels(value, PROBE_BASIS_ALT_PERCENT, Number.NaN)
}

/**
 * Say so when an authored distance cannot be measured and the element's height stands in.
 *
 * Silence is the failure mode this library treats as the worst one: the effect still scrubs, just
 * over the wrong range, and nothing distinguishes that from a badly chosen distance. Naming the
 * value and the way out costs one warning.
 *
 * @complexity O(1) time and space.
 * @overallScore 100
 */
function warnUnmeasurable(ctx: PrepareContext, distance: string): void {
  ctx.warn(
    `distance "${distance}" is a CSS expression this effect cannot measure, so progress runs ` +
      `over the element's own height instead — author a plain length like "200vh", or turn on ` +
      `spacer:true so the distance can be measured from the box the library reserves.`,
  )
}

/**
 * Resolve the authored distance to pixels, defaulting to the element's own height.
 *
 * A zero or negative span is the degenerate case that matters — an element with no height, or one
 * measured before layout settles. `progressFrom` treats it as "not started" rather than dividing.
 *
 * Values `toPixels` cannot convert, and percentages, never reach here with a spacer in play:
 * `trackProgress` measures those off the spacer instead — see `usesPercentBasis` — and warns when
 * there is no spacer to measure an unconvertible value from.
 *
 * @complexity O(n) time in the authored value's length; O(1) space.
 * @overallScore 100
 */
function resolveDistance(
  distance: string | undefined,
  box: ElementGeometry,
  frame: ScrollFrame,
): number {
  return resolveSharedDistance(distance, box.height, {
    width: frame.metrics.viewportWidth,
    height: frame.metrics.viewportHeight,
  })
}

// Moved to src/shared/scroll/progress.ts (platform-free); re-exported so every import path is unchanged.
export { progressFrom }
