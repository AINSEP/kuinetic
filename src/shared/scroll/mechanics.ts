import { BREAKPOINT_NAMES } from '../breakpoints.js'
import type { JavascriptPrimitiveDescriptor, PresetDescriptor } from '../motion/descriptors.js'
import { SCOPE_PARAM } from '../target.js'
import { AUTOPLAY_PARAM, HOVER_PARAM, TIMELINE_AGNOSTIC } from '../timing/parameters.js'
import { PAUSE_PARAMETER } from '../transitions/pause.js'
import { attributeChannel, SUBTREE_CHANNEL } from '../types.js'
import type { ParamSpec } from '../types.js'
import { distanceParam, stickyParams } from './parameters.js'

const TARGET_PARAM: ParamSpec = { type: 'text', default: '', cssProperty: '--kui-target' }

const scrollLifecycle = {
  timelines: TIMELINE_AGNOSTIC,
  activations: ['manual', 'load', 'enter'],
  defaultActivation: 'load',
  perfClass: 'compositor',
  reducedMotion: 'disable',
} as const

export const PIN_DESCRIPTOR: JavascriptPrimitiveDescriptor = {
  ...scrollLifecycle,
  id: 'pin',
  // `position: sticky` and its `top` (`setSticky`): the host's position is what it holds. The
  // spacer it can insert is a sibling, not a child, so the host's subtree is not claimed. And the
  // `data-kui-pinned` flag it publishes while holding.
  channels: ['position', 'progress', attributeChannel('data-kui-pinned')],
  parameters: {
    ...distanceParam,
    ...stickyParams,
    'sticky-above': { type: 'keyword', default: '', keywords: BREAKPOINT_NAMES, cssProperty: '' },
    'sticky-below': { type: 'keyword', default: '', keywords: BREAKPOINT_NAMES, cssProperty: '' },
  },
  perfClass: 'layout',
}

export const SCROLL_PROGRESS_DESCRIPTOR: JavascriptPrimitiveDescriptor = {
  ...scrollLifecycle,
  id: 'scroll-progress',
  // `data-kui-step` beside `progress`: with `steps:` this publishes the same index attribute (and
  // its `--kui-step` twin) a `carousel` does, so the two on one element would overwrite each
  // other's step every frame. The claim is static, so it holds with `steps:0` too — a list can't
  // be composed or refused per param value. One claim covers both writes: every primitive that
  // writes the `--kui-step` index also writes the attribute, so a separate channel for the
  // property could never change a decision.
  channels: ['progress', attributeChannel('data-kui-step')],
  parameters: {
    ...distanceParam,
    smooth: { type: 'keyword', default: 'false', keywords: ['true', 'false'], cssProperty: '--kui-smooth' },
    page: { type: 'keyword', default: 'false', keywords: ['true', 'false'], cssProperty: '--kui-page' },
    steps: { type: 'number', default: '0', cssProperty: '--kui-steps' },
    // Same name, same shape and the same validation as scroll-spy's: one `target:` convention
    // across the library rather than a second word for "the elements this effect marks".
    target: TARGET_PARAM,
    // Which tree `target:` is searched in. Unset means this primitive's own historical answer —
    // see `prepareProgress`. One declaration, shared: `effects/step-marking.ts`.
    scope: SCOPE_PARAM,
  },
}

export const HORIZONTAL_TRACK_DESCRIPTOR: JavascriptPrimitiveDescriptor = {
  ...scrollLifecycle,
  id: 'horizontal-track',
  channels: ['translate', 'progress'],
  parameters: {
    ...distanceParam,
    travel: { type: 'text', default: 'auto', cssProperty: '--kui-travel' },
    // Same name, same shape and the same validation as scroll-spy's and media-scrub's: one
    // `target:` convention across the library. Naming the row that moves is also what opts this
    // primitive into owning the stage, the sticky window and the row's layout itself.
    target: TARGET_PARAM,
    // Which tree `target:` is searched in. Unset means this primitive's own historical answer —
    // see `prepareHorizontal`. One declaration, shared: `effects/step-marking.ts`.
    scope: SCOPE_PARAM,
    'offset-top': {
      type: 'length',
      default: 'var(--kui-pin-offset, 0px)',
      cssProperty: '--kui-offset-top',
    },
  },
}

export const MEDIA_SCRUB_DESCRIPTOR: JavascriptPrimitiveDescriptor = {
  ...scrollLifecycle,
  id: 'media-scrub',
  // `position`: it holds its host the way a pin does (`position: sticky` and its `top`).
  channels: ['media', 'progress', 'position'],
  parameters: {
    ...distanceParam,
    // A scrub is a hold, so it needs the same two knobs a pin does. Declaring them here is what
    // lets `sequence-scrub` become one attribute with no wrapper at all.
    ...stickyParams,
    frames: { type: 'number', default: '1', cssProperty: '--kui-frames' },
    src: { type: 'text', default: '', cssProperty: '--kui-src' },
    // The preferred form. `frames:`/`src:` remain for sequences too long to author as tags.
    target: TARGET_PARAM,
    // Which tree `target:` is searched in. Unset means this primitive's own historical answer —
    // see `prepareMediaScrub`. One declaration, shared: `effects/step-marking.ts`.
    scope: SCOPE_PARAM,
  },
  perfClass: 'paint',
}

export const SCROLL_SPY_DESCRIPTOR: JavascriptPrimitiveDescriptor = {
  ...scrollLifecycle,
  id: 'scroll-spy',
  channels: [attributeChannel('data-kui-active')],
  parameters: {
    // `distance`: the per-section form only. `offset-top`: the container form only. Each is a
    // no-op — warned, not silent — in the other; see `prepareScrollSpySingle` and
    // `prepareScrollSpyContainer`.
    ...distanceParam,
    // Same name and meaning in both forms: the link(s) this instance marks. Per-section, the
    // one link this section names; with `sections:`, every link `target:` matches, each paired
    // to its own section by `href`. See `prepareScrollSpyContainer`.
    target: TARGET_PARAM,
    // Which tree `target:` is searched in — and the one place in the library where the *same*
    // declared parameter has two historical answers, because the two forms below resolve it
    // differently on purpose: `'page'` per-section (the nav link is elsewhere by definition),
    // `'self'` in the container form. Unset means "each form keeps its own"; see
    // `prepareScrollSpySingle` and `prepareScrollSpyContainer`.
    scope: SCOPE_PARAM,
    // Presence, not value, selects the container form: authoring this at all switches
    // `prepareScrollSpy` from one-section-per-instance to one-instance-on-the-shared-ancestor.
    sections: { type: 'text', default: '', cssProperty: '--kui-sections' },
    'offset-top': { type: 'length', default: '0px', cssProperty: '--kui-offset-top' },
  },
}

export const SMOOTH_SCROLL_DESCRIPTOR: JavascriptPrimitiveDescriptor = {
  ...scrollLifecycle,
  id: 'smooth-scroll',
  /*
   * Its own channel, not the `'layout'` bucket it used to share with `pin`, `stacking-cards` and
   * `scroll-snap` (a bucket since split into the properties each writes). The channel model exists to stop two effects fighting over the same CSS
   * property, and this one writes exactly `scroll-behavior` — a property that describes how a
   * *user-or-script-initiated* scroll is performed, and that no other primitive touches.
   *
   * On `'layout'` it made a legitimate pairing impossible. Both `smooth-scroll` and
   * `scroll-snap` have to sit on the document element to have any effect at all — neither
   * `scroll-behavior` nor `scroll-snap-type` is propagated to the viewport from `<body>` — so
   * "apply them to nested elements", the advice the conflict message gives, has no valid
   * nesting to offer here. `data-kui="smooth-scroll-to, scroll-snap-y"` on `<html>` is the
   * ordinary way to ask for smooth anchor jumps on a page that also snaps, and it was refused
   * for a collision that cannot happen: the two write disjoint properties.
   */
  channels: ['scroll-behavior'],
  parameters: {
    behavior: { type: 'keyword', default: 'smooth', cssProperty: '--kui-scroll-behavior', keywords: ['smooth', 'auto'] },
  },
  perfClass: 'layout',
}

export const SCROLL_SNAP_DESCRIPTOR: JavascriptPrimitiveDescriptor = {
  ...scrollLifecycle,
  id: 'scroll-snap',
  // `scroll-snap-type`, and with `target:` the container it makes of the host (`installSnapContainer`):
  // `overflow`, and `display: flex` on the x axis — `discrete`'s property. A claim is static, so
  // it holds without `target:` too. The subtree likewise: with no `target:` the host's children
  // are the snap items, each given a `scroll-snap-align`.
  channels: ['scroll-snap-type', 'overflow', 'discrete', SUBTREE_CHANNEL],
  parameters: {
    axis: { type: 'keyword', default: 'y', cssProperty: '--kui-axis', keywords: ['x', 'y'] },
    strictness: {
      type: 'keyword',
      default: 'mandatory',
      cssProperty: '--kui-snap-strictness',
      keywords: ['mandatory', 'proximity'],
    },
    align: {
      type: 'keyword',
      default: 'start',
      cssProperty: '--kui-snap-align',
      keywords: ['start', 'center', 'end'],
    },
    // Names the snap items. Also what opts this primitive into owning the scroll container
    // itself — see `installSnapContainer`. Without it, the direct children are the items and
    // the page keeps its own `overflow`, exactly as before.
    target: TARGET_PARAM,
    // Which tree `target:` is searched in. Unset means this primitive's own historical answer —
    // see `prepareSnap`. One declaration, shared: `effects/step-marking.ts`.
    scope: SCOPE_PARAM,
    // Steps through the items on a timer; see `snap-autoplay.ts`.
    autoplay: AUTOPLAY_PARAM,
    pause: PAUSE_PARAMETER,
    hover: HOVER_PARAM,
  },
  perfClass: 'layout',
}

export const SCROLL_MECHANICS_PRESET_DESCRIPTORS: readonly PresetDescriptor[] = [
  // --- pinning ---------------------------------------------------------------------------
  // The default carries a spacer: a pin longer than its containing block silently does nothing,
  // and that is the single most common way authors get sticky wrong.
  { name: 'pin-section', primitive: 'pin', params: { distance: '100vh', spacer: 'true' }, phase: 'idle' },
  { name: 'pin-until', primitive: 'pin', params: { spacer: 'false' }, phase: 'idle' },
  { name: 'pin-spacer', primitive: 'pin', params: { spacer: 'true' }, phase: 'idle' },
  // Applied per card; each card sticks at its own offset and the stack builds up naturally.
  { name: 'stacking-cards', primitive: 'pin', params: { spacer: 'false' }, phase: 'idle' },

  // --- progress publishing ---------------------------------------------------------------
  { name: SCROLL_PROGRESS_DESCRIPTOR.id, primitive: SCROLL_PROGRESS_DESCRIPTOR.id, phase: 'idle' },
  { name: 'scrollytelling-step', primitive: SCROLL_PROGRESS_DESCRIPTOR.id, params: { steps: '4' }, phase: 'idle' },

  // --- travel ------------------------------------------------------------------------------
  { name: 'horizontal-scroll', primitive: 'horizontal-track', phase: 'idle' },

  // --- media -------------------------------------------------------------------------------
  /*
   * `spacer:true` is what deletes the `.scrub-stage` wrapper a page used to hand-write.
   *
   * It could not be switched on until the tracker stopped measuring against the parent. A scrub
   * makes itself sticky, and `geometrySource` escapes a sticky subtree by taking its parent — so
   * with the wrapper gone the scrub was measured against whatever section contained it. Measured
   * on `demo/scroll.html`: the parent started 926px above the scrub against a 1817px distance, so
   * progress reached 51% before the element had even stuck and half the sequence played off
   * screen. The wrapper was not ceremony; it was the tight box that made the parent honest.
   *
   * `trackProgress`'s `contentAnchor` is the fix. Progress is read from the spacer, which the
   * library inserts, is exactly `distance` tall, is never sticky, and moves with the content — so
   * there is no wrapper to write and nothing to disagree with.
   *
   * `video-scrub` stays off: a video positioned by the page is not asking the library for a box.
   */
  // `requiresOwnSubtree: true` on both — moot for `compile.ts`'s lift, since `media-scrub` already
  // declares its own `target` parameter and is never lifted at all (see `liftTarget`), but still
  // correct for `test/css-invariants.test.ts`'s generated scan, which derives the 16-name list from
  // `src/css/*.css` alone and does not know which primitives self-manage `target:`.
  {
    name: 'sequence-scrub',
    primitive: MEDIA_SCRUB_DESCRIPTOR.id,
    params: { spacer: 'true' },
    requiresOwnSubtree: true,
    phase: 'idle',
  },
  { name: 'video-scrub', primitive: MEDIA_SCRUB_DESCRIPTOR.id, requiresOwnSubtree: true, phase: 'idle' },

  // --- navigation --------------------------------------------------------------------------
  { name: SCROLL_SPY_DESCRIPTOR.id, primitive: SCROLL_SPY_DESCRIPTOR.id, phase: 'idle' },

  // --- native CSS passthroughs ---------------------------------------------------------------
  { name: 'smooth-scroll-to', primitive: 'smooth-scroll', phase: 'idle' },
  { name: 'scroll-snap-x', primitive: SCROLL_SNAP_DESCRIPTOR.id, params: { axis: 'x' }, phase: 'idle' },
  { name: 'scroll-snap-y', primitive: SCROLL_SNAP_DESCRIPTOR.id, params: { axis: 'y' }, phase: 'idle' },
]
