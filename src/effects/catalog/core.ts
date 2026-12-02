import { CHANNEL } from '../../core/types.js'
import type { EffectSpec, EffectVariant, Preset, Primitive } from '../../core/types.js'
import type { Registry } from '../../core/registry.js'
import { cssPrimitive as css } from '../shared.js'
import {
  DISTANCE_PARAMETERS as distance,
  FADE_PRESETS,
  LOGICAL_PRESETS,
  REVEAL_ONCE,
  REVEAL_DESCRIPTOR,
  SLIDE_PRESETS,
} from '../../shared/motion/entrances.js'
import { BLUR_DESCRIPTOR, BLUR_PRESETS, COMBO_DESCRIPTORS, REVEAL_BLUR_DESCRIPTOR } from '../../shared/motion/filters.js'
import { FLIP_DESCRIPTOR, FLIP_PRESETS, ROLL_DESCRIPTOR, ROTATE_DESCRIPTOR, ROTATE_PRESETS } from '../../shared/motion/rotation.js'
import { CHARACTER_PRESETS, SCALE_DESCRIPTOR, SCALE_MOVE_DESCRIPTOR, ZOOM_PRESETS } from '../../shared/motion/scale.js'
import { presetFromDescriptor, primitiveFromDescriptor } from './descriptor-bindings.js'
import { installTileStage } from './media-shared.js'
import { installTextStage } from './text-shared.js'

/**
 * The v1 catalog: entrance/exit, scroll reveal, and parallax. All CSS-rendered.
 *
 * The oldest and most heavily used section of the library — kept as one file, same shape as
 * every other catalog category (`ambient.ts`, `feedback.ts`, ...), rather than split across
 * `primitives.ts`/`presets.ts` one directory up.
 */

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
  primitiveFromDescriptor(REVEAL_DESCRIPTOR),

  primitiveFromDescriptor(SCALE_DESCRIPTOR),

  // Separate from `scale` because it claims translate as well and so composes differently; its
  // parameters (`distance` only, no `opacity`) are described in `shared/motion/scale.ts`.
  primitiveFromDescriptor(SCALE_MOVE_DESCRIPTOR),

  {
    ...primitiveFromDescriptor(ROTATE_DESCRIPTOR),
    variantFor: (spec) => spec.params.origin === 'right-angle' ? {
      channels: ['transform-box', 'transform-origin'],
      params: { ...spec.params, 'transform-box': 'fill-box', 'transform-origin': '0% 0%' },
      schema: {
        'transform-box': { type: 'keyword', default: 'fill-box', keywords: ['fill-box'], cssProperty: 'transform-box' },
        'transform-origin': { type: 'keyword', default: '0% 0%', keywords: ['0% 0%'], cssProperty: 'transform-origin' },
      },
    } : {},
  },

  primitiveFromDescriptor(ROLL_DESCRIPTOR),

  // `skew`, not `rotate`: the flip tracks write `transform: perspective(...) rotateX/Y(...)`, not
  // the individual `rotate:` property — see `shared/motion/rotation.ts` and `entrance.css`.
  primitiveFromDescriptor(FLIP_DESCRIPTOR),

  primitiveFromDescriptor(BLUR_DESCRIPTOR),

  // Purpose-built combination: one keyframe, so opacity is written once instead of twice.
  primitiveFromDescriptor(REVEAL_BLUR_DESCRIPTOR),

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

/*
 * The `pIn`/`pOut` helpers that used to stand here moved to `presetsOf` in
 * `shared/motion/entrances.ts`: an entrance carries `cloak: true` and `phase: 'entrance'`, an exit
 * carries `phase: 'exit'` only. `cloak` is how an effect *starts* (hidden, so paint it hidden);
 * `phase` is how it *ends* (an entrance's keyframes name no closing step, so `fill-mode: both`
 * hands the property back). The two coincide for every entrance/exit row, and
 * `test/composition-phase.test.ts` re-derives that from the shipped stylesheets on every run.
 * The ten scroll and parallax names below stay unphased.
 */

// --- A. Entrance & exit matrix — 48 names -------------------------------------------------

// Fades, slides and logical slides are shared descriptors (`shared/motion/entrances.ts`). The
// directional names there describe where the element enters FROM (its origin), not the direction
// it travels — `fade-left` starts off to the left and moves right. Do not "fix" this.
const FADE: Preset[] = FADE_PRESETS.map(presetFromDescriptor)
const SLIDE: Preset[] = SLIDE_PRESETS.map(presetFromDescriptor)
const LOGICAL: Preset[] = LOGICAL_PRESETS.map(presetFromDescriptor)

const ZOOM: Preset[] = ZOOM_PRESETS.map(presetFromDescriptor)
const FLIP: Preset[] = FLIP_PRESETS.map(presetFromDescriptor)
const ROTATE: Preset[] = ROTATE_PRESETS.map(presetFromDescriptor)

const BLUR: Preset[] = BLUR_PRESETS.map(presetFromDescriptor)

// Character variants (`shared/motion/scale.ts`): identical keyframes, different easing.
const CHARACTER: Preset[] = CHARACTER_PRESETS.map(presetFromDescriptor)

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
  presetFromDescriptor(REVEAL_ONCE),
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

/** Combinations with a purpose-built single keyframe (`shared/motion/filters.ts`). */
export const COMBOS: Array<[string[], string]> = COMBO_DESCRIPTORS.map(({ names, preset }) => [[...names], preset])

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
