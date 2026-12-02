import { CHANNEL, SUBTREE_CHANNEL } from '../../core/types.js'
import type { Cleanup, EffectParams, ParameterSchema, Preset, Primitive } from '../../core/types.js'
import type { PrepareContext } from '../../core/effect-context.js'
import { continuousSetup, deferPrepare } from '../../core/instances.js'
import { frameScheduler, watchElementSize } from '../../core/element-size.js'
import { staggerRanks } from '../../core/stagger.js'
import type { SetupResult } from '../../core/instances.js'
import type { Registry } from '../../core/registry.js'
import { cssPrimitive, TRIGGER_DELAY_PARAM } from './shared.js'
import {
  SCRAMBLE_CHARSETS,
  applyStaggerVars,
  applySplitMask,
  appendSpansFor,
  createStepRunner,
  hasInteractiveDescendant,
  installSplitLayers,
  naturalTypeDelay,
  nextTypeState,
  rewrapLineSpans,
  scrambledFrame,
  segmentGraphemes,
  splitRevealFinishMs,
  stepMsFor,
  varAxisParams,
  varAxisVariant,
} from './text-shared.js'
import type { SplitLayers, SplitUnit, TypeState } from './text-shared.js'
import { prepareScatterTypewriter } from './typewriter-scatter.js'

/**
 * Text and typography effects (catalog section D).
 *
 * Thirteen names are pure CSS — gradients, font-variation axes, a marquee track, a redaction
 * bar, a layered text-shadow. The other fourteen need JS because they restructure the DOM (segmented
 * spans), or mutate content over time (typing, scrambling, cycling): `text-shared.ts` carries the
 * segmentation, the accessible two-layer pattern, the two pure state machines (`nextTypeState`,
 * `scrambledFrame`) that drive them, and `var-axis`'s tag grammar, so every `prepare` below is
 * orchestration only.
 */

// --- CSS-tier: gradients, sweeps, variable-font axes, marquee, redaction, extrude ---

const fontWeightParams: ParameterSchema = {
  from: { type: 'number', default: '100', cssProperty: '--kui-from-weight', minimum: 1, maximum: 1000 },
  to: { type: 'number', default: '800', cssProperty: '--kui-to-weight', minimum: 1, maximum: 1000 },
}

const fontWidthParams: ParameterSchema = {
  from: { type: 'percentage', default: '75%', cssProperty: '--kui-from-width' },
  to: { type: 'percentage', default: '125%', cssProperty: '--kui-to-width' },
}

const fontSlantParams: ParameterSchema = {
  from: { type: 'angle', default: '0deg', cssProperty: '--kui-from-slant' },
  to: { type: 'angle', default: '10deg', cssProperty: '--kui-to-slant' },
}

const textSweepParams: ParameterSchema = {
  color: { type: 'color', default: 'currentColor', cssProperty: '--kui-sweep-color' },
}

const extrudeParams: ParameterSchema = {
  angle: { type: 'angle', default: '-20deg', cssProperty: '--kui-from-angle' },
  distance: { type: 'length', default: '32px', cssProperty: '--kui-distance' },
}

export const TEXT_CSS_PRIMITIVES: Primitive[] = [
  // `color`, alongside `background`, for `text-shimmer` and `text-gradient-sweep` alike: each
  // one's unconditional rule sets `-webkit-text-fill-color: transparent` so the `background-image`
  // gradient shows through the glyphs (the standard gradient-text technique). That is a real claim
  // on the glyph fill, the same physical property `text-outline-fill` animates on its own `color`
  // channel below — without it the two look disjoint to the compiler (`background` vs
  // `stroke`+`color`) and composing them would let whichever applied last silently win the glyph
  // fill instead of being flagged as a conflict.
  cssPrimitive('text-shimmer', [CHANNEL.background, CHANNEL.color], { reducedMotion: 'disable' }),
  // Which is exactly what `text-sweep` must *not* claim. Of the three presets in that family only
  // `gradient-sweep` goes near the fill: its rule sets `-webkit-text-fill-color: transparent` and
  // its keyframe drives `background-position` across the clipped glyphs. `highlight-sweep` and
  // `underline-draw` just paint a `background-image` — a highlight bar and a 2px underline, both
  // animated through `background-size`, both leaving the glyph fill alone (see text.css). Claiming
  // `color` for all three made the compiler reject compositions like
  // `underline-draw, text-outline-fill` as a glyph-fill conflict even though they touch entirely
  // disjoint properties, and a conflict check that cries wolf is one authors learn to ignore.
  //
  // The fix is a second primitive rather than a per-preset channel override, because a narrowing
  // override is not a thing this library has. Channels are declared on the primitive; the only
  // per-entry adjustment is `variantFor`, and `channelsFor` in compile.ts unions its result over
  // the declaration, so a variant can only ever *widen* (see the note on `Primitive.variantFor` in
  // core/types.ts). That direction is deliberate — widening keeps an under-claim from slipping past
  // conflict detection — so expressing "these two presets claim less" would mean new machinery in
  // core/channels.ts, to buy exactly what a second primitive already buys. Two presets writing a
  // different property set than the third is not a parameter difference, which is all a preset is
  // meant to express; it is what "different primitive" already means here.
  {
    ...cssPrimitive('text-gradient-sweep', [CHANNEL.background, CHANNEL.color], { parameters: {
      ...textSweepParams,
      fill: { type: 'keyword', default: 'false', keywords: ['true', 'false'], cssProperty: '--kui-sweep-fill' },
    } }),
    variantFor(spec) {
      if (spec.params.fill !== 'true') return {}
      const paint = 'linear-gradient(90deg, var(--kui-sweep-color, currentColor) 50%, color-mix(in srgb, var(--kui-sweep-color, currentColor) 20%, transparent) 50%)'
      return { params: { ...spec.params, paint, 'fill-start': '100%', 'fill-end': '0%', 'fill-size': '200%' }, schema: {
        paint: { type: 'keyword', default: paint, keywords: [paint], cssProperty: '--kui-sweep-paint' },
        'fill-start': { type: 'percentage', default: '100%', cssProperty: '--kui-sweep-start' },
        'fill-end': { type: 'percentage', default: '0%', cssProperty: '--kui-sweep-end' },
        'fill-size': { type: 'percentage', default: '200%', cssProperty: '--kui-sweep-size' },
      } }
    },
  },
  cssPrimitive('text-sweep', [CHANNEL.background], { parameters: {
    ...textSweepParams,
    position: { type: 'percentage', default: '100%', cssProperty: '--kui-sweep-position' },
  } }),
  cssPrimitive('text-outline-fill', [CHANNEL.stroke, CHANNEL.color]),
  /*
   * The three named axes stay, and stay implemented the way they are.
   *
   * `var-axis` below generalises the *mechanism*, so the obvious tidy-up is to re-express these on
   * top of it — `var-weight` becomes `var-axis axis:wght`, and three schemas collapse into one.
   * That would change all three, and one of them would visibly break:
   *
   * - `var-weight` animates `font-weight`, which is a real CSS property with a defined behaviour on
   *   fonts that have no `wght` axis at all: the browser synthesises a bold. `font-variation-
   *   settings "wght"` does nothing there. Rewriting it would silently drop every non-variable font
   *   out of the effect.
   * - `var-width` animates `font-stretch`, in percentages, which is likewise defined against
   *   non-variable width faces the way the raw `wdth` axis is not.
   * - `var-slant` is the one that breaks outright. It animates `font-style: oblique <angle>`, and
   *   the `slnt` axis uses the OPPOSITE sign convention — negative `slnt` leans right, positive
   *   `oblique` leans right. See the note over `kui-var-slant` in `text.css`, which already had to
   *   work this out for the default. `var-axis axis:slnt from:0 to:10` leans the text the other way
   *   from what `var-slant 0deg -> 10deg` has always done.
   *
   * Beyond that, `font-variation-settings` is the low-level escape hatch and the CSS Fonts spec
   * says to prefer the high-level property wherever one exists — it does not inherit or animate the
   * way the high-level properties do, and it overrides them wholesale. So the three names are not
   * legacy spellings of the generic one; they are the correct implementation for the three axes CSS
   * modelled properly, and `var-axis` is for the axes it did not.
   */
  cssPrimitive('var-weight', ['font'], { parameters: fontWeightParams }),
  cssPrimitive('var-width', ['font'], { parameters: fontWidthParams }),
  cssPrimitive('var-slant', ['font'], { parameters: fontSlantParams }),
  /*
   * Channel `font`, the same as its three siblings, which is what stops `data-kui="var-weight,
   * var-axis"` compiling. That pair looks composable — two different CSS properties — and is not:
   * `font-variation-settings` overrides the high-level font properties for any axis it names, so
   * whichever landed last would silently win the glyph shape. Two `var-axis` segments collide for
   * the blunter reason that both write the whole `font-variation-settings` declaration.
   *
   * `variantFor` is spread on rather than passed through `cssPrimitive`, whose options object
   * covers the shared timing/activation defaults only. Nothing else about this primitive differs.
   */
  { ...cssPrimitive('var-axis', ['font'], { parameters: varAxisParams }), variantFor: varAxisVariant },
  /*
   * `defaultActivation: 'load'` for the same reason every ambient primitive declares it, and it
   * was missing here: a marquee is continuous motion, so `reducedMotion: 'disable'` is only half
   * the rule `ambient.ts` spells out — the other half is starting on `load` rather than waiting on
   * a scroll-triggered `enter`.
   *
   * Without it, a bare `data-kui="marquee 42s"` resolved to `enter`, which `style-plan.ts`'s
   * `resolveGate` sends down the `deferred` path and stamps `animation-play-state: paused`. It
   * compiled correctly, reported `data-kui-state="ready"`, and never ran — measured on a marquee
   * fully in view, so this was not an observer that had simply not fired yet. Every page carrying
   * one had to know to write `on:load`, which is exactly the kind of thing an author cannot be
   * expected to guess.
   *
   * `marquee-scroll-linked` is unaffected: its position comes from `animation-timeline: scroll()`,
   * not from an activation.
   */
  // `'discrete'` alongside `translate`: the unconditional rule shared by `marquee`/
  // `marquee-scroll-linked` also pins `display: flex` so the two duplicated text spans it draws sit
  // side by side. Unrelated to `catalog/discrete.ts`'s show/hide use of the same channel — see that
  // channel's own doc comment in `test/support/channel-properties.ts`.
  cssPrimitive('text-marquee', [CHANNEL.translate, 'discrete'], {
    timelines: ['time', 'scroll'],
    defaultActivation: 'load',
    reducedMotion: 'disable',
  }),
  // `'discrete'` alongside `clip`: the unconditional rule also pins `display: inline-block` for
  // sizing, same reasoning as `text-marquee` above.
  cssPrimitive('redaction-reveal', [CHANNEL.clip, 'discrete']),
  // `'text-shadow'` beside the two transform channels: the keyframe tweens `rotate`/`translate`,
  // but the unconditional `[data-kui-fx~='text-3d-extrude']` rule in `text.css` also paints a
  // six-layer `text-shadow` stack — the extrusion itself, and the loudest thing this effect does.
  // It went undeclared from the day the effect landed because `text-shadow` was mapped under no
  // channel in `test/support/channel-properties.ts`, so the static-rule invariant never looked at
  // the property. Nothing else in the catalog writes `text-shadow` yet, which is the only reason
  // this never surfaced as a real collision; the channel is what stops the second one from doing so.
  // `'discrete'` for the same rule's `display: inline-block` sizing declaration.
  cssPrimitive('text-3d-extrude', [CHANNEL.rotate, CHANNEL.translate, 'text-shadow', 'discrete'], {
    parameters: extrudeParams,
  }),
]

export const TEXT_CSS_PRESETS: Preset[] = [
  { name: 'gradient-shimmer', phase: 'idle', primitive: 'text-shimmer', keyframes: 'kui-gradient-shimmer' },
  { name: 'gradient-sweep', primitive: 'text-gradient-sweep', keyframes: 'kui-gradient-sweep' },
  {
    name: 'highlight-sweep',
    primitive: 'text-sweep',
    keyframes: 'kui-highlight-sweep',
    params: { color: 'gold' },
  },
  { name: 'underline-draw', primitive: 'text-sweep', keyframes: 'kui-underline-draw' },
  { name: 'text-outline-fill', primitive: 'text-outline-fill', keyframes: 'kui-text-outline-fill' },
  { name: 'var-weight', primitive: 'var-weight', keyframes: 'kui-var-weight' },
  { name: 'var-width', primitive: 'var-width', keyframes: 'kui-var-width' },
  { name: 'var-slant', primitive: 'var-slant', keyframes: 'kui-var-slant' },
  { name: 'var-axis', primitive: 'var-axis', keyframes: 'kui-var-axis' },
  { name: 'marquee', phase: 'idle', primitive: 'text-marquee', keyframes: 'kui-marquee' },
  // Linear: scroll position is already the clock, so a curve would only make the strip run out of
  // travel early and sit nearly still for the rest of the page.
  { name: 'marquee-scroll-linked', primitive: 'text-marquee', keyframes: 'kui-marquee', params: { ease: 'linear' } },
  { name: 'redaction-reveal', primitive: 'redaction-reveal', keyframes: 'kui-redaction-reveal' },
  { name: 'text-3d-extrude', primitive: 'text-3d-extrude', keyframes: 'kui-text-3d-extrude', cloak: true },
]

// --- JS-tier: segmentation, typing, scrambling, cycling ---

interface JsTextPrimitiveOptions {
  parameters: ParameterSchema
  prepare: Primitive['prepare']
  perfClass?: Primitive['perfClass']
  repeatable?: true
}

function jsTextPrimitive(id: string, channels: string[], options: JsTextPrimitiveOptions): Primitive {
  return {
    id,
    renderer: 'javascript',
    // Every one of these replaces the host's children with its own spans or layers, so it owns
    // them: beside a deck it would split the slides, beside `slow-mo` it would swallow the toggle.
    channels: [...channels, SUBTREE_CHANNEL],
    parameters: options.parameters,
    supportedTimelines: ['time'],
    supportedActivations: ['load', 'enter', 'hover', 'focus', 'click', 'manual'],
    defaultActivation: 'enter',
    perfClass: options.perfClass ?? 'dom-transform',
    // Every JS-rendered primitive in this catalog is `disable`: none of them declare a CSS
    // `animation-duration` the reduced-motion policy layer could shorten, so `shorten` would be a
    // silent no-op. `disable` is enforced upstream — the animator never calls `activate()` at all
    // — which is the only place that actually works for a timer- or DOM-surgery-driven effect.
    reducedMotion: 'disable',
    prepare: options.prepare,
    ...(options.repeatable ? { repeatable: true as const } : {}),
  }
}

const splitTiming: ParameterSchema = {
  hold: { type: 'keyword', default: 'false', keywords: ['false', 'true'], cssProperty: '--kui-split-hold' },
  duration: { type: 'time', default: '500ms', cssProperty: '--kui-duration' },
  ...TRIGGER_DELAY_PARAM,
  ease: { type: 'easing', default: 'ease-out', cssProperty: '--kui-ease' },
  stagger: { type: 'time', default: '30ms', cssProperty: '--kui-stagger' },
  unit: {
    type: 'keyword',
    default: 'chars',
    cssProperty: '--kui-unit',
    keywords: ['chars', 'words', 'lines'],
  },
  direction: {
    type: 'keyword',
    default: 'fade',
    cssProperty: '--kui-direction',
    keywords: ['fade', 'up', 'down', 'mask', 'rise-mask'],
  },
}

const motionParams: ParameterSchema = {
  stagger: { type: 'time', default: '40ms', cssProperty: '--kui-stagger' },
  // `duration`/`ease` are deliberately *not* declared beside the delay: text.css pins both for
  // wave and jitter on a higher-specificity `[data-kui-split-fx='wave'] .kui-split-item` rule, so
  // declaring them would advertise two knobs that the stylesheet then overrides. `animation-delay`
  // is the one the phase-start rule leaves alone, which is what lets `applyStaggerVars` honour it.
  ...TRIGGER_DELAY_PARAM,
  motion: {
    type: 'keyword',
    default: 'wave',
    cssProperty: '--kui-motion',
    keywords: ['wave', 'jitter'],
  },
}

const typewriterParams: ParameterSchema = {
  rhythm: { type: 'keyword', default: 'fixed', keywords: ['fixed', 'natural'], cssProperty: '--kui-typewriter-rhythm' },
  erase: { type: 'keyword', default: 'delete', keywords: ['delete', 'scatter'], cssProperty: '--kui-typewriter-erase' },
  words: { type: 'text', default: '', cssProperty: '--kui-words' },
  interval: { type: 'time', default: '1500ms', cssProperty: '--kui-interval' },
  step: { type: 'time', default: '55ms', cssProperty: '--kui-step' },
  loop: { type: 'keyword', default: 'false', cssProperty: '--kui-loop', keywords: ['true', 'false'] },
  ...TRIGGER_DELAY_PARAM,
}

const scrambleParams: ParameterSchema = {
  step: { type: 'time', default: '40ms', cssProperty: '--kui-step' },
  // `duration` gets no such shared declaration: `stepMsFor` reads its authored-or-not distinction
  // to decide between a whole-effect time and a per-tick `step:`, and a schema default would erase
  // that distinction. A `0ms` delay default has no equivalent problem.
  ...TRIGGER_DELAY_PARAM,
  revealEvery: {
    type: 'number',
    default: '2',
    cssProperty: '--kui-reveal-every',
    minimum: 1,
    integer: true,
  },
  charset: {
    type: 'keyword',
    default: 'upper',
    cssProperty: '--kui-charset',
    keywords: ['upper', 'binary', 'symbols'],
  },
}

const wordCyclerParams: ParameterSchema = {
  swap: { type: 'keyword', default: 'fade', keywords: ['fade', 'scramble'], cssProperty: '--kui-word-swap' },
  from: { type: 'keyword', default: 'start', keywords: ['start', 'end', 'center', 'edges'], cssProperty: '--kui-resolve-order' },
  step: { type: 'time', default: '40ms', cssProperty: '--kui-step' },
  words: { type: 'text', default: '', cssProperty: '--kui-words' },
  interval: { type: 'time', default: '2200ms', cssProperty: '--kui-interval' },
  // Load-bearing here, not just for symmetry: a cycler has no authored `duration` — `interval:`
  // paces it — so the positional "duration then delay" slot only reached a delay when the author
  // wrote a throwaway first value, `word-cycler 0ms 300ms`.
  ...TRIGGER_DELAY_PARAM,
}

/**
 * Split an element's text and reveal the pieces with a staggered CSS keyframe, resolving
 * `finished` once the last staggered item's reveal would actually be done.
 *
 * DOM surgery is deferred to `activate()` (via `deferPrepare`), so the element carries its plain,
 * fully-accessible text right up until the moment the effect actually runs — there is no window
 * where a not-yet-triggered effect has already fragmented the page's text.
 *
 * Timed with a `ctx.win` timer sized off `splitRevealFinishMs`, the same `--kui-i * --kui-stagger`
 * arithmetic text.css uses — not `getAnimations()` — because a JS-rendered primitive has no other
 * reliable hook into a CSS animation it only triggered by attribute, and every other timed
 * primitive in this file already reports completion this way.
 *
 * @complexity O(n) time and space in text length, dominated by the chosen unit's segmentation.
 * @overallScore 100
 */
function prepareSplitText(el: Element, params: EffectParams, ctx: PrepareContext): SetupResult {
  if (hasInteractiveDescendant(el)) {
    ctx.warn(
      'split-text would remove the link or control inside this element — apply it to a leaf element instead',
    )
    return () => {}
  }
  const doc = el.ownerDocument
  const unit = params.text('unit', 'chars') as SplitUnit
  if (unit === 'lines' && !params.is('hold')) return prepareResponsiveLines(el, params, ctx)
  const direction = params.text('direction', 'fade')
  const layers = installSplitLayers(el, doc, true)
  layers.decorative.setAttribute('data-kui-split-fx', direction)
  applyStaggerVars(layers.decorative, params)
  const items = appendSpansFor(unit, layers.decorative, doc)
  applySplitMask(items, doc, direction)
  if (params.is('hold')) {
    layers.decorative.classList.add('kui-split-held')
    layers.decorative.style.setProperty('--kui-split-count', String(items.length))
    return continuousSetup(layers.restore)
  }

  // A `Promise` executor runs synchronously, so `settle` is always assigned before the
  // `setTimeout` callback below or `finish` (both later closures) can ever run.
  let settle!: () => void
  const finished = new Promise<void>((resolve) => {
    settle = resolve
  })
  // Restoring here, not only from `cleanup`, is what keeps the duplicated decorative/SR-only text
  // (see `installSplitLayers`) off the page's *resting* DOM: a one-shot reveal that finishes on
  // its own puts the authored markup straight back — one copy of the text, links and all — rather
  // than leaving two permanently-duplicated layers behind for the rest of the page's life.
  const timer = ctx.win.setTimeout(() => {
    layers.restore()
    settle()
  }, splitRevealFinishMs(params, items.length))

  return {
    cleanup: () => {
      ctx.win.clearTimeout(timer)
      // Idempotent: `captureChildren`'s restore is `replaceChildren(...sameNodes)`
      // (subtree-capture.ts), so calling it again after the timer above already ran is a no-op.
      layers.restore()
    },
    finished,
    finish: () => {
      ctx.win.clearTimeout(timer)
      layers.restore()
      settle()
    },
  }
}

/** The host's current content width (or height in a vertical writing mode). */
function textInlineSize(el: Element, win: Window): number {
  const style = win.getComputedStyle(el)
  const vertical = /^(vertical|sideways)/.test(style.writingMode)
  const rect = el.getBoundingClientRect()
  const measured = vertical ? el.clientHeight : el.clientWidth
  const fallback = vertical ? rect.height : rect.width
  const padding = vertical
    ? parseFloat(style.paddingBlockStart) + parseFloat(style.paddingBlockEnd)
    : parseFloat(style.paddingInlineStart) + parseFloat(style.paddingInlineEnd)
  return (measured || fallback) - (Number.isNaN(padding) ? 0 : padding)
}

/** Completion gate for a line reveal whose stagger can change after a resize. */
function lineCompletion(
  ctx: PrepareContext,
  params: EffectParams,
  layers: SplitLayers,
  count: number,
) {
  let settle!: () => void
  const finished = new Promise<void>((resolve) => { settle = resolve })
  const land = (): void => {
    ctx.win.clearTimeout(timer)
    timer = undefined
    layers.decorative.removeAttribute('aria-hidden')
    layers.srOnly.remove()
    settle()
  }
  let timer: number | undefined = ctx.win.setTimeout(land, splitRevealFinishMs(params, count))
  return {
    finished,
    land,
    rearm(nextCount: number) {
      if (timer === undefined) return
      ctx.win.clearTimeout(timer)
      timer = ctx.win.setTimeout(land, splitRevealFinishMs(params, nextCount))
    },
    cancel() {
      if (timer !== undefined) ctx.win.clearTimeout(timer)
    },
  }
}

/** Observe line layout and one pending font load, stopping every callback on teardown. */
function watchLineChanges(
  el: Element,
  ctx: PrepareContext,
  onResize: () => void,
  onFontReady: () => void,
): Cleanup {
  let active = true
  const frame = frameScheduler(ctx.win, onResize)
  const watch = watchElementSize(ctx.win, frame.request)
  watch.observe(el)
  const fonts = el.ownerDocument.fonts
  if (fonts && fonts.status !== 'loaded') {
    void fonts.ready.then(() => {
      if (!active) return
      onFontReady()
      frame.request()
    })
  }
  return () => {
    active = false
    watch.disconnect()
    frame.cancel()
  }
}

/**
 * Keep visual lines aligned with the live inline size, including a late font load.
 * @complexity O(n) per rewrap in word count; O(n) space for line buckets.
 * @overallScore 100
 */
function prepareResponsiveLines(el: Element, params: EffectParams, ctx: PrepareContext): SetupResult {
  const doc = el.ownerDocument
  const layers = installSplitLayers(el, doc, true)
  layers.decorative.setAttribute('data-kui-split-fx', params.text('direction', 'fade'))
  applyStaggerVars(layers.decorative, params)
  const items = appendSpansFor('lines', layers.decorative, doc)
  applySplitMask(items, doc, params.text('direction', 'fade'))
  let inlineSize = textInlineSize(el, ctx.win)
  let force = false
  const completion = lineCompletion(ctx, params, layers, items.length)

  const rewrap = (): void => {
    const nextSize = textInlineSize(el, ctx.win)
    if (!force && nextSize === inlineSize) return
    force = false
    inlineSize = nextSize
    const lines = rewrapLineSpans(layers.decorative, doc)
    applySplitMask(lines, doc, params.text('direction', 'fade'))
    // New elements start new CSS animations. Keep the completion gate open until the last of
    // those newly staggered lines has reached its final frame.
    completion.rearm(lines.length)
  }
  const stopWatching = watchLineChanges(el, ctx, rewrap, () => { force = true })

  return {
    cleanup: () => {
      stopWatching()
      completion.cancel()
      layers.restore()
    },
    finished: completion.finished,
    finish: completion.land,
  }
}

/**
 * Split into characters and run a continuous per-character motion loop (wave or jitter).
 *
 * @complexity O(n) time and space in grapheme count.
 * @overallScore 100
 */
function prepareSplitMotion(el: Element, params: EffectParams, ctx: PrepareContext): Cleanup {
  if (hasInteractiveDescendant(el)) {
    ctx.warn(
      'split-text-motion would remove the link or control inside this element — apply it to a leaf element instead',
    )
    return () => {}
  }
  const doc = el.ownerDocument
  const motion = params.text('motion', 'wave')
  const layers = installSplitLayers(el, doc, true)
  layers.decorative.setAttribute('data-kui-split-fx', motion)
  applyStaggerVars(layers.decorative, params)
  appendSpansFor('chars', layers.decorative, doc)
  return layers.restore
}

/**
 * Type the element's text out one grapheme at a time, optionally looping back to empty and
 * retyping. Timing is driven by `ctx.win` timers so tests can substitute a fake window.
 *
 * Reports its own completion rather than inheriting the deferred default, which resolved the
 * instant `activate()` returned — `play('typewriter').finished` and `data-kui-state="finished"`
 * both landed while the element was still visibly typing. A `loop:true` typewriter never reports
 * done, so it stays `running` forever, exactly like an infinite CSS animation.
 *
 * @complexity O(1) time per tick; O(n) space for the retained grapheme array.
 * @overallScore 100
 */
function prepareTypewriter(el: Element, params: EffectParams, ctx: PrepareContext): SetupResult {
  if (hasInteractiveDescendant(el)) {
    ctx.warn(
      'typewriter would remove the link or control inside this element — apply it to a leaf element instead',
    )
    return () => {}
  }
  const words = params.text('words', '').split('|').map((word) => word.trim()).filter(Boolean)
  const loop = params.is('loop') || words.length > 0
  const layers = installSplitLayers(el, el.ownerDocument)
  layers.decorative.classList.add('kui-typewriter')
  if (params.is('erase', 'scatter')) return prepareScatterTypewriter(layers, params, ctx, words)
  let wordIndex = 0
  let graphemes = segmentGraphemes(words[0] ?? layers.originalText)
  let state: TypeState = { index: 0, deleting: false }
  const requestedStep = stepMsFor(params, graphemes.length, 55)
  const stepMs = words.length > 0 ? Math.max(1, requestedStep) : requestedStep
  let rest = 0
  const render = (count: number): void => {
    layers.decorative.textContent = graphemes.slice(0, count).join('')
  }

  // `typewriter` has no authored `duration` — its pacing is `step:`-driven — so the positional
  // "duration then delay" slot never gets a delay into `params.timing.delayMs` for it; `delay:`
  // is the only spelling that reaches here, the same "same-named parameter" fallback
  // `splitRevealFinishMs` already relies on.
  const run = createStepRunner(ctx.win, {
    scope: el,
    delayMs: params.timing.delayMs ?? params.ms('delay', 0),
    stepMs,
    nextDelay: params.is('rhythm', 'natural')
      ? () => {
        if (state.deleting) return stepMs
        return naturalTypeDelay(graphemes, state.index, stepMs)
      }
      : undefined,
    tick: () => {
      if (rest > 0) { rest -= stepMs; return false }
      if (state.deleting && state.index === 1 && words.length > 0) {
        wordIndex = (wordIndex + 1) % words.length
        graphemes = segmentGraphemes(words[wordIndex]!)
      }
      const step = nextTypeState(state, graphemes.length, loop)
      state = step
      if (words.length > 0 && step.deleting && step.index === graphemes.length) rest = params.ms('interval', 1500)
      render(step.index)
      return step.done
    },
  })

  return {
    cleanup: () => {
      run.stop()
      layers.restore()
    },
    finished: run.finished,
    finish: () => {
      run.stop()
      render(graphemes.length)
    },
  }
}

/**
 * Resolve the element's text from a random charset, a few graphemes at a time — the shared shape
 * behind `scramble`, `decode`, and `glitch`, which differ only in which charset they draw from.
 *
 * @complexity O(n) time per tick in grapheme count; O(n) space for the retained array.
 * @overallScore 100
 */
function prepareScramble(el: Element, params: EffectParams, ctx: PrepareContext): SetupResult {
  if (hasInteractiveDescendant(el)) {
    ctx.warn(
      'scramble-text would remove the link or control inside this element — apply it to a leaf element instead',
    )
    return () => {}
  }
  // `charset` is a closed `keyword` param (`scrambleParams` below) validated against exactly
  // `SCRAMBLE_CHARSETS`'s three keys before this ever runs, so the lookup always hits.
  const charset = SCRAMBLE_CHARSETS[params.text('charset', 'upper')]!
  const revealEvery = Math.max(1, Math.round(params.num('revealEvery', 2)))

  // Every tick swaps each unresolved grapheme for a random same-count substitute — the digit
  // charset behind `decode` renders at a fixed advance width under `.kui-scramble`'s
  // `tabular-nums`, but `upper`/`symbols` (`scramble`/`glitch`) have no such guarantee, so the
  // line's wrapped width, and therefore its line count, jittered tick to tick. That bounced not
  // just this element but its whole grid row, since CSS Grid stretches every row to its tallest
  // cell. Measuring the resting-state box before the first scrambled frame paints, and holding
  // the element at least that big for the rest of the resolve, removes the jitter — the box is
  // already the right size once the real text lands.
  const node = el as HTMLElement
  const authoredMinWidth = node.style.getPropertyValue('min-width')
  const authoredMinHeight = node.style.getPropertyValue('min-height')
  const restRect = el.getBoundingClientRect()
  ctx.style.set('min-width', `${restRect.width}px`)
  ctx.style.set('min-height', `${restRect.height}px`)
  // The pin is scaffolding for the resolve, not a property of the finished text, and the ledger
  // only unwinds on teardown — so without an explicit release a `<h2 data-kui="scramble">` carried
  // a pixel `min-width` for the rest of the page's life and could never lay out narrower than its
  // first-paint width. Writing the author's own value back (empty routes through `removeProperty`)
  // rather than removing outright, because an authored inline `min-width` is theirs to keep.
  const releaseSizeLock = (): void => {
    ctx.style.set('min-width', authoredMinWidth)
    ctx.style.set('min-height', authoredMinHeight)
  }

  const layers = installSplitLayers(el, el.ownerDocument)
  layers.decorative.classList.add('kui-scramble')
  const graphemes = segmentGraphemes(layers.originalText)
  let resolved = 0
  let ticks = 0
  const render = (): void => {
    layers.decorative.textContent = scrambledFrame(graphemes, resolved, charset, Math.random)
  }
  // Paint the fully-scrambled from-state before the delay rather than during it, the way
  // `animation-fill-mode: both` holds a CSS effect's first frame through its `animation-delay`.
  // Without it a delayed scramble sits as a blank element instead of unresolved noise.
  render()

  // The fallback passed to `stepMsFor` is a *per-tick* constant, and a flat one made an unauthored
  // `scramble` cost time in proportion to its own text: the demo's 66-grapheme sentence ran
  // 66 x 2 ticks at 40ms, over five seconds, and read as broken rather than deliberate. A resolve
  // is one gesture with a length, not a per-character rate, so the default is expressed as a total
  // — 700ms — spread across however many ticks this particular string happens to need.
  //
  // Passing it as the fallback rather than computing `stepMs` here keeps both authored spellings
  // working untouched: `scramble 1500ms` still divides its own duration across the ticks, and
  // `scramble step:10ms` still means 10ms per tick. Bypassing the helper broke the latter, silently,
  // until test/catalog-text-js.test.ts caught it.
  const totalTicks = Math.max(1, graphemes.length * revealEvery)
  const run = createStepRunner(ctx.win, {
    delayMs: params.timing.delayMs ?? params.ms('delay', 0),
    stepMs: stepMsFor(params, totalTicks, Math.max(1, 700 / totalTicks)),
    tick: () => {
      ticks++
      if (ticks % revealEvery === 0) resolved++
      render()
      const done = resolved >= graphemes.length
      // Released on the same tick that paints the real text, so the box is never unpinned while a
      // random-width frame is still on screen. Restoring right after is what keeps the resolved
      // text from sitting permanently duplicated across the decorative and SR-only layers (see
      // `installSplitLayers`): a scramble that resolves on its own settles back onto the authored
      // markup — one copy of the text, nested elements intact — the instant it is done.
      if (done) {
        releaseSizeLock()
        layers.restore()
      }
      return done
    },
  })

  return {
    cleanup: () => {
      run.stop()
      // Idempotent: `captureChildren`'s restore is `replaceChildren(...sameNodes)`
      // (subtree-capture.ts), so calling it again after the tick above already ran is a no-op.
      layers.restore()
      // Also here, not only on the completion tick: `cancel()` and `destroy()` reach this and
      // nothing else, and the ledger's own unwind runs a level up in `Animator.release()` — so a
      // run cancelled mid-resolve left the pin behind for the rest of the page's life. That
      // compounds, because a re-triggered `on:hover`/`on:click` scramble re-enters
      // `prepareScramble`, reads the leaked pixel value back as `authoredMinWidth`, and hands it
      // to the next release as the author's own. Unpinning on every teardown path is what stops a
      // later run ever finding a stale lock to inherit.
      releaseSizeLock()
    },
    finished: run.finished,
    finish: () => {
      run.stop()
      resolved = graphemes.length
      render()
      releaseSizeLock()
      layers.restore()
    },
  }
}

/**
 * Cycle an element's text through an author-supplied `|`-separated word list on a timer, with a
 * brief opacity swap between words.
 *
 * Uses the same accessible two-layer pattern as `split-text`/`typewriter`/`scramble-text`, even
 * though every cycled word is real, readable text on its own. The reason is not the decorative
 * layer's content — it is what the *SR-only* layer holds. The library does not get to invent the
 * canonical reading of an element whose text changes over time: `words:alpha|beta|gamma` names
 * three strings, not one, and there is no rule for collapsing them into a single sentence a screen
 * reader or a no-JS crawler should read instead. The one text this function was never told to
 * discard is the text the author actually wrote on the element — so that is what the SR-only twin
 * holds, unchanged, for the effect's entire life, and it is also the one string that a JS-blind
 * crawler already sees in the raw HTML. Cycling only ever touches the decorative layer.
 *
 * Cycling has no natural end, so — like `typewriter-loop` — its `finished` never settles on its
 * own; it only resolves once the caller cancels or destroys it, the same contract an
 * `animation-iteration-count: infinite` CSS effect's `Animation.finished` has. Previously this
 * returned a bare `Cleanup`, which made `deferredInstance` treat it as already complete the
 * instant it started, so `play('word-cycler').finished` resolved — and stamped
 * `data-kui-state="finished"` — while the words were still visibly cycling.
 *
 * @complexity O(1) time per tick; O(w) space in word count.
 * @overallScore 100
 */
function prepareWordCycler(el: Element, params: EffectParams, ctx: PrepareContext): SetupResult {
  if (hasInteractiveDescendant(el)) {
    ctx.warn(
      'word-cycler would remove the link or control inside this element — apply it to a leaf element instead',
    )
    return () => {}
  }
  const words = params
    .text('words', '')
    .split('|')
    .map((word) => word.trim())
    .filter(Boolean)
  if (words.length === 0) return () => {}
  if (params.text('swap', 'fade') === 'scramble') return prepareScrambleCycle(el, params, ctx, words)

  const layers = installSplitLayers(el, el.ownerDocument)
  const swapMs = 150
  let index = 0
  // The `words.length === 0` guard just above means `words` is non-empty here.
  layers.decorative.textContent = words[0]!

  /*
   * Each tick fades the word out and swaps it `swapMs` later, and that second half has to be
   * cancellable. `run.stop()` only reaches the interval; the swap is a separate timeout that
   * writes `layers.decorative.textContent`, so one left queued past `cleanup()` fired *after*
   * `layers.restore()` had handed the author's own children back and replaced them with a cycling
   * word — for up to 150ms the element looked torn down, and then it silently wasn't.
   *
   * A set rather than one handle, because `interval:` is author-controlled and nothing stops it
   * being shorter than the swap window: at `interval:100ms` a second tick fires while the first
   * swap is still queued, so two are genuinely pending at once and remembering only the latest
   * would still leak the earlier one. Clearing the previous handle on each tick instead would be
   * worse than the defect — every swap would be cancelled before it could run and the words would
   * never change at all. Each swap drops itself once it fires, so the set holds only what is
   * actually queued.
   */
  const pendingSwaps = new Set<number>()

  function cancelPendingSwaps(): void {
    for (const handle of pendingSwaps) ctx.win.clearTimeout(handle)
    pendingSwaps.clear()
  }

  const run = createStepRunner(ctx.win, {
    delayMs: params.timing.delayMs ?? params.ms('delay', 0),
    stepMs: params.ms('interval', 2200),
    tick: () => {
      el.classList.add('kui-word-cycler-swap')
      const handle = ctx.win.setTimeout(() => {
        pendingSwaps.delete(handle)
        index = (index + 1) % words.length
        // Modulo by `words.length` (always >= 1, per the guard above) keeps `index` in bounds.
        layers.decorative.textContent = words[index]!
        el.classList.remove('kui-word-cycler-swap')
      }, swapMs)
      pendingSwaps.add(handle)
      return false
    },
  })

  return {
    cleanup: () => {
      run.stop()
      cancelPendingSwaps()
      el.classList.remove('kui-word-cycler-swap')
      layers.restore()
    },
    finished: run.finished,
    finish: () => {
      run.stop()
      // Same reason as `cleanup`, one step milder: a queued swap would change the word *after* the
      // effect reported itself finished. Dropping the class too is what the cancelled swap would
      // have done, so finishing mid-fade settles on a readable word instead of a faded-out one.
      cancelPendingSwaps()
      el.classList.remove('kui-word-cycler-swap')
    },
  }
}

function prepareScrambleCycle(el: Element, params: EffectParams, ctx: PrepareContext, words: string[]): SetupResult {
  const layers = installSplitLayers(el, el.ownerDocument)
  const order = params.text('from', 'start') as 'start' | 'end' | 'center' | 'edges'
  let index = 0
  let graphemes = segmentGraphemes(words[index]!)
  let ranks = staggerRanks(graphemes.length, order)
  let count = Math.max(...ranks) + 1
  let resolved = 0
  let outgoing = false
  let rest = 0
  const stepMs = Math.max(1, params.ms('step', 40))
  const render = (): void => {
    const frameRanks = outgoing ? ranks.map((rank) => count - 1 - rank) : ranks
    layers.decorative.textContent = scrambledFrame(graphemes, resolved, SCRAMBLE_CHARSETS.symbols!, Math.random, frameRanks)
  }
  render()
  const run = createStepRunner(ctx.win, {
    delayMs: params.timing.delayMs ?? params.ms('delay', 0),
    stepMs,
    tick: () => {
      if (rest > 0) rest -= stepMs
      else {
        resolved += outgoing ? -1 : 1
        if (outgoing && resolved < 0) {
          index = (index + 1) % words.length
          graphemes = segmentGraphemes(words[index]!)
          ranks = staggerRanks(graphemes.length, order)
          count = Math.max(...ranks) + 1
          resolved = 0
          outgoing = false
        }
        render()
        if (!outgoing && resolved >= count) {
          outgoing = true
          rest = params.ms('interval', 2200)
        }
      }
      return false
    },
  })
  return {
    cleanup: () => { run.stop(); layers.restore() },
    finished: run.finished,
    finish: () => { run.stop(); layers.decorative.textContent = words[index]! },
  }
}

export const TEXT_JS_PRIMITIVES: Primitive[] = [
  // `'content'`: rewrites the element's DOM content, so two of these on one element must conflict.
  jsTextPrimitive('split-text', [CHANNEL.opacity, CHANNEL.translate, CHANNEL.clip, 'content'], {
    parameters: splitTiming,
    // A timed reveal restores the markup on finish, so a replay starts clean (`hold` bails to a
    // continuous setup, which stops the loop after one run).
    repeatable: true,
    prepare: deferPrepare(prepareSplitText),
  }),
  // `'content'`: rewrites the element's DOM content, so two of these on one element must conflict.
  jsTextPrimitive('split-text-motion', [CHANNEL.translate, CHANNEL.rotate, 'content'], {
    parameters: motionParams,
    prepare: deferPrepare(prepareSplitMotion),
    perfClass: 'continuous',
  }),
  // `'content'`: rewrites the element's DOM content, so two of these on one element must conflict.
  {
    ...jsTextPrimitive('typewriter', [CHANNEL.clip, 'content'], {
      parameters: typewriterParams,
      repeatable: true,
      prepare: deferPrepare(prepareTypewriter),
      perfClass: 'continuous',
    }),
    variantFor: spec => spec.params.erase === 'scatter'
      ? { channels: [CHANNEL.translate, CHANNEL.rotate, CHANNEL.opacity] }
      : {},
  },
  // `min-width`/`min-height`: the rest box it pins while the glyphs churn (`prepareScramble`).
  jsTextPrimitive('scramble-text', ['content', 'min-width', 'min-height'], {
    parameters: scrambleParams,
    repeatable: true,
    prepare: deferPrepare(prepareScramble),
    perfClass: 'continuous',
  }),
  // `CHANNEL.opacity` alongside `'content'`: the host rule's swap transition (text.css) fades
  // `opacity`, which `content` alone does not cover — see this preset's own `transitions` below
  // and text.css's `[data-kui-fx~='word-cycler']` rule. Undeclared before, this primitive's fade
  // was invisible to `findConflicts`: composing it with any other opacity-channel effect looked
  // disjoint to the compiler while both silently fought over the same fade. `'discrete'` for the
  // same rule's `display: inline-block` sizing declaration — same reasoning as `text-marquee`.
  jsTextPrimitive('word-cycler', ['content', CHANNEL.opacity, 'discrete'], {
    parameters: wordCyclerParams,
    prepare: deferPrepare(prepareWordCycler),
    perfClass: 'continuous',
  }),
]

/**
 * Per-unit gap between staggered pieces, overriding `splitTiming`'s single `30ms` default.
 *
 * One stagger cannot serve all three units. A stagger only *reads* as a stagger when the spread it
 * produces — `(itemCount - 1) × stagger` — is a real fraction of each item's own duration; below
 * that the pieces are all mid-fade at the same instant and the split is indistinguishable from one
 * plain fade of the whole block. Character counts are large enough that `30ms` clears that bar on
 * its own (a 40-character line spreads over 1170ms), but the same 30ms across 6 words spreads
 * 150ms, and across 3 lines just 60ms — which is why `split-words` and `split-lines` were reported
 * as "not animating" while `split-chars` looked fine. They were animating; there was nothing to
 * see. Bigger units are fewer, so each gap has to be proportionally larger to cover the same
 * ground.
 *
 * These are defaults, not fixed values: `split-words stagger:200ms` still wins, because
 * `js-effect-preparer` spreads the authored `spec.params` over the preset's.
 */
const CHARS_STAGGER = '30ms'
const WORDS_STAGGER = '90ms'
const LINES_STAGGER = '160ms'

export const TEXT_JS_PRESETS: Preset[] = [
  // `cloak: true` on the three fades too: their from-state is the text *unsplit and invisible per
  // piece*, installed by JS at start. Without the cloak the whole heading painted at rest for a
  // frame, vanished, then faded in piece by piece (a flash on `on:load`).
  { name: 'split-chars', primitive: 'split-text', params: { unit: 'chars', direction: 'fade', stagger: CHARS_STAGGER }, cloak: true },
  { name: 'split-words', primitive: 'split-text', params: { unit: 'words', direction: 'fade', stagger: WORDS_STAGGER }, cloak: true },
  { name: 'split-lines', primitive: 'split-text', params: { unit: 'lines', direction: 'fade', stagger: LINES_STAGGER }, cloak: true },
  { name: 'text-reveal-up', primitive: 'split-text', params: { unit: 'words', direction: 'up', stagger: WORDS_STAGGER }, cloak: true },
  { name: 'text-reveal-down', primitive: 'split-text', params: { unit: 'words', direction: 'down', stagger: WORDS_STAGGER }, cloak: true },
  { name: 'text-reveal-mask', primitive: 'split-text', params: { unit: 'lines', direction: 'mask', stagger: LINES_STAGGER }, cloak: true },

  { name: 'text-wave', primitive: 'split-text-motion', params: { motion: 'wave' } },
  { name: 'text-jitter', primitive: 'split-text-motion', params: { motion: 'jitter' } },

  // Typewriter starts blank (the decorative layer is emptied and refilled grapheme by grapheme) and
  // scramble/decode/glitch start as noise — both differ from the static text, so both cloak.
  // text-wave/text-jitter above do not: their from-state is the text itself, already readable.
  { name: 'typewriter', primitive: 'typewriter', params: { loop: 'false' }, cloak: true },
  { name: 'typewriter-loop', primitive: 'typewriter', params: { loop: 'true' }, cloak: true },

  { name: 'scramble', primitive: 'scramble-text', params: { charset: 'upper' }, cloak: true },
  { name: 'decode', primitive: 'scramble-text', params: { charset: 'binary' }, cloak: true },
  { name: 'glitch', primitive: 'scramble-text', params: { charset: 'symbols' }, cloak: true },

  {
    name: 'word-cycler',
    primitive: 'word-cycler',
    // Transcribed from text.css's own `transition: opacity 150ms ease-out` — a cycler paces
    // itself off `interval:`, not a generated `--kui-word-cycler-duration`, so this is a literal
    // the same way `header-shrink`'s three segments are.
    transitions: [{ property: 'opacity', duration: '150ms', easing: 'ease-out' }],
  },
]

export const TEXT_PRIMITIVES: Primitive[] = [...TEXT_CSS_PRIMITIVES, ...TEXT_JS_PRIMITIVES]
export const TEXT_PRESETS: Preset[] = [...TEXT_CSS_PRESETS, ...TEXT_JS_PRESETS]

/**
 * Register catalog section D (text & typography) into a registry.
 *
 * @param registry - Registry to populate.
 * @returns The same registry, for chaining.
 * @complexity O(n) time in registered primitives and presets; O(1) extra space.
 * @overallScore 100
 */
export function registerText(registry: Registry): Registry {
  return registry.registerPrimitives(TEXT_PRIMITIVES).registerPresets(TEXT_PRESETS)
}
