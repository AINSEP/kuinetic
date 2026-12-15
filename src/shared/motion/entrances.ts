import type { ParameterSchema, Timeline } from '../types.js'
import type {
  PresetDescriptor,
  PrimitiveDescriptor,
  TrackDeclaration,
  TrackDescriptor,
  TrackValue,
} from './descriptors.js'

/**
 * Entrance descriptors: the fades, slides, logical slides and `reveal-once` are described here and
 * rendered from this data. The scale, rotation and character presets live in `scale.ts` and
 * `rotation.ts` and build on the helpers exported below; every other entrance is still declared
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

export const REVEAL_DESCRIPTOR: PrimitiveDescriptor = {
  id: 'reveal',
  channels: ['opacity', 'translate'],
  parameters: DISTANCE_PARAMETERS,
  timelines: ENTRANCE_TIMELINES,
}

export const DIRECTION_REVEAL_DESCRIPTOR: PrimitiveDescriptor = {
  id: 'direction-reveal',
  channels: REVEAL_DESCRIPTOR.channels,
  parameters: DISTANCE_PARAMETERS,
  timelines: ['time'],
  activations: ['enter', 'manual'],
  defaultActivation: 'enter',
  reducedMotion: 'disable',
}

const OPACITY_FROM: TrackDeclaration = { property: 'opacity', values: [{ param: 'opacity' }] }
export const NONE = { literal: '0' } as const
export const FAR = { param: 'distance' } as const
export const NEAR = { param: 'distance', negate: true } as const
// Logical travel: the start edge is +distance in LTR and flips under RTL; the end edge mirrors it.
const INLINE_FAR = { param: 'distance', logical: 'inline' } as const
const INLINE_NEAR = { param: 'distance', logical: 'inline', negate: true } as const

export const translate = (x: TrackValue, y: TrackValue): TrackDeclaration => ({ property: 'translate', values: [x, y] })

/** A track that names only `from`: the resting end stays implicit (see `TrackDescriptor`). */
export const trackFrom = (id: string, declarations: readonly TrackDeclaration[]): TrackDescriptor => ({
  id,
  stops: [{ at: 'from', declarations }],
})

/** A track that names only `to`: it starts at rest and the start stays implicit. */
export const trackTo = (id: string, declarations: readonly TrackDeclaration[]): TrackDescriptor => ({
  id,
  stops: [{ at: 'to', declarations }],
})

/** An entrance names only `from`: the resting end stays implicit (see `TrackDescriptor`). */
const trackIn = (id: string, move?: TrackDeclaration): TrackDescriptor =>
  trackFrom(id, move ? [OPACITY_FROM, move] : [OPACITY_FROM])

/** An exit names only `to`, and always fades to 0. */
export const trackOut = (id: string, move?: TrackDeclaration): TrackDescriptor =>
  trackTo(id, [{ property: 'opacity', values: [{ literal: '0' }] }, ...(move ? [move] : [])])

// Keyframes are named for the direction of travel (`kui-in-left` starts on the right); the
// left/right presets below map the other way, by origin.
/** Rises in from `distance` below, fading up from `opacity`. The resting end stays implicit. */
export const IN_UP_TRACK = trackIn('kui-in-up', translate(NONE, FAR))

const IN_TRACK = trackIn('kui-in')
export const DIRECTION_REVEAL_TRACK = trackIn('kui-reveal-direction-aware', translate(NONE, {
  fn: 'calc',
  arg: { list: [{ literal: 'var(--kui-scroll-reveal-sign, 1) *' }, FAR] },
}))
export const IN_DOWN_TRACK = trackIn('kui-in-down', translate(NONE, NEAR))
const IN_LEFT_TRACK = trackIn('kui-in-left', translate(FAR, NONE))
const IN_RIGHT_TRACK = trackIn('kui-in-right', translate(NEAR, NONE))
const IN_UP_RIGHT_TRACK = trackIn('kui-in-up-right', translate(FAR, FAR))
const OUT_TRACK = trackOut('kui-out')
const OUT_UP_TRACK = trackOut('kui-out-up', translate(NONE, NEAR))
const OUT_DOWN_TRACK = trackOut('kui-out-down', translate(NONE, FAR))
const OUT_LEFT_TRACK = trackOut('kui-out-left', translate(NEAR, NONE))
const OUT_RIGHT_TRACK = trackOut('kui-out-right', translate(FAR, NONE))
const IN_INLINE_START_TRACK = trackIn('kui-in-inline-start', translate(INLINE_FAR, NONE))
const IN_INLINE_END_TRACK = trackIn('kui-in-inline-end', translate(INLINE_NEAR, NONE))

/** Every `reveal` track, in the order `entrance.css` declares them. */
export const REVEAL_TRACKS: readonly TrackDescriptor[] = [
  IN_TRACK,
  OUT_TRACK,
  IN_UP_TRACK,
  IN_DOWN_TRACK,
  IN_LEFT_TRACK,
  IN_RIGHT_TRACK,
  OUT_UP_TRACK,
  OUT_DOWN_TRACK,
  OUT_LEFT_TRACK,
  OUT_RIGHT_TRACK,
  IN_INLINE_START_TRACK,
  IN_INLINE_END_TRACK,
  IN_UP_RIGHT_TRACK,
]

export type Params = Readonly<Record<string, string>>

/**
 * Builds the preset rows of one primitive. An entrance carries `cloak`; an exit starts at rest,
 * so it has nothing to hide.
 */
export const presetsOf =
  (primitive: string) =>
  (name: string, track: TrackDescriptor, phase: 'entrance' | 'exit', params?: Params): PresetDescriptor => ({
    name,
    primitive,
    track: track.id,
    ...(params ? { params } : {}),
    ...(phase === 'entrance' ? { cloak: true } : {}),
    phase,
  })

const reveal = presetsOf('reveal')

/** Slides travel further and keep full opacity: the fade tracks with different defaults. */
const SLIDE_PARAMS: Params = { distance: '100px', opacity: '1' }

export const FADE_UP = reveal('fade-up', IN_UP_TRACK, 'entrance')
export const FADE_UP_RIGHT = reveal('fade-up-right', IN_UP_RIGHT_TRACK, 'entrance')

export const FADE_PRESETS: readonly PresetDescriptor[] = [
  reveal('fade-in', IN_TRACK, 'entrance'),
  reveal('fade-out', OUT_TRACK, 'exit'),
  FADE_UP,
  FADE_UP_RIGHT,
  reveal('fade-down', IN_DOWN_TRACK, 'entrance'),
  reveal('fade-left', IN_RIGHT_TRACK, 'entrance'),
  reveal('fade-right', IN_LEFT_TRACK, 'entrance'),
  reveal('fade-out-up', OUT_UP_TRACK, 'exit'),
  reveal('fade-out-down', OUT_DOWN_TRACK, 'exit'),
  reveal('fade-out-left', OUT_LEFT_TRACK, 'exit'),
  reveal('fade-out-right', OUT_RIGHT_TRACK, 'exit'),
]

export const SLIDE_PRESETS: readonly PresetDescriptor[] = [
  reveal('slide-up', IN_UP_TRACK, 'entrance', SLIDE_PARAMS),
  reveal('slide-down', IN_DOWN_TRACK, 'entrance', SLIDE_PARAMS),
  reveal('slide-left', IN_RIGHT_TRACK, 'entrance', SLIDE_PARAMS),
  reveal('slide-right', IN_LEFT_TRACK, 'entrance', SLIDE_PARAMS),
  reveal('slide-out-up', OUT_UP_TRACK, 'exit', SLIDE_PARAMS),
  reveal('slide-out-down', OUT_DOWN_TRACK, 'exit', SLIDE_PARAMS),
  reveal('slide-out-left', OUT_LEFT_TRACK, 'exit', SLIDE_PARAMS),
  reveal('slide-out-right', OUT_RIGHT_TRACK, 'exit', SLIDE_PARAMS),
]

/**
 * Logical directions honour writing mode; the physical `slide-left` deliberately does not.
 * Silently reversing "left" in RTL would surprise authors, so both vocabularies exist. Inline
 * start/end use the logical tracks; block start/end are the physical up/down tracks.
 */
export const LOGICAL_PRESETS: readonly PresetDescriptor[] = [
  reveal('slide-inline-start', IN_INLINE_END_TRACK, 'entrance', SLIDE_PARAMS),
  reveal('slide-inline-end', IN_INLINE_START_TRACK, 'entrance', SLIDE_PARAMS),
  reveal('slide-block-start', IN_UP_TRACK, 'entrance', SLIDE_PARAMS),
  reveal('slide-block-end', IN_DOWN_TRACK, 'entrance', SLIDE_PARAMS),
]

/** An alias of `fade-up`'s track with no parameter overrides. */
export const REVEAL_ONCE = reveal('reveal-once', IN_UP_TRACK, 'entrance')

export const DIRECTION_REVEAL_PRESET = presetsOf(DIRECTION_REVEAL_DESCRIPTOR.id)(
  'reveal-direction-aware', DIRECTION_REVEAL_TRACK, 'entrance',
)

export const ENTRANCE_PRESET_DESCRIPTORS: readonly PresetDescriptor[] = [
  ...FADE_PRESETS,
  ...SLIDE_PRESETS,
  ...LOGICAL_PRESETS,
  REVEAL_ONCE,
]

