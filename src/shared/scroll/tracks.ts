import { CHANNEL } from '../types.js'
import type { ParameterSchema } from '../types.js'
import type { PresetDescriptor, PrimitiveDescriptor, TrackDeclaration, TrackDescriptor, TrackSet } from '../motion/descriptors.js'
import { DISTANCE_PARAMETERS } from '../motion/entrances.js'

/**
 * The scroll-linked keyframe tracks of `scroll.css`, their primitives, and the ten preset names.
 *
 * These are driven by a timeline, not a clock, so they reverse as the user scrolls back; that is
 * why every primitive here lists `view`, `scroll` and (but for the progress pair) `pin` and
 * plays only on `manual`. Scroll progress, pinning, scrub, spy and snap are separate
 * (`scroll/progress.ts` onward); the `animation-timeline` syntax stays web.
 *
 * `scroll-progress-ring` plays `kui-progress-ring` here, with a body of its own. The meter
 * `progress-ring` (`motion/meters.ts`, `numbers.css`) reuses the ident; the two are never one track.
 */

const TIMELINES = ['view', 'scroll', 'pin'] as const

/** Both progress primitives are the only ones without a pin hold. */
const PROGRESS_TIMELINES = ['scroll', 'view'] as const

const literal = (value: string) => ({ literal: value }) as const
const declare = (property: string, ...values: TrackDeclaration['values'][number][]): TrackDeclaration => ({
  property,
  values,
})
const fromTo = (id: string, from: TrackDeclaration, to: TrackDeclaration): TrackDescriptor => ({
  id,
  stops: [
    { at: 'from', declarations: [from] },
    { at: 'to', declarations: [to] },
  ],
})

/** The parallax travel falls back to 100px, not the 24px an entrance travels. */
const TRAVEL = { param: 'distance', fallback: '100px' } as const
const TRAVEL_BACK = { ...TRAVEL, negate: true } as const

export const PARALLAX_PARAMETERS = {
  distance: DISTANCE_PARAMETERS.distance,
} as const satisfies ParameterSchema

export const PARALLAX_DESCRIPTOR: PrimitiveDescriptor = {
  id: 'parallax',
  channels: [CHANNEL.translate],
  parameters: PARALLAX_PARAMETERS,
  timelines: TIMELINES,
  activations: ['manual'],
  reducedMotion: 'disable',
  perfClass: 'compositor',
}

/** `from` exists so a sweep can start from a quarter size, not only grow slightly. */
export const PARALLAX_SCALE_DESCRIPTOR: PrimitiveDescriptor = {
  id: 'parallax-scale',
  channels: [CHANNEL.scale],
  parameters: {
    to: { type: 'number', default: '1.2', cssProperty: '--kui-to-scale' },
    from: { type: 'number', default: '1', cssProperty: '--kui-from-scale' },
  },
  timelines: TIMELINES,
  activations: ['manual'],
  reducedMotion: 'disable',
}

export const PARALLAX_ROTATE_DESCRIPTOR: PrimitiveDescriptor = {
  id: 'parallax-rotate',
  channels: [CHANNEL.rotate],
  parameters: {
    to: { type: 'angle', default: '12deg', cssProperty: '--kui-to-angle' },
    from: { type: 'angle', default: '0deg', cssProperty: '--kui-from-angle' },
  },
  timelines: TIMELINES,
  activations: ['manual'],
  reducedMotion: 'disable',
}

export const SCROLL_FADE_DESCRIPTOR: PrimitiveDescriptor = {
  id: 'scroll-fade',
  channels: [CHANNEL.opacity],
  parameters: { opacity: DISTANCE_PARAMETERS.opacity },
  timelines: TIMELINES,
  activations: ['manual'],
  reducedMotion: 'disable',
}

/** `filter`, not `opacity`: it collides with `blur`, and the channel says so. */
export const DESATURATE_DESCRIPTOR: PrimitiveDescriptor = {
  id: 'desaturate',
  channels: [CHANNEL.filter],
  parameters: {
    from: { type: 'percentage', default: '100%', cssProperty: '--kui-from-grayscale' },
    to: { type: 'percentage', default: '0%', cssProperty: '--kui-to-grayscale' },
  },
  timelines: TIMELINES,
  activations: ['manual'],
  reducedMotion: 'disable',
  perfClass: 'paint',
}

/** `skew` is the channel that claims the whole `transform` shorthand; CSS has no `skew:`. */
export const SKEW_DESCRIPTOR: PrimitiveDescriptor = {
  id: 'skew',
  channels: [CHANNEL.skew],
  parameters: {
    from: { type: 'angle', default: '8deg', cssProperty: '--kui-from-skew' },
    to: { type: 'angle', default: '0deg', cssProperty: '--kui-to-skew' },
  },
  timelines: TIMELINES,
  activations: ['manual'],
  reducedMotion: 'disable',
}

/** `transform-origin` pins the bar's growth edge on an unconditional rule in `scroll.css`. */
export const PROGRESS_DESCRIPTOR: PrimitiveDescriptor = {
  id: 'progress',
  channels: [CHANNEL.scale, 'transform-origin'],
  parameters: {},
  timelines: PROGRESS_TIMELINES,
  activations: ['manual'],
  reducedMotion: 'disable',
}

/** Writes `stroke-dashoffset`, not `scale`, so it is a primitive of its own. */
export const PROGRESS_STROKE_DESCRIPTOR: PrimitiveDescriptor = {
  id: 'progress-stroke',
  channels: [CHANNEL.stroke],
  parameters: { length: { type: 'number', default: '100', cssProperty: '--kui-path-length' } },
  timelines: PROGRESS_TIMELINES,
  activations: ['manual'],
  reducedMotion: 'disable',
  perfClass: 'paint',
}

export const PARALLAX_Y_TRACK = fromTo(
  'kui-parallax-y',
  declare('translate', literal('0'), TRAVEL_BACK),
  declare('translate', literal('0'), TRAVEL),
)
export const PARALLAX_X_TRACK = fromTo(
  'kui-parallax-x',
  declare('translate', TRAVEL_BACK, literal('0')),
  declare('translate', TRAVEL, literal('0')),
)
export const PARALLAX_SCALE_TRACK = fromTo(
  'kui-parallax-scale',
  declare('scale', { param: 'from' }),
  declare('scale', { param: 'to' }),
)
export const PARALLAX_ROTATE_TRACK = fromTo(
  'kui-parallax-rotate',
  declare('rotate', { param: 'from' }),
  declare('rotate', { param: 'to' }),
)
export const SCROLL_FADE_TRACK = fromTo(
  'kui-scroll-fade',
  declare('opacity', { param: 'opacity' }),
  declare('opacity', literal('1')),
)
export const DESATURATE_TRACK = fromTo(
  'kui-desaturate',
  declare('filter', { fn: 'grayscale', arg: { param: 'from' } }),
  declare('filter', { fn: 'grayscale', arg: { param: 'to' } }),
)
export const SCROLL_SKEW_TRACK = fromTo(
  'kui-scroll-skew',
  declare('transform', { fn: 'skewY', arg: { param: 'from' } }),
  declare('transform', { fn: 'skewY', arg: { param: 'to' } }),
)
export const PROGRESS_X_TRACK = fromTo(
  'kui-progress-x',
  declare('scale', literal('0'), literal('1')),
  declare('scale', literal('1'), literal('1')),
)
export const PROGRESS_Y_TRACK = fromTo(
  'kui-progress-y',
  declare('scale', literal('1'), literal('0')),
  declare('scale', literal('1'), literal('1')),
)
/** The scroll ring: no `--kui-svg-path-length` fallback, unlike the meter ring of the same ident. */
export const SCROLL_PROGRESS_RING_TRACK = fromTo(
  'kui-progress-ring',
  declare('stroke-dashoffset', { param: 'length' }),
  declare('stroke-dashoffset', literal('0')),
)

/** Every scroll track, rendered against the primitive that plays it, in `scroll.css` order. */
export const SCROLL_TRACK_SETS: readonly TrackSet[] = [
  { primitive: PARALLAX_DESCRIPTOR, tracks: [PARALLAX_Y_TRACK, PARALLAX_X_TRACK] },
  { primitive: PARALLAX_SCALE_DESCRIPTOR, tracks: [PARALLAX_SCALE_TRACK] },
  { primitive: PARALLAX_ROTATE_DESCRIPTOR, tracks: [PARALLAX_ROTATE_TRACK] },
  { primitive: SCROLL_FADE_DESCRIPTOR, tracks: [SCROLL_FADE_TRACK] },
  { primitive: DESATURATE_DESCRIPTOR, tracks: [DESATURATE_TRACK] },
  { primitive: SKEW_DESCRIPTOR, tracks: [SCROLL_SKEW_TRACK] },
  { primitive: PROGRESS_DESCRIPTOR, tracks: [PROGRESS_X_TRACK, PROGRESS_Y_TRACK] },
  { primitive: PROGRESS_STROKE_DESCRIPTOR, tracks: [SCROLL_PROGRESS_RING_TRACK] },
]

const scroll = (
  name: string,
  primitive: PrimitiveDescriptor,
  track: TrackDescriptor,
  params?: Readonly<Record<string, string>>,
): PresetDescriptor => ({ name, primitive: primitive.id, track: track.id, params: { ease: 'linear', ...params } })

/** The eleven scroll-linked names, in catalog order; `reveal-once` follows them in the catalog. */
export const SCROLL_PRESET_DESCRIPTORS: readonly PresetDescriptor[] = [
  scroll('parallax-y', PARALLAX_DESCRIPTOR, PARALLAX_Y_TRACK),
  scroll('parallax-x', PARALLAX_DESCRIPTOR, PARALLAX_X_TRACK),
  scroll('parallax-scale', PARALLAX_SCALE_DESCRIPTOR, PARALLAX_SCALE_TRACK),
  scroll('parallax-rotate', PARALLAX_ROTATE_DESCRIPTOR, PARALLAX_ROTATE_TRACK),
  scroll('depth-layer', PARALLAX_DESCRIPTOR, PARALLAX_Y_TRACK, { distance: '200px' }),
  scroll('scroll-fade', SCROLL_FADE_DESCRIPTOR, SCROLL_FADE_TRACK),
  scroll('scroll-desaturate', DESATURATE_DESCRIPTOR, DESATURATE_TRACK),
  scroll('scroll-skew', SKEW_DESCRIPTOR, SCROLL_SKEW_TRACK),
  scroll('scroll-progress-bar', PROGRESS_DESCRIPTOR, PROGRESS_X_TRACK),
  scroll('scroll-progress-bar-y', PROGRESS_DESCRIPTOR, PROGRESS_Y_TRACK),
  scroll('scroll-progress-ring', PROGRESS_STROKE_DESCRIPTOR, SCROLL_PROGRESS_RING_TRACK),
]

/** The result of folding a legacy `scale:`/`angle:` spelling into `to:`. */
export interface ParallaxEndpoint {
  readonly params: Record<string, string>
  /** Set when the legacy spelling and an authored `to:` disagree; `to:` wins. */
  readonly conflict?: string
}

/**
 * `parallax-scale:2` and `parallax-rotate:20deg` predate `to:`; the alias is folded into `to` and
 * dropped. Undefined when the alias is not written, so the author's params stand untouched.
 *
 * @complexity O(p) time and space in the number of authored parameters.
 * @overallScore 100
 */
export function parallaxEndpoint(
  alias: 'scale' | 'angle',
  authored: Readonly<Record<string, string>>,
): ParallaxEndpoint | undefined {
  const legacy = authored[alias]
  if (legacy === undefined) return undefined
  const params = { ...authored }
  delete params[alias]
  if (params.to === undefined) return { params: { ...params, to: legacy } }
  if (params.to !== legacy) return { params, conflict: `"${alias}:${legacy}" conflicts with "to:${params.to}" — to: wins` }
  return { params }
}
