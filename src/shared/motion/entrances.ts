import type { ParameterSchema, Timeline } from '../types.js'
import type { PresetDescriptor, PrimitiveDescriptor, TrackDescriptor } from './descriptors.js'

/**
 * Entrance descriptors. The pilot: `fade-up` and `zoom-in`, with `pop-in` as an alias of the
 * latter, are described here and rendered from this data; every other entrance is still declared
 * in `effects/catalog/core.ts` and `css/entrance.css` and moves in later commits.
 */

// `as const satisfies`, not `: ParameterSchema`: the plain annotation widens to
// `Record<string, ParamSpec>`, and `noUncheckedIndexedAccess` then makes every property access —
// including `DISTANCE_PARAMETERS.distance`, where `roll`/`scale-move`/`parallax` want only the
// `distance` field and not `opacity` — read back as `ParamSpec | undefined`.
export const DISTANCE_PARAMETERS = {
  distance: { type: 'length', default: '24px', cssProperty: '--kui-distance' },
  /*
   * `'number|percentage'` because `--kui-from-opacity` feeds `opacity:`, and CSS spells that
   * property's value `<alpha-value>` — a number *or* a percentage, meaning the same thing either
   * way. An author who writes `opacity:80%` is writing correct CSS, and rejecting it taught them
   * a rule this library invented. The union accepts both and `normalise` in `params.ts` converts
   * the percentage, so `0.8` is what reaches the custom property from either spelling and there
   * is still exactly one value shape in devtools.
   *
   * Purely a widening: every attribute already written against this parameter is a bare number,
   * and a bare number is still the canonical form.
   */
  opacity: { type: 'number|percentage', default: '0', cssProperty: '--kui-from-opacity' },
} as const satisfies ParameterSchema

/**
 * Entrances accept a scroll/view timeline as well as the clock.
 *
 * `'time'` stays first and stays the default, so this is additive: nothing changes for an
 * entrance that does not ask for a timeline. `'pin'` is included because an entrance scrubbed
 * across a pinned hold is a thing authors want and had no way to spell; it needs nothing from the
 * primitive, since the whole mechanism is the compiled `animation-delay`.
 */
export const ENTRANCE_TIMELINES: Timeline[] = ['time', 'view', 'scroll', 'pin']

export const SCALE_PARAMETERS = {
  scale: { type: 'number', default: '0.92', cssProperty: '--kui-from-scale' },
} as const satisfies ParameterSchema

export const REVEAL_DESCRIPTOR: PrimitiveDescriptor = {
  id: 'reveal',
  channels: ['opacity', 'translate'],
  parameters: DISTANCE_PARAMETERS,
  timelines: ENTRANCE_TIMELINES,
}

export const SCALE_DESCRIPTOR: PrimitiveDescriptor = {
  id: 'scale',
  channels: ['scale'],
  parameters: SCALE_PARAMETERS,
  timelines: ENTRANCE_TIMELINES,
}

/** Rises in from `distance` below, fading up from `opacity`. The resting end stays implicit. */
export const IN_UP_TRACK: TrackDescriptor = {
  id: 'kui-in-up',
  stops: [
    {
      at: 'from',
      declarations: [
        { property: 'opacity', values: [{ param: 'opacity' }] },
        { property: 'translate', values: [{ literal: '0' }, { param: 'distance' }] },
      ],
    },
  ],
}

/** Grows in from `scale`. The resting end stays implicit. */
export const ZOOM_IN_TRACK: TrackDescriptor = {
  id: 'kui-zoom-in',
  stops: [{ at: 'from', declarations: [{ property: 'scale', values: [{ param: 'scale' }] }] }],
}

export const FADE_UP: PresetDescriptor = {
  name: 'fade-up',
  primitive: 'reveal',
  track: IN_UP_TRACK.id,
  cloak: true,
  phase: 'entrance',
}

export const ZOOM_IN: PresetDescriptor = {
  name: 'zoom-in',
  primitive: 'scale',
  track: ZOOM_IN_TRACK.id,
  cloak: true,
  phase: 'entrance',
}

/** An alias: the same track as `zoom-in`, with its own start scale and easing. */
export const POP_IN: PresetDescriptor = {
  name: 'pop-in',
  primitive: 'scale',
  track: ZOOM_IN_TRACK.id,
  params: { scale: '0.6', ease: 'back-out' },
  cloak: true,
  phase: 'entrance',
}

export const ENTRANCE_PRESET_DESCRIPTORS: readonly PresetDescriptor[] = [FADE_UP, ZOOM_IN, POP_IN]

export const ENTRANCE_TRACKS: readonly TrackDescriptor[] = [IN_UP_TRACK, ZOOM_IN_TRACK]
