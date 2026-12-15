import type { EffectSpec, EffectVariant, Preset, Primitive } from '../../core/types.js'
import type { Registry } from '../../core/registry.js'
import {
  DIRECTION_REVEAL_PRESET,
  FADE_PRESETS,
  LOGICAL_PRESETS,
  REVEAL_ONCE,
  REVEAL_DESCRIPTOR,
  SLIDE_PRESETS,
} from '../../shared/motion/entrances.js'
import { BLUR_DESCRIPTOR, BLUR_PRESETS, COMBO_DESCRIPTORS, REVEAL_BLUR_DESCRIPTOR } from '../../shared/motion/filters.js'
import { FLIP_DESCRIPTOR, FLIP_PRESETS, ROLL_DESCRIPTOR, ROTATE_DESCRIPTOR, ROTATE_PRESETS } from '../../shared/motion/rotation.js'
import { CHARACTER_PRESETS, FADE_ZOOM_DESCRIPTOR, FADE_ZOOM_RISE, SCALE_DESCRIPTOR, SCALE_MOVE_DESCRIPTOR, ZOOM_PRESETS } from '../../shared/motion/scale.js'
import {
  DESATURATE_DESCRIPTOR,
  PARALLAX_DESCRIPTOR,
  PARALLAX_ROTATE_DESCRIPTOR,
  PARALLAX_SCALE_DESCRIPTOR,
  PROGRESS_DESCRIPTOR,
  PROGRESS_STROKE_DESCRIPTOR,
  SCROLL_FADE_DESCRIPTOR,
  SCROLL_PRESET_DESCRIPTORS,
  SKEW_DESCRIPTOR,
  parallaxEndpoint,
} from '../../shared/scroll/tracks.js'
import { presetFromDescriptor, primitiveFromDescriptor } from './descriptor-bindings.js'
import { DIRECTION_REVEAL_PRIMITIVE } from './direction-reveal.js'
import { installTileStage } from './media-shared.js'
import { installTextStage } from './text-shared.js'

/**
 * The v1 catalog: entrance/exit, scroll reveal, and parallax. All CSS-rendered.
 *
 * The oldest and most heavily used section of the library — kept as one file, same shape as
 * every other catalog category (`ambient.ts`, `feedback.ts`, ...), rather than split across
 * `primitives.ts`/`presets.ts` one directory up.
 */

/** The web's `variantFor` over the shared fold of a legacy `scale:`/`angle:` into `to:`. */
function parallaxVariant(alias: 'scale' | 'angle'): (spec: EffectSpec, warn: (message: string) => void) => EffectVariant {
  return (spec, warn) => {
    const folded = parallaxEndpoint(alias, spec.params)
    if (!folded) return {}
    if (folded.conflict) warn(folded.conflict)
    return { params: folded.params }
  }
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
  primitiveFromDescriptor(FADE_ZOOM_DESCRIPTOR),
  DIRECTION_REVEAL_PRIMITIVE,

  // --- scroll-linked ---------------------------------------------------------------------
  // These are progress-linked, not time-triggered: they reverse as the user scrolls back.
  // That is by design and is why `timeline:` is a different axis from `on:`.
  // `parallax` takes `distance` only, not `opacity`: its tracks write only `translate`.
  primitiveFromDescriptor(PARALLAX_DESCRIPTOR),
  // `from` exists because the resting end was hardcoded (scale 1 / rotate 0deg); see
  // `shared/scroll/tracks.ts`. `scale:`/`angle:` are the older spellings of `to:`.
  { ...primitiveFromDescriptor(PARALLAX_SCALE_DESCRIPTOR), variantFor: parallaxVariant('scale') },
  { ...primitiveFromDescriptor(PARALLAX_ROTATE_DESCRIPTOR), variantFor: parallaxVariant('angle') },
  primitiveFromDescriptor(SCROLL_FADE_DESCRIPTOR),
  primitiveFromDescriptor(DESATURATE_DESCRIPTOR),
  primitiveFromDescriptor(SKEW_DESCRIPTOR),
  primitiveFromDescriptor(PROGRESS_DESCRIPTOR),
  primitiveFromDescriptor(PROGRESS_STROKE_DESCRIPTOR),
]

/**
 * Presets are data, not code. The entrance/exit names share primitives and keyframe
 * blocks — `slide-up` is `fade-up` with a longer distance and a starting opacity of 1.
 * Adding a name in a later release costs one row here plus (sometimes) one keyframe block.
 */

/*
 * The `pIn`/`pOut` helpers that used to stand here moved to `presetsOf` in
 * `shared/motion/entrances.ts`: an entrance carries `cloak: true` and `phase: 'entrance'`, an exit
 * carries `phase: 'exit'` only. `cloak` is how an effect *starts* (hidden, so paint it hidden);
 * `phase` is how it *ends* (an entrance's keyframes name no closing step, so `fill-mode: both`
 * hands the property back). The two coincide for every entrance/exit row, and
 * `test/composition-phase.test.ts` re-derives that from the shipped stylesheets on every run.
 * The eleven scroll and parallax names below stay unphased.
 */

// --- A. Entrance & exit matrix -------------------------------------------------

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

// --- B. Scroll reveal & parallax -----------------------------------------------

// The eleven scroll-linked names and `reveal-once` (`shared/scroll/tracks.ts`). `reveal-repeat` was
// removed: it was byte-identical to `reveal-once`, and the activation binder unobserves after first
// entry, so a repeating reveal is not implementable yet.
const SCROLL: Preset[] = [...SCROLL_PRESET_DESCRIPTORS, REVEAL_ONCE, DIRECTION_REVEAL_PRESET].map(presetFromDescriptor)

export const PRESETS: Preset[] = [
  ...FADE,
  ...SLIDE,
  ...LOGICAL,
  ...ZOOM,
  ...FLIP,
  ...ROTATE,
  ...BLUR,
  presetFromDescriptor(FADE_ZOOM_RISE),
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
