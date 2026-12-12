import type { ParameterSchema } from '../types.js'
import type { PresetDescriptor, PrimitiveDescriptor, TrackDeclaration, TrackDescriptor, TrackSet, TrackValue } from './descriptors.js'
import { WIPE_DESCRIPTOR } from './reveals.js'

/**
 * Media descriptors: the wipes beyond the four rectangular ones, the mask reveal, Ken Burns, the
 * framed-parallax travel and the lightbox open, plus the arithmetic framed parallax uses to
 * overscan an image. `kui-curtain-square` and `kui-scroll-edges` stay in `media.css`: the first is
 * a multi-line `inset()` and the second animates registered custom properties, and neither is
 * a preset's own track.
 */

/** Travel and zoom shared by Ken Burns; framed parallax reads `distance` alone. */
export const MEDIA_GEOMETRY = {
  distance: { type: 'length', default: '24px', cssProperty: '--kui-distance' },
  scale: { type: 'number', default: '1.12', cssProperty: '--kui-to-scale' },
} as const satisfies ParameterSchema

export const MEDIA_MASK_DESCRIPTOR: PrimitiveDescriptor = {
  id: 'media-mask',
  channels: ['mask'],
  parameters: {
    direction: { type: 'keyword', default: 'right', keywords: ['right', 'left'], cssProperty: '--kui-mask-direction' },
    edges: { type: 'length', default: '24px', cssProperty: '--kui-edge-width' },
  } satisfies ParameterSchema,
  timelines: ['time', 'view', 'scroll'],
  perfClass: 'paint',
}

/** What `direction:left` adds on top of the descriptor's parameters: the mask sweeps the other way. */
export const MASK_LEFT_PARAMETERS = {
  'mask-from': { type: 'percentage', default: '0%', cssProperty: '--kui-mask-from' },
  'mask-to': { type: 'percentage', default: '100%', cssProperty: '--kui-mask-to' },
  'mask-angle': { type: 'angle', default: '270deg', cssProperty: '--kui-mask-angle' },
} as const satisfies ParameterSchema

/** The `edges:` variant's gradient, which fades both ends of the mask over `--kui-edge-start/end`. */
export const MASK_EDGE_IMAGE =
  'linear-gradient(90deg, transparent, #000 var(--kui-edge-start), #000 calc(100% - var(--kui-edge-end)), transparent)'
export const MASK_EDGE_SIZE = '100% 100%'

/** A parameter the base `kui-mask-reveal` track reads before any variant has set it. */
const MASK_BASE_PARAMETERS = {
  'mask-from': { ...MASK_LEFT_PARAMETERS['mask-from'], default: '100%' },
  'mask-to': { ...MASK_LEFT_PARAMETERS['mask-to'], default: '0%' },
} as const satisfies ParameterSchema

export const KEN_BURNS_DESCRIPTOR: PrimitiveDescriptor = {
  id: 'media-ken-burns',
  channels: ['translate', 'scale'],
  parameters: MEDIA_GEOMETRY,
}

export const PARALLAX_FRAME_DESCRIPTOR: PrimitiveDescriptor = {
  id: 'media-parallax-frame',
  channels: ['translate', 'scale'],
  parameters: { distance: MEDIA_GEOMETRY.distance },
  timelines: ['view', 'scroll'],
  activations: ['manual'],
  reducedMotion: 'disable',
}

export const LIGHTBOX_DESCRIPTOR: PrimitiveDescriptor = {
  id: 'media-lightbox',
  channels: ['opacity', 'scale'],
  parameters: { scale: { type: 'number', default: '0.92', cssProperty: '--kui-from-scale' } } satisfies ParameterSchema,
}

const literal = (value: string): TrackValue => ({ literal: value })
const decl = (property: string, ...values: TrackValue[]): TrackDeclaration => ({ property, values })
const between = (id: string, from: TrackDeclaration[], to: TrackDeclaration[]): TrackDescriptor => ({
  id,
  stops: [
    { at: 'from', declarations: from },
    { at: 'to', declarations: to },
  ],
})
const clip = (id: string, from: TrackValue, to: TrackValue): TrackDescriptor =>
  between(id, [decl('clip-path', from)], [decl('clip-path', to)])

const DISTANCE: TrackValue = { param: 'distance' }
const SCALE: TrackValue = { param: 'scale' }

export const WIPE_CIRCLE_TRACK = clip(
  'kui-wipe-circle',
  literal('circle(0 at 50% 50%)'),
  literal('circle(75% at 50% 50%)'),
)
export const WIPE_DIAGONAL_TRACK = clip(
  'kui-wipe-diagonal',
  literal('polygon(0 0, 0 0, 0 0)'),
  literal('polygon(0 0, 200% 0, 0 200%)'),
)
export const CURTAIN_REVEAL_TRACK = clip(
  'kui-curtain-reveal',
  { fn: 'inset', arg: { list: [literal('0'), { param: 'start-inset' }] } },
  literal('inset(0 0)'),
)
export const BEFORE_AFTER_WIPE_TRACK = clip(
  'kui-before-after-wipe',
  literal('inset(0 100% 0 0)'),
  literal('inset(0 0 0 0)'),
)
export const MASK_REVEAL_TRACK = between(
  'kui-mask-reveal',
  [decl('mask-position', { param: 'mask-from' }, literal('0'))],
  [decl('mask-position', { param: 'mask-to' }, literal('0'))],
)
export const KEN_BURNS_TRACK = between(
  'kui-ken-burns',
  [decl('scale', literal('1')), decl('translate', literal('0'), literal('0'))],
  [decl('scale', SCALE), decl('translate', DISTANCE, { param: 'distance', scale: -0.5 })],
)
export const KEN_BURNS_OUT_TRACK = between(
  'kui-ken-burns-out',
  [decl('scale', SCALE), decl('translate', { param: 'distance', negate: true }, literal('0'))],
  [decl('scale', literal('1')), decl('translate', literal('0'), literal('0'))],
)
export const PARALLAX_FRAME_TRACK = between(
  'kui-image-parallax-frame',
  [decl('translate', literal('0'), { param: 'distance', negate: true })],
  [decl('translate', literal('0'), DISTANCE)],
)
export const LIGHTBOX_OPEN_TRACK = between(
  'kui-lightbox-open',
  [decl('opacity', literal('0')), decl('scale', SCALE)],
  [decl('opacity', literal('1')), decl('scale', literal('1'))],
)

/** The `media.css` blocks after the wipes and filters, rendered against their own primitives. */
export const MEDIA_TRACK_SETS: readonly TrackSet[] = [
  {
    primitive: WIPE_DESCRIPTOR,
    tracks: [WIPE_CIRCLE_TRACK, WIPE_DIAGONAL_TRACK, CURTAIN_REVEAL_TRACK, BEFORE_AFTER_WIPE_TRACK],
  },
  {
    primitive: { ...MEDIA_MASK_DESCRIPTOR, parameters: { ...MEDIA_MASK_DESCRIPTOR.parameters, ...MASK_BASE_PARAMETERS } },
    tracks: [MASK_REVEAL_TRACK],
  },
  { primitive: KEN_BURNS_DESCRIPTOR, tracks: [KEN_BURNS_TRACK, KEN_BURNS_OUT_TRACK] },
  { primitive: PARALLAX_FRAME_DESCRIPTOR, tracks: [PARALLAX_FRAME_TRACK] },
  { primitive: LIGHTBOX_DESCRIPTOR, tracks: [LIGHTBOX_OPEN_TRACK] },
]

const preset = (name: string, primitive: PrimitiveDescriptor, track: TrackDescriptor, cloak?: true): PresetDescriptor => ({
  name,
  primitive: primitive.id,
  track: track.id,
  ...(cloak ? { cloak } : {}),
})

/** Keyed by the names the catalog registers, which interleave them with the wipes and filters. */
export const MEDIA_TRACK_PRESETS = {
  'wipe-circle': preset('wipe-circle', WIPE_DESCRIPTOR, WIPE_CIRCLE_TRACK, true),
  'wipe-diagonal': preset('wipe-diagonal', WIPE_DESCRIPTOR, WIPE_DIAGONAL_TRACK, true),
  'mask-reveal': preset('mask-reveal', MEDIA_MASK_DESCRIPTOR, MASK_REVEAL_TRACK, true),
  'curtain-reveal': preset('curtain-reveal', WIPE_DESCRIPTOR, CURTAIN_REVEAL_TRACK, true),
  'ken-burns': preset('ken-burns', KEN_BURNS_DESCRIPTOR, KEN_BURNS_TRACK),
  'ken-burns-out': preset('ken-burns-out', KEN_BURNS_DESCRIPTOR, KEN_BURNS_OUT_TRACK),
  'image-parallax-frame': {
    ...preset('image-parallax-frame', PARALLAX_FRAME_DESCRIPTOR, PARALLAX_FRAME_TRACK),
    params: { ease: 'linear' },
  },
  'before-after-wipe': preset('before-after-wipe', WIPE_DESCRIPTOR, BEFORE_AFTER_WIPE_TRACK, true),
  'lightbox-open': preset('lightbox-open', LIGHTBOX_DESCRIPTOR, LIGHTBOX_OPEN_TRACK),
} as const satisfies Record<string, PresetDescriptor>

const PERCENT = /(^|[\s(,*/])([+-]?(?:\d+(?:\.\d+)?|\.\d+))%/g

/**
 * The travel distance with every percentage turned into pixels of the image's own height, so a
 * `calc()` can take its absolute value. `-25%` of a 300px image is `-75px`.
 */
export function overscanLength(distance: string, height: number): string {
  return distance.replace(PERCENT, (_, prefix: string, percent: string) => `${prefix}${Number(percent) * height / 100}px`)
}

/**
 * The `scale` that hides the slack a parallax of `length` opens on a `height`-tall image: grow the
 * paint box by twice the angle the travel subtends. `none` when there is no travel to hide.
 */
export function overscanScale(length: string, height: number): string {
  if (length === '0') return 'none'
  return `calc(1 + 2 * tan(atan2(max(${length}, calc(-1 * (${length}))), ${height}px)))`
}
