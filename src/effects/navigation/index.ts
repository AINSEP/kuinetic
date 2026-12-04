import type {
  Cleanup,
  EffectParams,
  Preset,
  Primitive,
  TransitionSegment,
} from '../../core/types.js'
import type { PrepareContext } from '../../core/effect-context.js'
import { deferPrepare } from '../../core/instances.js'
import type { Registry } from '../../core/registry.js'
import { withTimingContract } from '../shared.js'
import { presetFromDescriptor, primitiveFromDescriptor } from '../catalog/descriptor-bindings.js'
import {
  BACK_TO_TOP_DESCRIPTOR,
  DRAWER_SLIDE_DESCRIPTOR,
  HEADER_HIDE_DESCRIPTOR,
  HEADER_SHRINK_DESCRIPTOR,
  NAV_CSS_PRESET_DESCRIPTORS,
  NAV_CSS_PRIMITIVE_DESCRIPTORS,
  NAV_JS_PRESET_DESCRIPTORS,
  backToTopVisible,
  headerHideAt,
  headerShrinkAt,
} from '../../shared/motion/navigation.js'
import type { PrimitiveDescriptor } from '../../shared/motion/descriptors.js'
import { createAttributeLedger } from '../../core/owned-styles.js'
import { cloneParameters } from '../../core/descriptor-bindings.js'

/**
 * Navigation effects (catalog section M).
 *
 * Boundary, same as section H's FLIP group: these animate a menu, header, or drawer *you*
 * control. None of them own `aria-expanded`, focus trapping, roving tabindex, or Escape-to-close
 * — that is an accessible-menu-component's job, not an animation primitive's. An author wires the
 * open/closed state (a class, an attribute, a framework) and triggers playback; this module only
 * ever supplies the motion.
 *
 * Three of the eight names — `header-shrink`, `header-hide-on-scroll`, `back-to-top-fade` — react
 * to raw scroll position rather than a trigger, so they share one small helper over the same
 * `ctx.scheduler`/`ctx.rootFor` primitives every scroll-mechanics effect already uses.
 */

// --- CSS-tier: menu-stagger-open, menu-fullscreen, dropdown-open, mega-menu-drop, drawer-slide ---

export const NAV_CSS_PRIMITIVES: Primitive[] = NAV_CSS_PRIMITIVE_DESCRIPTORS.map((descriptor) => ({
  ...primitiveFromDescriptor(descriptor),
  // Only the drawer names a default: it opens on a click rather than showing on load.
  ...(descriptor === DRAWER_SLIDE_DESCRIPTOR ? { defaultActivation: 'click' as const } : {}),
}))

/*
 * Phase (see `EffectPhase`, `core/channels.ts`): four of these five names are genuine entrances and
 * declare `phase: 'entrance'` below. Checked against `navigation.css` itself, not assumed from "a
 * menu panel looks like a reveal":
 *
 * - `kui-nav-reveal` (`menu-stagger-open`) and `kui-panel-reveal` (`dropdown-open`,
 *   `mega-menu-drop`) declare a bare `from` block and no `to` — `opacity`/`translate` resolve
 *   against the underlying cascade value once the animation ends, the same release `fade-up`'s
 *   `kui-in-up` makes, which is what `entrance`'s contract requires.
 * - `kui-drawer-slide-right` (`drawer-slide`) is the same shape on `translate` alone: `from {
 *   translate: 100% 0; }`, no closing step.
 *
 * `menu-fullscreen` is the one name here that is correctly left unphased: its keyframe
 * (`kui-menu-fullscreen`) closes with a real `to` — `opacity: 0` to `1`, `clip-path: circle(0%)` to
 * `circle(150%)` — so `animation-fill-mode: both` pins both channels at the authored endpoint
 * instead of releasing them, the same closed shape `blur-up`/`wipe-*` have in `catalog/media.ts`.
 * Declaring it `entrance` would be the silent-clobber bug this whole axis exists to prevent: a
 * composed hover on `clip-path` or `opacity` would compile without a warning and then simply never
 * show, because the fullscreen panel's own `to` step has already claimed the property for good.
 */
export const NAV_CSS_PRESETS: Preset[] = NAV_CSS_PRESET_DESCRIPTORS.map(presetFromDescriptor)

// --- JS-tier: header-shrink, header-hide-on-scroll, back-to-top-fade — raw scroll position ---

/**
 * These three read `scrollTop` on every frame and publish a progress number or a boolean
 * attribute from it. There is no clock anywhere in that: a header is shrunk by *where the page
 * is*, so it has no start moment for a delay to be measured from, no span for a duration to set,
 * and no curve for an easing to bend. The transition an author actually sees is theirs, declared
 * in their own stylesheet against `[data-kui-shrunk]`/`[data-kui-hidden]`/`[data-kui-visible]` —
 * which is exactly where they should write the timing they want.
 */
const NAV_SCROLL_TIMING_REASON =
  'it reacts to scroll position rather than a clock, so style the state attribute it publishes ' +
  'and put your timing there'

function navPrimitive(descriptor: PrimitiveDescriptor, prepare: NonNullable<Primitive['prepare']>): Primitive {
  return {
    id: descriptor.id,
    renderer: 'javascript',
    channels: [...descriptor.channels],
    parameters: cloneParameters(descriptor.parameters),
    supportedTimelines: [...descriptor.timelines!],
    supportedActivations: [...descriptor.activations!],
    defaultActivation: 'load',
    perfClass: descriptor.perfClass!,
    // A scroll-position reaction, like the scroll-mechanics category: shortening its "duration"
    // is meaningless because the position, not a clock, drives it.
    reducedMotion: descriptor.reducedMotion!,
    prepare: withTimingContract(descriptor.id, { because: NAV_SCROLL_TIMING_REASON }, prepare),
  }
}

/**
 * Subscribe to raw scroll-top position, not element-relative progress — `header-shrink` measures
 * distance from the page's own top, which `scroll-mechanics/tracker.ts`'s `trackProgress` does not
 * model (it tracks an element's position through the scrollport, not the root's scrollTop).
 *
 * @complexity O(1) per scroll frame; O(1) space.
 * @overallScore 100
 */
function subscribeScrollTop(el: Element, ctx: PrepareContext, onScrollTop: (top: number) => void): Cleanup {
  return ctx.scheduler.subscribe(ctx.rootFor(el), (frame) => onScrollTop(frame.metrics.scrollTop))
}

/**
 * Shrink a header past a scroll offset by publishing progress as a custom property; the CSS side
 * interpolates padding/font-size from it, so the browser — not this callback — animates the
 * transition smoothly on every frame.
 *
 * The parameter is named `offset`, not `threshold` — `threshold:` is a reserved element-scoped
 * keyword in `parse.ts` (the `IntersectionObserver` threshold for `on:enter`), hoisted out of
 * `spec.params` before a primitive ever sees it. An authored `threshold:120` here would silently
 * vanish and this primitive would always see its own default instead.
 *
 * @complexity O(1) per scroll frame; O(1) space.
 * @overallScore 100
 */
function prepareHeaderShrink(el: Element, params: EffectParams, ctx: PrepareContext): Cleanup {
  const offset = params.num('offset', 120)
  // Through a ledger, like `pin`'s `data-kui-pinned`: a raw `setAttribute` has no teardown, so
  // the state the library stamped stayed in the author's markup after `reset()` forever.
  const state = createAttributeLedger(el)
  const unsubscribe = subscribeScrollTop(el, ctx, (top) => {
    const { progress, shrunk } = headerShrinkAt(top, offset)
    ctx.style.set('--kui-shrink', progress.toFixed(4))
    state.set('data-kui-shrunk', String(shrunk))
  })
  return () => {
    unsubscribe()
    state.restore()
  }
}

/**
 * Hide a header on scroll-down, reveal it on scroll-up — the two-directional case
 * `header-shrink`'s one-directional progress cannot express.
 *
 * @complexity O(1) per scroll frame; O(1) space.
 * @overallScore 100
 */
function prepareHeaderHide(el: Element, params: EffectParams, ctx: PrepareContext): Cleanup {
  const minDelta = params.num('offset', 8)
  let last = 0
  const state = createAttributeLedger(el)
  const unsubscribe = subscribeScrollTop(el, ctx, (top) => {
    const decision = headerHideAt(top, last, minDelta)
    if (!decision) return
    state.set('data-kui-hidden', String(decision.hidden))
    last = decision.last
  })
  return () => {
    unsubscribe()
    state.restore()
  }
}

/**
 * Show a "back to top" control once the page has scrolled past an offset.
 *
 * @complexity O(1) per scroll frame; O(1) space.
 * @overallScore 100
 */
function prepareBackToTop(el: Element, params: EffectParams, ctx: PrepareContext): Cleanup {
  const offset = params.num('offset', 400)
  const state = createAttributeLedger(el)
  const unsubscribe = subscribeScrollTop(el, ctx, (top) => {
    state.set('data-kui-visible', String(backToTopVisible(top, offset)))
  })
  return () => {
    unsubscribe()
    state.restore()
  }
}

export const NAV_JS_PRIMITIVES: Primitive[] = [
  navPrimitive(HEADER_SHRINK_DESCRIPTOR, deferPrepare(prepareHeaderShrink)),
  navPrimitive(HEADER_HIDE_DESCRIPTOR, deferPrepare(prepareHeaderHide)),
  navPrimitive(BACK_TO_TOP_DESCRIPTOR, deferPrepare(prepareBackToTop)),
]

/** Every literal transition timing pinned here is transcribed from navigation.css's own bare
 * `transition:` declarations, none of which read a `--kui-<id>-duration` var the way the hover
 * family does — these three react to scroll position, not a clock, so there is no generated
 * per-primitive duration to defer to (see `NAV_SCROLL_TIMING_REASON` above). */
const HEADER_SHRINK_TRANSITIONS: TransitionSegment[] = [
  { property: 'padding-block', duration: '200ms', easing: 'ease-out' },
  { property: 'font-size', duration: '200ms', easing: 'ease-out' },
  { property: 'box-shadow', duration: '200ms', easing: 'ease-out' },
]

const NAV_JS_TRANSITIONS: Record<string, TransitionSegment[]> = {
  'header-shrink': HEADER_SHRINK_TRANSITIONS,
  'header-hide-on-scroll': [{ property: 'translate', duration: '220ms', easing: 'ease-out' }],
  'back-to-top-fade': [
    { property: 'opacity', duration: '200ms', easing: 'ease-out' },
    { property: 'translate', duration: '200ms', easing: 'ease-out' },
  ],
}

export const NAV_JS_PRESETS: Preset[] = NAV_JS_PRESET_DESCRIPTORS.map((descriptor) => ({
  ...presetFromDescriptor(descriptor),
  transitions: NAV_JS_TRANSITIONS[descriptor.name]!,
}))

export const NAVIGATION_PRIMITIVES: Primitive[] = [...NAV_CSS_PRIMITIVES, ...NAV_JS_PRIMITIVES]
export const NAVIGATION_PRESETS: Preset[] = [...NAV_CSS_PRESETS, ...NAV_JS_PRESETS]

/**
 * Register the navigation catalog.
 *
 * @param registry - Registry to populate.
 * @returns The same registry, for chaining.
 * @complexity O(n) time in the number of primitives and presets.
 * @overallScore 100
 */
export function registerNavigation(registry: Registry): Registry {
  return registry.registerPrimitives(NAVIGATION_PRIMITIVES).registerPresets(NAVIGATION_PRESETS)
}
