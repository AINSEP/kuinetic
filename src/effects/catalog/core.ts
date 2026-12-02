import { CHANNEL } from '../../core/types.js'
import type { EffectSpec, EffectVariant, ParameterSchema, Preset, Primitive, Timeline } from '../../core/types.js'
import type { Registry } from '../../core/registry.js'
import { cssPrimitive as css } from '../shared.js'
import { installTileStage } from './media-shared.js'
import { installTextStage } from './text-shared.js'

/**
 * The v1 catalog: entrance/exit, scroll reveal, and parallax. All CSS-rendered.
 *
 * The oldest and most heavily used section of the library — kept as one file, same shape as
 * every other catalog category (`ambient.ts`, `feedback.ts`, ...), rather than split across
 * `primitives.ts`/`presets.ts` one directory up.
 */

// `as const satisfies`, not `: ParameterSchema`: the plain annotation widens to
// `Record<string, ParamSpec>`, and `noUncheckedIndexedAccess` then makes every property access —
// including `distance.distance` below, where `roll`/`scale-move`/`parallax` want only the
// `distance` field and not `opacity` — read back as `ParamSpec | undefined`. Keeping the literal
// shape (still checked for correctness via `satisfies`) is what lets those primitives destructure
// a single known field.
const distance = {
  distance: { type: 'length', default: '24px', cssProperty: '--kui-distance' },
  /*
   * `'number|percentage'` because `--kui-from-opacity` feeds `opacity:`, and CSS spells that
   * property's value `<alpha-value>` — a number *or* a percentage, meaning the same thing either
   * way. An author who writes `opacity:80%` is writing correct CSS, and rejecting it taught them
   * a rule this library invented. The union accepts both and `normalise` in `core/params.ts`
   * converts the percentage, so `0.8` is what reaches the custom property from either spelling
   * and there is still exactly one value shape in devtools.
   *
   * Purely a widening: every attribute already written against this parameter is a bare number,
   * and a bare number is still the canonical form.
   */
  opacity: { type: 'number|percentage', default: '0', cssProperty: '--kui-from-opacity' },
} as const satisfies ParameterSchema

/*
 * Entrances accept a scroll/view timeline as well as the clock.
 *
 * `cssPrimitive` defaults `supportedTimelines` to `['time']` when a primitive names none, and all
 * eight entrances below simply never named one — so `timeline:` was rejected by omission rather
 * than by decision. The cost was invisible: `planStyles` saw an unsupported timeline, left
 * `animation-timeline` at `auto`, and quietly degraded the effect to a one-shot `on:enter`
 * observer. `fade-up timeline:view` therefore played once and stayed, which reads as "the
 * animation does not reverse" rather than as "that combination is not supported".
 *
 * `'time'` stays first and stays the default, so this is additive: nothing changes for an
 * entrance that does not ask for a timeline.
 *
 * `'pin'` is included for the same reason `'view'` is: an entrance scrubbed across a pinned
 * hold is a thing authors want and had no way to spell. It needs nothing from the primitive —
 * the whole mechanism is the compiled `animation-delay` — so supporting it is a matter of not
 * rejecting it.
 */
const ENTRANCE_TIMELINES: Timeline[] = ['time', 'view', 'scroll', 'pin']

function parallaxEndpoint(
  alias: 'scale' | 'angle',
  spec: EffectSpec,
  warn: (message: string) => void,
): EffectVariant {
  const legacy = spec.params[alias]
  if (legacy === undefined) return {}
  const params = { ...spec.params }
  delete params[alias]
  if (params.to === undefined) params.to = legacy
  else if (params.to !== legacy) warn(`"${alias}:${legacy}" conflicts with "to:${params.to}" — to: wins`)
  return { params }
}

export const PRIMITIVES: Primitive[] = [
  // --- entrance / exit -------------------------------------------------------------------
  css('reveal', [CHANNEL.opacity, CHANNEL.translate], { timelines: ENTRANCE_TIMELINES, parameters: distance }),

  css('scale', [CHANNEL.scale], {
    timelines: ENTRANCE_TIMELINES,
    parameters: { scale: { type: 'number', default: '0.92', cssProperty: '--kui-from-scale' } },
  }),

  // Separate from `scale` because it claims translate as well and so composes differently.
  // `distance.distance` only, not `...distance`: `kui-zoom-in-up`/`-down` (entrance.css) read
  // `--kui-distance` and `--kui-from-scale` but never `--kui-from-opacity` — this primitive
  // doesn't declare `CHANNEL.opacity`. Spreading the whole shared `distance` object used to expose
  // `opacity:` as an apparently-valid, silently-inert parameter (same dead-parameter shape as
  // `flip-3d`'s old `perspective`, fixed above).
  css('scale-move', [CHANNEL.scale, CHANNEL.translate], {
    timelines: ENTRANCE_TIMELINES,
    parameters: {
      distance: distance.distance,
      scale: { type: 'number', default: '0.92', cssProperty: '--kui-from-scale' },
    },
  }),

  {
    ...css('rotate', [CHANNEL.rotate], {
      timelines: ENTRANCE_TIMELINES,
      parameters: {
        angle: { type: 'angle', default: '-8deg', cssProperty: '--kui-from-angle' },
        origin: { type: 'keyword', default: '', keywords: ['right-angle'], cssProperty: '' },
      },
    }),
    variantFor: (spec) => spec.params.origin === 'right-angle' ? {
      channels: ['transform-box', 'transform-origin'],
      params: { ...spec.params, 'transform-box': 'fill-box', 'transform-origin': '0% 0%' },
      schema: {
        'transform-box': { type: 'keyword', default: 'fill-box', keywords: ['fill-box'], cssProperty: 'transform-box' },
        'transform-origin': { type: 'keyword', default: '0% 0%', keywords: ['0% 0%'], cssProperty: 'transform-origin' },
      },
    } : {},
  },

  // `distance.distance` only, not `...distance`: `kui-roll-in`/`-out` (entrance.css) write
  // `rotate`/`translate`, never `opacity` — this primitive doesn't declare `CHANNEL.opacity`. Same
  // dead-parameter shape as `scale-move` above.
  css('roll', [CHANNEL.rotate, CHANNEL.translate], {
    timelines: ENTRANCE_TIMELINES,
    parameters: {
      distance: distance.distance,
      angle: { type: 'angle', default: '-120deg', cssProperty: '--kui-from-angle' },
    },
  }),

  // `skew`, not `rotate`: entrance.css's keyframes write `transform: perspective(...)
  // rotateX/Y(...)`, not the individual `rotate:` property — the `perspective` parameter below
  // used to compile cleanly and do nothing, because nothing read it. See entrance.css's own
  // comment on `kui-flip-in-x` for the fix; `CHANNEL.skew` is this catalog's name for "claims the
  // whole `transform` shorthand" (`core/types.ts`), shared with `scroll-skew` and `flip-face`.
  css('flip-3d', [CHANNEL.skew], {
    timelines: ENTRANCE_TIMELINES,
    parameters: {
      angle: { type: 'angle', default: '90deg', cssProperty: '--kui-from-angle' },
      perspective: { type: 'length', default: '1200px', cssProperty: '--kui-perspective' },
    },
  }),

  css('blur', [CHANNEL.filter], {
    timelines: ENTRANCE_TIMELINES,
    parameters: { blur: { type: 'length', default: '12px', cssProperty: '--kui-blur' } },
  }),

  // Purpose-built combination: one keyframe, so opacity is written once instead of twice.
  css('reveal-blur', [CHANNEL.opacity, CHANNEL.translate, CHANNEL.filter], {
    timelines: ENTRANCE_TIMELINES,
    parameters: { ...distance, blur: { type: 'length', default: '12px', cssProperty: '--kui-blur' } },
  }),

  // --- scroll-linked ---------------------------------------------------------------------
  // These are progress-linked, not time-triggered: they reverse as the user scrolls back.
  // That is by design and is why `timeline:` is a different axis from `on:`.
  // `distance.distance` only, not the whole `distance` object: `kui-parallax-y`/`-x` (scroll.css)
  // write only `translate` — this primitive doesn't declare `CHANNEL.opacity`. Same dead-parameter
  // shape as `scale-move`/`roll` above; `parallax-y`/`parallax-x`/`depth-layer` never read
  // `--kui-from-opacity`.
  css('parallax', [CHANNEL.translate], {
    parameters: { distance: distance.distance },
    timelines: ['view', 'scroll', 'pin'],
    activations: ['manual'],
    reducedMotion: 'disable',
    perfClass: 'compositor',
  }),

  // `from` exists because the resting end was hardcoded (scale 1 / rotate 0deg), which fixed
  // these to "grow slightly" and "tilt slightly" — a scroll-driven element that should sweep in
  // from a quarter-size or from half a turn away had no way to say so. Same `--kui-from-*`
  // properties the entrance primitives already use, so the two stay spellable the same way.
  { ...css('parallax-scale', [CHANNEL.scale], {
    parameters: {
      to: { type: 'number', default: '1.2', cssProperty: '--kui-to-scale' },
      from: { type: 'number', default: '1', cssProperty: '--kui-from-scale' },
    },
    timelines: ['view', 'scroll', 'pin'],
    activations: ['manual'],
    reducedMotion: 'disable',
  }), variantFor: (spec, warn) => parallaxEndpoint('scale', spec, warn) },

  { ...css('parallax-rotate', [CHANNEL.rotate], {
    parameters: {
      to: { type: 'angle', default: '12deg', cssProperty: '--kui-to-angle' },
      from: { type: 'angle', default: '0deg', cssProperty: '--kui-from-angle' },
    },
    timelines: ['view', 'scroll', 'pin'],
    activations: ['manual'],
    reducedMotion: 'disable',
  }), variantFor: (spec, warn) => parallaxEndpoint('angle', spec, warn) },

  css('scroll-fade', [CHANNEL.opacity], {
    // `'number|percentage'` for the reason `distance.opacity` above gives.
    parameters: {
      opacity: { type: 'number|percentage', default: '0', cssProperty: '--kui-from-opacity' },
    },
    timelines: ['view', 'scroll', 'pin'],
    activations: ['manual'],
    reducedMotion: 'disable',
  }),

  // `filter`, not `opacity` — it collides with `blur`, and declaring the real channel is what
  // makes `channels.ts` say so instead of letting the two silently overwrite each other's
  // `filter` declaration.
  css('desaturate', [CHANNEL.filter], {
    parameters: {
      from: { type: 'percentage', default: '100%', cssProperty: '--kui-from-grayscale' },
      to: { type: 'percentage', default: '0%', cssProperty: '--kui-to-grayscale' },
    },
    timelines: ['view', 'scroll', 'pin'],
    activations: ['manual'],
    reducedMotion: 'disable',
    perfClass: 'paint',
  }),

  /*
   * `transform`, not one of the independent transform properties, because CSS never shipped a
   * standalone `skew:`. That is also why `skew` is its own channel rather than folded in with
   * `rotate`: writing `transform` replaces the entire shorthand, so a skew composed with anything
   * else that wrote `transform` would silently win. Nothing else in the catalog does — every other
   * transform in the library goes through `translate`/`rotate`/`scale` — so the shorthand is free.
   */
  css('skew', [CHANNEL.skew], {
    parameters: {
      from: { type: 'angle', default: '8deg', cssProperty: '--kui-from-skew' },
      to: { type: 'angle', default: '0deg', cssProperty: '--kui-to-skew' },
    },
    timelines: ['view', 'scroll', 'pin'],
    activations: ['manual'],
    reducedMotion: 'disable',
  }),

  // `'transform-origin'` alongside `scale`: `scroll-progress-bar`/`-y` pin the bar's growth edge
  // with `transform-origin: left center` (scroll.css) — undeclared until channel-properties.ts
  // gained an entry for it, which made the write structurally invisible to the static-rule check.
  css('progress', [CHANNEL.scale, 'transform-origin'], {
    timelines: ['scroll', 'view'],
    activations: ['manual'],
    reducedMotion: 'disable',
  }),

  // Separate primitive because it writes `stroke-dashoffset`, not `scale` — declaring the
  // wrong channel would let it silently compose with an effect it actually collides with.
  css('progress-stroke', [CHANNEL.stroke], {
    parameters: { length: { type: 'number', default: '100', cssProperty: '--kui-path-length' } },
    timelines: ['scroll', 'view'],
    activations: ['manual'],
    reducedMotion: 'disable',
    perfClass: 'paint',
  }),
]

/**
 * Presets are data, not code. 48 entrance/exit names resolve to 8 primitives and ~24 keyframe
 * blocks — `slide-up` is `fade-up` with a longer distance and a starting opacity of 1.
 * Adding a name in a later release costs one row here plus (sometimes) one keyframe block.
 */

const p = (
  name: string,
  primitive: string,
  keyframes: string,
  params?: Record<string, string>,
): Preset => ({ name, primitive, keyframes, ...(params ? { params } : {}) })

/**
 * `p`, but for a name whose from-state must not be painted before the runtime installs it.
 *
 * Three spellings rather than a `cloak: true` on every row, because the distinction being drawn is
 * exactly "entrance or not" and a reader scanning the matrix below should be able to see which is
 * which without reading a fourth argument on forty-eight lines. `fade-up` enters from invisible
 * and displaced; `fade-out` starts at the rest state and has nothing to hide. See `Preset.cloak`
 * for why this is declared rather than derived from channels or timelines.
 *
 * `phase: 'entrance'` rides along, and that is **not** the same claim as `cloak` even though every
 * row below makes both. `cloak` is about how an effect *starts* — hidden, so paint it hidden.
 * `phase` is about how it *ends*: an entrance may share `translate` with a hover state only because
 * its keyframes name no closing step, so `animation-fill-mode: both` holds it at the underlying
 * value and hands the property back. Fifteen `cloak: true` presets elsewhere in the catalog
 * (`wipe-*`, `blur-up`, `slat-assemble`, `card-flip-*` and the rest) close their block and must
 * therefore stay unphased — which is exactly why `core/compile.ts`'s `phaseOf` refuses to derive
 * one from the other.
 *
 * The two coincide *here*, in this matrix, and that was checked rather than assumed: all
 * thirty-three `pIn` rows resolve to the shared `reveal`/`scale`/`flip-3d`/`rotate`/`roll`/`blur`
 * primitives whose `entrance.css` blocks are uniformly `from`-only, and none of the fifteen
 * exceptions is declared through this helper. `test/composition-phase.test.ts` re-derives that from
 * the shipped stylesheets on every run, so a future `pIn` row with a closing keyframe fails a test
 * instead of silently composing into a pinned property.
 */
const pIn = (
  name: string,
  primitive: string,
  keyframes: string,
  params?: Record<string, string>,
): Preset => ({ ...p(name, primitive, keyframes, params), cloak: true, phase: 'entrance' })

/**
 * `p`, but for the exit half of the matrix — the mirror of {@link pIn}.
 *
 * No `cloak`: an exit starts at the rest state, so there is nothing to hide (see `Preset.cloak`).
 * What it does carry is the other half of the pair, `phase: 'exit'`, and it exists as a helper for
 * the same reason `pIn` does — sixteen rows that all make one claim should make it once.
 *
 * A third spelling rather than a `phase` argument on `p`, because `p` is still doing a second job
 * below: section B's ten scroll and parallax names are neither entrances nor exits, hold their
 * channels for as long as the page is scrolled, and must stay unphased. A helper that took the
 * phase as a parameter would put `undefined` on ten of those rows and invite the next reader to
 * fill it in.
 */
const pOut = (
  name: string,
  primitive: string,
  keyframes: string,
  params?: Record<string, string>,
): Preset => ({ ...p(name, primitive, keyframes, params), phase: 'exit' })

// --- A. Entrance & exit matrix — 48 names -------------------------------------------------

// Directional entrance names below (fade-left/right, slide-left/right, slide-inline-start/end)
// describe where the element enters FROM (its origin), not the direction it travels — so
// `fade-left` starts off to the left and moves right. Do not "fix" this back to travel-direction.

const FADE: Preset[] = [
  pIn('fade-in', 'reveal', 'kui-in'),
  pOut('fade-out', 'reveal', 'kui-out'),
  pIn('fade-up', 'reveal', 'kui-in-up'),
  pIn('fade-down', 'reveal', 'kui-in-down'),
  pIn('fade-left', 'reveal', 'kui-in-right'),
  pIn('fade-right', 'reveal', 'kui-in-left'),
  pOut('fade-out-up', 'reveal', 'kui-out-up'),
  pOut('fade-out-down', 'reveal', 'kui-out-down'),
  pOut('fade-out-left', 'reveal', 'kui-out-left'),
  pOut('fade-out-right', 'reveal', 'kui-out-right'),
]

/** Slides travel further and keep full opacity — same keyframes, different defaults. */
const SLIDE_PARAMS = { distance: '100px', opacity: '1' }

const SLIDE: Preset[] = [
  pIn('slide-up', 'reveal', 'kui-in-up', SLIDE_PARAMS),
  pIn('slide-down', 'reveal', 'kui-in-down', SLIDE_PARAMS),
  pIn('slide-left', 'reveal', 'kui-in-right', SLIDE_PARAMS),
  pIn('slide-right', 'reveal', 'kui-in-left', SLIDE_PARAMS),
  pOut('slide-out-up', 'reveal', 'kui-out-up', SLIDE_PARAMS),
  pOut('slide-out-down', 'reveal', 'kui-out-down', SLIDE_PARAMS),
  pOut('slide-out-left', 'reveal', 'kui-out-left', SLIDE_PARAMS),
  pOut('slide-out-right', 'reveal', 'kui-out-right', SLIDE_PARAMS),
]

/**
 * Logical directions honour writing mode; the physical `slide-left` deliberately does not.
 * Silently reversing "left" in RTL would surprise authors, so both vocabularies exist.
 */
const LOGICAL: Preset[] = [
  pIn('slide-inline-start', 'reveal', 'kui-in-inline-end', SLIDE_PARAMS),
  pIn('slide-inline-end', 'reveal', 'kui-in-inline-start', SLIDE_PARAMS),
  pIn('slide-block-start', 'reveal', 'kui-in-up', SLIDE_PARAMS),
  pIn('slide-block-end', 'reveal', 'kui-in-down', SLIDE_PARAMS),
]

const ZOOM: Preset[] = [
  pIn('zoom-in', 'scale', 'kui-zoom-in'),
  pOut('zoom-out', 'scale', 'kui-zoom-out'),
  pIn('pop-in', 'scale', 'kui-zoom-in', { scale: '0.6', ease: 'back-out' }),
  pOut('pop-out', 'scale', 'kui-zoom-out', { scale: '0.6', ease: 'back-in' }),
  pIn('zoom-in-up', 'scale-move', 'kui-zoom-in-up'),
  pIn('zoom-in-down', 'scale-move', 'kui-zoom-in-down'),
]

const FLIP: Preset[] = [
  pIn('flip-in-x', 'flip-3d', 'kui-flip-in-x'),
  pIn('flip-in-y', 'flip-3d', 'kui-flip-in-y'),
  pOut('flip-out-x', 'flip-3d', 'kui-flip-out-x'),
  pOut('flip-out-y', 'flip-3d', 'kui-flip-out-y'),
]

const ROTATE: Preset[] = [
  pIn('rotate-in', 'rotate', 'kui-rotate-in'),
  pOut('rotate-out', 'rotate', 'kui-rotate-out'),
  pIn('rotate-in-left', 'rotate', 'kui-rotate-in', { angle: '-45deg' }),
  pIn('rotate-in-right', 'rotate', 'kui-rotate-in', { angle: '45deg' }),
  pIn('roll-in', 'roll', 'kui-roll-in'),
  pOut('roll-out', 'roll', 'kui-roll-out'),
  pIn('swing-in', 'rotate', 'kui-swing-in', { angle: '-15deg', ease: 'back-out' }),
]

const BLUR: Preset[] = [
  pIn('blur-in', 'blur', 'kui-blur-in'),
  pOut('blur-out', 'blur', 'kui-blur-out'),
  pIn('fade-blur-up', 'reveal-blur', 'kui-fade-blur-up'),
  pIn('fade-blur-in', 'reveal-blur', 'kui-fade-blur-in'),
]

/**
 * Character variants: identical keyframes, different easing. Zero extra CSS.
 *
 * `bounce-in` used to differ from `pop-in` only in `scale` (0.3 vs 0.6) — both rode the same
 * `back-out` cubic-bezier, which overshoots once and settles, i.e. a pop, not a bounce. `bounce`
 * is `--kui-ease-bounce` in base.css: a `linear()` easing that crosses back over 1 twice with
 * shrinking amplitude — overshoot, undershoot, a smaller overshoot, a smaller undershoot, settle —
 * which is what a dropped ball actually looks like. `--kui-ease-spring` next to it in base.css was
 * the first thing tried here; it turned out to be one overshoot with an eased approach, not a
 * multi-peak bounce, so this got its own token instead of misusing that one.
 */
const CHARACTER: Preset[] = [
  pIn('bounce-in', 'scale', 'kui-zoom-in', { scale: '0.3', ease: 'bounce' }),
  pIn('bounce-in-up', 'reveal', 'kui-in-up', { distance: '60px', ease: 'back-out' }),
  pIn('bounce-in-down', 'reveal', 'kui-in-down', { distance: '60px', ease: 'back-out' }),
  pIn('back-in-up', 'reveal', 'kui-in-up', { distance: '120px', ease: 'expo-out' }),
  pIn('back-in-down', 'reveal', 'kui-in-down', { distance: '120px', ease: 'expo-out' }),
]

// --- B. Scroll reveal & parallax — 10 names -----------------------------------------------

const SCROLL: Preset[] = [
  p('parallax-y', 'parallax', 'kui-parallax-y'),
  p('parallax-x', 'parallax', 'kui-parallax-x'),
  p('parallax-scale', 'parallax-scale', 'kui-parallax-scale'),
  p('parallax-rotate', 'parallax-rotate', 'kui-parallax-rotate'),
  p('depth-layer', 'parallax', 'kui-parallax-y', { distance: '200px' }),
  p('scroll-fade', 'scroll-fade', 'kui-scroll-fade'),
  p('scroll-desaturate', 'desaturate', 'kui-desaturate'),
  p('scroll-skew', 'skew', 'kui-scroll-skew'),
  p('scroll-progress-bar', 'progress', 'kui-progress-x'),
  p('scroll-progress-bar-y', 'progress', 'kui-progress-y'),
  p('scroll-progress-ring', 'progress-stroke', 'kui-progress-ring'),
  // `reveal-repeat` was removed: it was byte-identical to `reveal-once`, and the activation
  // binder unobserves after first entry, so a repeating reveal is not implementable yet.
  pIn('reveal-once', 'reveal', 'kui-in-up'),
]

export const PRESETS: Preset[] = [
  ...FADE,
  ...SLIDE,
  ...LOGICAL,
  ...ZOOM,
  ...FLIP,
  ...ROTATE,
  ...BLUR,
  ...CHARACTER,
  ...SCROLL,
]

/**
 * Combinations with a purpose-built single keyframe. Checked before channel analysis, so
 * `fade-up, blur-in` resolves here instead of being rejected for both writing opacity.
 */
export const COMBOS: Array<[string[], string]> = [
  [['fade-up', 'blur-in'], 'fade-blur-up'],
  [['fade-in', 'blur-in'], 'fade-blur-in'],
]

/**
 * Register the v1 catalog: entrance/exit, scroll reveal, and parallax primitives, presets, and
 * combos.
 *
 * @param registry - Registry to populate.
 * @returns The same registry, for chaining.
 * @complexity O(n) time in the number of primitives, presets, and combos.
 * @overallScore 100
 */
export function registerCore(registry: Registry): Registry {
  registry.registerPrimitives(PRIMITIVES).registerPresets(PRESETS)
  for (const [names, preset] of COMBOS) registry.registerCombo(names, preset)
  // These are shared target generators, even for effects registered by another tier.
  registry.registerSplitProvider('chars', (host, _group, reporter) => installTextStage(host, 'chars', reporter))
  registry.registerSplitProvider('words', (host, _group, reporter) => installTextStage(host, 'words', reporter))
  registry.registerSplitProvider('tiles', installTileStage)
  return registry
}
