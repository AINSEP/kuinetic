import type { PresetDescriptor, PrimitiveDescriptor, TrackDeclaration, TrackDescriptor, TrackSet } from './descriptors.js'
import { DISTANCE_PARAMETERS, ENTRANCE_TIMELINES, FADE_UP_RIGHT, FAR, NONE, presetsOf, trackFrom, translate } from './entrances.js'
import type { ParameterSchema } from '../types.js'
import { FADE_ZOOM_RISE } from './scale.js'

/**
 * Filter descriptors: the two `blur` entrances, the `reveal-blur` combination, and the media
 * filter family (`blur-up` and the three `media-filter` hovers). Every track here writes `filter`,
 * which is the channel they claim, so none of them composes with another `filter` writer without
 * the registry's channel analysis saying so.
 */

const BLUR_LENGTH = { type: 'length', default: '12px', cssProperty: '--kui-blur' } as const

export const BLUR_DESCRIPTOR: PrimitiveDescriptor = {
  id: 'blur',
  channels: ['filter'],
  parameters: { blur: BLUR_LENGTH } satisfies ParameterSchema,
  timelines: ENTRANCE_TIMELINES,
}

/** One keyframe, so `opacity` is written once instead of twice. */
export const REVEAL_BLUR_DESCRIPTOR: PrimitiveDescriptor = {
  id: 'reveal-blur',
  channels: ['opacity', 'translate', 'filter'],
  parameters: { ...DISTANCE_PARAMETERS, blur: BLUR_LENGTH } satisfies ParameterSchema,
  timelines: ENTRANCE_TIMELINES,
}

/** The three hover filters: they carry no parameter of their own and default to `hover`. */
export const MEDIA_FILTER_DESCRIPTOR: PrimitiveDescriptor = {
  id: 'media-filter',
  channels: ['filter'],
  parameters: {},
  perfClass: 'paint',
}

/** `distance` only: `kui-blur-up` never reads `--kui-to-scale`, so `scale:` would be inert. */
export const MEDIA_BLUR_UP_DESCRIPTOR: PrimitiveDescriptor = {
  id: 'media-blur-up',
  channels: ['translate', 'filter'],
  parameters: {
    distance: DISTANCE_PARAMETERS.distance,
    blur: { type: 'length', default: '16px', cssProperty: '--kui-blur' },
  } satisfies ParameterSchema,
  perfClass: 'paint',
}

const filter = (...values: TrackDeclaration['values']): TrackDeclaration => ({ property: 'filter', values })
const blur = (arg: TrackDeclaration['values'][number]): TrackDeclaration['values'][number] => ({ fn: 'blur', arg })
const BLUR_PARAM = blur({ param: 'blur' })
const OPACITY_FROM: TrackDeclaration = { property: 'opacity', values: [{ param: 'opacity' }] }

export const BLUR_IN_TRACK = trackFrom('kui-blur-in', [filter(BLUR_PARAM)])
export const BLUR_OUT_TRACK: TrackDescriptor = { id: 'kui-blur-out', stops: [{ at: 'to', declarations: [filter(BLUR_PARAM)] }] }
export const FADE_BLUR_UP_TRACK = trackFrom('kui-fade-blur-up', [OPACITY_FROM, translate(NONE, FAR), filter(BLUR_PARAM)])
export const FADE_BLUR_IN_TRACK = trackFrom('kui-fade-blur-in', [OPACITY_FROM, filter(BLUR_PARAM)])

const state = (id: string, from: TrackDeclaration['values'], to: TrackDeclaration['values']): TrackDescriptor => ({
  id,
  stops: [
    { at: 'from', declarations: [filter(...from)] },
    { at: 'to', declarations: [filter(...to)] },
  ],
})
const fn = (name: string, value: string): TrackDeclaration['values'][number] => ({ fn: name, arg: { literal: value } })

export const BLUR_UP_TRACK: TrackDescriptor = {
  id: 'kui-blur-up',
  stops: [
    { at: 'from', declarations: [translate(NONE, FAR), filter(BLUR_PARAM)] },
    { at: 'to', declarations: [translate(NONE, NONE), filter(fn('blur', '0'))] },
  ],
}
export const DUOTONE_HOVER_TRACK = state(
  'kui-duotone-hover',
  [fn('grayscale', '1'), fn('sepia', '0.7'), fn('hue-rotate', '330deg'), fn('saturate', '2')],
  [{ literal: 'none' }],
)
export const GRAYSCALE_HOVER_TRACK = state('kui-grayscale-hover', [fn('grayscale', '1')], [fn('grayscale', '0')])
export const SATURATE_HOVER_TRACK = state('kui-saturate-hover', [fn('saturate', '0.45')], [fn('saturate', '1.35')])

/** The `entrance.css` blur blocks, each rendered against its own primitive's parameters. */
export const BLUR_TRACK_SETS: readonly TrackSet[] = [
  { primitive: BLUR_DESCRIPTOR, tracks: [BLUR_IN_TRACK, BLUR_OUT_TRACK] },
  { primitive: REVEAL_BLUR_DESCRIPTOR, tracks: [FADE_BLUR_UP_TRACK, FADE_BLUR_IN_TRACK] },
]

/** The `media.css` filter blocks, in the order that stylesheet declares them. */
export const MEDIA_FILTER_TRACK_SETS: readonly TrackSet[] = [
  { primitive: MEDIA_BLUR_UP_DESCRIPTOR, tracks: [BLUR_UP_TRACK] },
  {
    primitive: MEDIA_FILTER_DESCRIPTOR,
    tracks: [DUOTONE_HOVER_TRACK, GRAYSCALE_HOVER_TRACK, SATURATE_HOVER_TRACK],
  },
]

const blurred = presetsOf('blur')
const revealBlur = presetsOf('reveal-blur')

export const BLUR_PRESETS: readonly PresetDescriptor[] = [
  blurred('blur-in', BLUR_IN_TRACK, 'entrance'),
  blurred('blur-out', BLUR_OUT_TRACK, 'exit'),
  revealBlur('fade-blur-up', FADE_BLUR_UP_TRACK, 'entrance'),
  revealBlur('fade-blur-in', FADE_BLUR_IN_TRACK, 'entrance'),
]

/**
 * The media filters stay unphased on purpose: a hover filter is a second `@keyframes` track beside
 * an entrance, not a declaration beneath it, so claiming `state` would let `blur-in, grayscale-hover`
 * compose silently and clobber the entrance.
 */
export const MEDIA_FILTER_PRESETS: readonly PresetDescriptor[] = [
  { name: 'blur-up', primitive: 'media-blur-up', track: BLUR_UP_TRACK.id, cloak: true },
  { name: 'duotone-hover', primitive: 'media-filter', track: DUOTONE_HOVER_TRACK.id },
  { name: 'grayscale-hover', primitive: 'media-filter', track: GRAYSCALE_HOVER_TRACK.id },
  { name: 'saturate-hover', primitive: 'media-filter', track: SATURATE_HOVER_TRACK.id },
]

/**
 * Single-keyframe combinations the registry can suggest when it refuses a channel collision.
 */
export const COMBO_DESCRIPTORS: ReadonlyArray<{ readonly names: readonly string[]; readonly preset: string }> = [
  { names: ['fade-up', 'blur-in'], preset: 'fade-blur-up' },
  { names: ['fade-in', 'blur-in'], preset: 'fade-blur-in' },
  { names: ['fade-up', 'zoom-in-up'], preset: FADE_ZOOM_RISE.name },
  { names: ['fade-up', 'slide-right'], preset: FADE_UP_RIGHT.name },
  { names: ['fade-up', 'fade-right'], preset: FADE_UP_RIGHT.name },
]
