import { CHANNEL } from '../types.js'
import type { ParameterSchema } from '../types.js'
import type { PresetDescriptor, PrimitiveDescriptor, TrackDescriptor, TrackSet } from './descriptors.js'

/**
 * The meters: `progress-ring`, `gauge-sweep`, `donut-sweep` and `sparkline-draw` draw an SVG
 * stroke, `progress-bar` scales from its leading edge, `progress-segments` lights up one segment
 * at a time and `star-rating-fill` clips a filled layer open. Counter and odometer math is in
 * `shared/numbers`; the stroke geometry setup and every static rule in `numbers.css` stay web.
 *
 * `progress-ring` here is the *meter*, played by `stroke-sweep`. The scroll-driven
 * `scroll-progress-ring` (`progress-stroke`, `scroll.css`) reuses the keyframe ident
 * `kui-progress-ring` with a different body and its own primitive; the two are never one track.
 */

/** Setup supplies the SVG's normalized length unless the author set `--kui-path-length`. */
const dashLength = (fallback: string) =>
  `var(--kui-path-length, var(--kui-svg-path-length, ${fallback}))`

/** A stroke draw: dashoffset from the shape's length (or `fallback` units) down to zero. */
export const strokeDrawTrack = (id: string, fallback: string): TrackDescriptor => ({
  id,
  stops: [
    { at: 'from', declarations: [{ property: 'stroke-dashoffset', values: [{ literal: dashLength(fallback) }] }] },
    { at: 'to', declarations: [{ property: 'stroke-dashoffset', values: [{ literal: '0' }] }] },
  ],
})

export const PROGRESS_RING_TRACK = strokeDrawTrack('kui-progress-ring', '100')
export const GAUGE_SWEEP_TRACK = strokeDrawTrack('kui-gauge-sweep', '100')
export const DONUT_SWEEP_TRACK = strokeDrawTrack('kui-donut-sweep', '100')
/** A sparkline is longer than a ring; its normalized length falls back to 1000, not 100. */
export const SPARKLINE_DRAW_TRACK = strokeDrawTrack('kui-sparkline-draw', '1000')

/** `from` is the start scale of the bar; it had no knob before this parameter. */
export const METER_BAR_PARAMETERS = {
  from: { type: 'number', default: '0', cssProperty: '--kui-bar-from' },
} as const satisfies ParameterSchema

export const STROKE_SWEEP_DESCRIPTOR: PrimitiveDescriptor = {
  id: 'stroke-sweep',
  channels: [CHANNEL.stroke],
  parameters: {},
}

/** `transform-origin` is pinned on an unconditional rule in `numbers.css`, outside the keyframe. */
export const METER_BAR_DESCRIPTOR: PrimitiveDescriptor = {
  id: 'meter-bar',
  channels: [CHANNEL.scale, 'transform-origin'],
  parameters: METER_BAR_PARAMETERS,
}

export const METER_SEGMENTS_DESCRIPTOR: PrimitiveDescriptor = {
  id: 'meter-segments',
  channels: [CHANNEL.opacity],
  parameters: {},
}

export const METER_STARS_DESCRIPTOR: PrimitiveDescriptor = {
  id: 'meter-stars',
  channels: [CHANNEL.clip],
  parameters: {},
}

/**
 * Reads `--kui-gate-bar-from` first: `ready-gates.css` sets it to `1` while an `on:enter` bar
 * waits, so the paused first keyframe is not a zero-width box.
 */
export const PROGRESS_BAR_TRACK: TrackDescriptor = {
  id: 'kui-progress-bar',
  stops: [
    { at: 'from', declarations: [{ property: 'scale', values: [{ param: 'from' }, { literal: '1' }] }] },
    { at: 'to', declarations: [{ property: 'scale', values: [{ literal: '1' }, { literal: '1' }] }] },
  ],
}

export const PROGRESS_SEGMENTS_TRACK: TrackDescriptor = {
  id: 'kui-progress-segments',
  stops: [
    { at: 'from', declarations: [{ property: 'opacity', values: [{ literal: '0.18' }] }] },
    { at: 'to', declarations: [{ property: 'opacity', values: [{ literal: '1' }] }] },
  ],
}

/** Reveals left to right up to `--kui-fill`, a percentage the author sets from the rating. */
export const STAR_RATING_FILL_TRACK: TrackDescriptor = {
  id: 'kui-star-rating-fill',
  stops: [
    { at: 'from', declarations: [{ property: 'clip-path', values: [{ literal: 'inset(0 100% 0 0)' }] }] },
    {
      at: 'to',
      declarations: [
        { property: 'clip-path', values: [{ literal: 'inset(0 calc(100% - var(--kui-fill, 100%)) 0 0)' }] },
      ],
    },
  ],
}

/** Every meter track, rendered against the primitive that plays it. */
export const METER_TRACK_SETS: readonly TrackSet[] = [
  {
    primitive: STROKE_SWEEP_DESCRIPTOR,
    tracks: [PROGRESS_RING_TRACK, GAUGE_SWEEP_TRACK, DONUT_SWEEP_TRACK, SPARKLINE_DRAW_TRACK],
  },
  { primitive: METER_BAR_DESCRIPTOR, tracks: [PROGRESS_BAR_TRACK] },
  { primitive: METER_SEGMENTS_DESCRIPTOR, tracks: [PROGRESS_SEGMENTS_TRACK] },
  { primitive: METER_STARS_DESCRIPTOR, tracks: [STAR_RATING_FILL_TRACK] },
]

const meter = (name: string, primitive: PrimitiveDescriptor, track: TrackDescriptor, cloak = false): PresetDescriptor => ({
  name,
  primitive: primitive.id,
  track: track.id,
  ...(cloak ? { cloak } : {}),
})

/**
 * The seven meter names, in catalog order. `cloak` on `progress-bar`: its `from { scale: 0 1 }`
 * is a zero-width box while paused, so while it waits it occupies no layout space at all; cloak
 * keeps the pre-JS and post-JS "waiting" look the same either side of the `ready` gate.
 */
export const METER_PRESET_DESCRIPTORS: readonly PresetDescriptor[] = [
  meter('progress-ring', STROKE_SWEEP_DESCRIPTOR, PROGRESS_RING_TRACK, true),
  meter('gauge-sweep', STROKE_SWEEP_DESCRIPTOR, GAUGE_SWEEP_TRACK, true),
  meter('donut-sweep', STROKE_SWEEP_DESCRIPTOR, DONUT_SWEEP_TRACK, true),
  meter('sparkline-draw', STROKE_SWEEP_DESCRIPTOR, SPARKLINE_DRAW_TRACK, true),
  meter('progress-bar', METER_BAR_DESCRIPTOR, PROGRESS_BAR_TRACK, true),
  meter('progress-segments', METER_SEGMENTS_DESCRIPTOR, PROGRESS_SEGMENTS_TRACK),
  meter('star-rating-fill', METER_STARS_DESCRIPTOR, STAR_RATING_FILL_TRACK, true),
]
