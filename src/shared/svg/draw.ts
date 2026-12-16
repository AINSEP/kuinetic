import { CHANNEL } from '../types.js'
import type { ParameterSchema } from '../types.js'
import { METER_BAR_PARAMETERS, strokeDrawTrack } from '../motion/meters.js'
import { clamp01 } from '../scroll/progress.js'
import type { PresetDescriptor, PrimitiveDescriptor, TrackDescriptor, TrackSet } from '../motion/descriptors.js'

/**
 * SVG draws, fills and charts: the names that play `@keyframes` in `svg.css`, and the arithmetic
 * behind them. A stroke draw slides `stroke-dashoffset` from the shape's length to zero; the
 * length is an input (`getTotalLength`, a `pathLength` attribute and the DOM stay web). Chart
 * geometry is a function of a viewBox and a list of values. Morph, text-on-path and the icon
 * toggles are separate modules.
 */

const literal = (value: string) => ({ literal: value })

/** A draw plays on the shape's own stroke; `length` lets authors keep their own dash units. */
export const PATH_DRAW_DESCRIPTOR: PrimitiveDescriptor = {
  id: 'path-draw',
  channels: [CHANNEL.stroke],
  parameters: {
    length: { type: 'number', default: '100', cssProperty: '--kui-path-length', finite: true },
  } as const satisfies ParameterSchema,
}

/** A clip-path wipe over a shape that is already painted. */
export const SHAPE_FILL_DESCRIPTOR: PrimitiveDescriptor = {
  id: 'shape-fill',
  channels: [CHANNEL.clip],
  parameters: {
    outline: { type: 'keyword', default: 'false', keywords: ['true', 'false'], cssProperty: '' },
    toggle: { type: 'keyword', default: 'none', keywords: ['none', 'click'], cssProperty: '' },
  } as const satisfies ParameterSchema,
}

/** A bar scaling up off its baseline; `from` is its start scale. */
export const BAR_GROW_DESCRIPTOR: PrimitiveDescriptor = {
  id: 'bar-grow',
  channels: [CHANNEL.scale, 'transform-origin'],
  parameters: METER_BAR_PARAMETERS,
}

/** A mark assembling part by part. */
export const LOGO_ASSEMBLE_DESCRIPTOR: PrimitiveDescriptor = {
  id: 'logo-assemble',
  channels: [CHANNEL.opacity, CHANNEL.scale, CHANNEL.rotate],
  parameters: {},
}

/** One block each rather than one shared block: identical bodies today, free to diverge. */
export const DRAW_STROKE_TRACK = strokeDrawTrack('kui-draw-stroke', '100')
export const DRAW_SIGNATURE_TRACK = strokeDrawTrack('kui-draw-signature', '100')
export const DRAW_UNDERLINE_TRACK = strokeDrawTrack('kui-draw-underline', '100')
export const CHECKMARK_DRAW_TRACK = strokeDrawTrack('kui-checkmark-draw', '100')
export const CROSS_DRAW_TRACK = strokeDrawTrack('kui-cross-draw', '100')
export const CHART_LINE_DRAW_TRACK = strokeDrawTrack('kui-chart-line-draw', '100')

/** Travels the stroke colour rather than the dash; three stops, the middle one at 50%. */
export const GRADIENT_STROKE_TRACK: TrackDescriptor = {
  id: 'kui-gradient-stroke',
  stops: [
    { at: 'from', declarations: [{ property: 'stroke', values: [literal('var(--kui-stroke-from, currentColor)')] }] },
    { at: 50, declarations: [{ property: 'stroke', values: [literal('var(--kui-stroke-via, var(--accent, #d2691e))')] }] },
    { at: 'to', declarations: [{ property: 'stroke', values: [literal('var(--kui-stroke-to, currentColor)')] }] },
  ],
}

const bottomUpFill = (id: string): TrackDescriptor => ({
  id,
  stops: [
    { at: 'from', declarations: [{ property: 'clip-path', values: [literal('inset(100% 0 0 0)')] }] },
    { at: 'to', declarations: [{ property: 'clip-path', values: [literal('inset(0 0 0 0)')] }] },
  ],
})

export const HEART_FILL_TRACK = bottomUpFill('kui-heart-fill')
export const BOOKMARK_FILL_TRACK = bottomUpFill('kui-bookmark-fill')

/** An area chart wipes in along its own axis: left to right. */
export const CHART_AREA_FILL_TRACK: TrackDescriptor = {
  id: 'kui-chart-area-fill',
  stops: [
    { at: 'from', declarations: [{ property: 'clip-path', values: [literal('inset(0 100% 0 0)')] }] },
    { at: 'to', declarations: [{ property: 'clip-path', values: [literal('inset(0 0 0 0)')] }] },
  ],
}

/** Collapses the Y axis, so `from` sits in the second slot of `scale` (the gate reads first). */
export const CHART_BAR_GROW_TRACK: TrackDescriptor = {
  id: 'kui-chart-bar-grow',
  stops: [
    { at: 'from', declarations: [{ property: 'scale', values: [literal('1'), { param: 'from' }] }] },
    { at: 'to', declarations: [{ property: 'scale', values: [literal('1'), literal('1')] }] },
  ],
}

export const LOGO_BUILD_TRACK: TrackDescriptor = {
  id: 'kui-logo-build',
  stops: [
    {
      at: 'from',
      declarations: [
        { property: 'opacity', values: [literal('0')] },
        { property: 'scale', values: [literal('0.62')] },
        { property: 'rotate', values: [literal('-8deg')] },
      ],
    },
    {
      at: 'to',
      declarations: [
        { property: 'opacity', values: [literal('1')] },
        { property: 'scale', values: [literal('1')] },
        { property: 'rotate', values: [literal('0deg')] },
      ],
    },
  ],
}

export const SVG_DRAW_TRACK_SETS: readonly TrackSet[] = [
  {
    primitive: PATH_DRAW_DESCRIPTOR,
    tracks: [
      DRAW_STROKE_TRACK,
      DRAW_SIGNATURE_TRACK,
      DRAW_UNDERLINE_TRACK,
      CHECKMARK_DRAW_TRACK,
      CROSS_DRAW_TRACK,
      CHART_LINE_DRAW_TRACK,
      GRADIENT_STROKE_TRACK,
    ],
  },
  { primitive: SHAPE_FILL_DESCRIPTOR, tracks: [HEART_FILL_TRACK, BOOKMARK_FILL_TRACK, CHART_AREA_FILL_TRACK] },
  { primitive: BAR_GROW_DESCRIPTOR, tracks: [CHART_BAR_GROW_TRACK] },
  { primitive: LOGO_ASSEMBLE_DESCRIPTOR, tracks: [LOGO_BUILD_TRACK] },
]

const draw = (name: string, track: TrackDescriptor, params: Record<string, string>): PresetDescriptor => ({
  name,
  primitive: PATH_DRAW_DESCRIPTOR.id,
  track: track.id,
  params,
  cloak: true,
})

const fill = (name: string, track: TrackDescriptor, duration: string): PresetDescriptor => ({
  name,
  primitive: SHAPE_FILL_DESCRIPTOR.id,
  track: track.id,
  params: { duration },
  cloak: true,
})

/**
 * The draw, fill, chart and logo names, in catalog order. `gradient-stroke` is the one idle
 * (looping) draw and is not cloaked. Chart mounting (`generatedTargets`) is DOM work and web.
 */
export const SVG_DRAW_PRESET_DESCRIPTORS: readonly PresetDescriptor[] = [
  draw('draw-stroke', DRAW_STROKE_TRACK, { duration: '800ms', ease: 'ease-in-out' }),
  draw('draw-signature', DRAW_SIGNATURE_TRACK, { duration: '1600ms', ease: 'ease-in-out' }),
  draw('draw-underline', DRAW_UNDERLINE_TRACK, { duration: '420ms' }),
  draw('checkmark-draw', CHECKMARK_DRAW_TRACK, { duration: '320ms' }),
  draw('cross-draw', CROSS_DRAW_TRACK, { duration: '260ms' }),
  draw('chart-line-draw', CHART_LINE_DRAW_TRACK, { duration: '1200ms', ease: 'ease-in-out' }),
  {
    name: 'gradient-stroke',
    primitive: PATH_DRAW_DESCRIPTOR.id,
    track: GRADIENT_STROKE_TRACK.id,
    params: { duration: '2400ms', ease: 'ease-in-out' },
    phase: 'idle',
  },
  fill('heart-fill', HEART_FILL_TRACK, '420ms'),
  fill('bookmark-fill', BOOKMARK_FILL_TRACK, '360ms'),
  fill('chart-area-fill', CHART_AREA_FILL_TRACK, '900ms'),
  {
    name: 'chart-bar-grow',
    primitive: BAR_GROW_DESCRIPTOR.id,
    track: CHART_BAR_GROW_TRACK.id,
    params: { duration: '700ms', ease: 'back-out' },
    cloak: true,
  },
  {
    name: 'logo-build',
    primitive: LOGO_ASSEMBLE_DESCRIPTOR.id,
    track: LOGO_BUILD_TRACK.id,
    params: { duration: '520ms', ease: 'back-out' },
    cloak: true,
  },
]

/**
 * The length an author calibrated with a `pathLength` attribute: a finite number above zero, else
 * `undefined` (absent, blank, zero, negative and non-numeric all fall back to the shape's own).
 */
export function authoredPathLength(attribute: string | null): number | undefined {
  const length = Number(attribute)
  return Number.isFinite(length) && length > 0 ? length : undefined
}

/** The two values a dash draw sets: one dash as long as the shape, slid by `offset`. */
export interface DashState {
  readonly dasharray: number
  readonly dashoffset: number
}

/**
 * The dash at `progress` (0 hidden, 1 fully drawn, clamped) for a shape `length` long. A length
 * that is not a positive finite number has nothing to draw and gives an all-zero state.
 * `reverse` draws from the far end: the offset runs through negative values and is `0` (never
 * `-0`) once complete.
 */
export function dashAt(length: number, progress: number, reverse = false): DashState {
  'worklet'
  if (!Number.isFinite(length) || length <= 0) return { dasharray: 0, dashoffset: 0 }
  const remaining = length * (1 - clamp01(progress))
  return { dasharray: length, dashoffset: reverse && remaining !== 0 ? -remaining : remaining }
}

/** An SVG `viewBox`: origin and size. */
export interface ViewBox {
  readonly left: number
  readonly top: number
  readonly width: number
  readonly height: number
}

/** One datum placed on the chart: its centre `x`, top edge `y` and bar height `h`. */
export interface ChartPoint {
  readonly x: number
  readonly y: number
  readonly h: number
}

/** One bar as `<rect>` attributes. */
export interface ChartBar {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}

/** A plain decimal token (digits, sign, point, exponent letter); anything else is `NaN`. */
function chartNumber(value: string): number {
  const token = value.trim()
  return token && !/[^0-9eE.+-]/.test(token) ? Number(token) : NaN
}

/**
 * A `viewBox` attribute as four numbers separated by commas and/or whitespace. `undefined` unless
 * there are exactly four finite numbers with a positive width and height whose far edges are also
 * finite.
 */
export function parseViewBox(attribute: string): ViewBox | undefined {
  const box = attribute.split(',').flatMap((part) => part.trim().split(/\s+/)).map(chartNumber)
  const [left, top, width, height] = box as [number, number, number, number]
  const valid = box.length === 4 && width > 0 && height > 0 &&
    [...box, left + width, top + height].every(Number.isFinite)
  return valid ? { left, top, width, height } : undefined
}

/** A CSV of finite, nonnegative numbers; `undefined` if any entry is not one (an empty string too). */
export function parseChartValues(input: string): number[] | undefined {
  const values = input.split(',').map(chartNumber)
  return values.every((value) => Number.isFinite(value) && value >= 0) ? values : undefined
}

/**
 * Where each value lands: evenly spaced slots across the box, heights scaled so the largest value
 * fills 90% of the box height (all zero when every value is zero).
 */
export function chartPoints(box: ViewBox, values: readonly number[]): ChartPoint[] {
  const baseline = box.top + box.height
  const max = values.reduce((largest, value) => Math.max(largest, value), 0)
  const slot = box.width / values.length
  return values.map((value, i) => {
    const h = max === 0 ? 0 : Number(((value / max) * (box.height * 0.9)).toPrecision(15))
    return { x: box.left + (i + 0.5) * slot, y: baseline - h, h }
  })
}

/** Bars 70% of a slot wide, centred on each point and standing on the baseline. */
export function chartBars(box: ViewBox, points: readonly ChartPoint[]): ChartBar[] {
  const barWidth = (box.width / points.length) * 0.7
  return points.map(({ x, y, h }) => ({ x: x - barWidth / 2, y, width: barWidth, height: h }))
}

/** The line chart's `d`: `M` to the first point, `L` through the rest. */
export function chartLinePath(points: readonly ChartPoint[]): string {
  return points.map(({ x, y }, i) => `${i === 0 ? 'M' : 'L'}${x},${y}`).join(' ')
}

/** The area chart's `d`: the line, then down to the baseline and back to the start, closed. */
export function chartAreaPath(box: ViewBox, points: readonly ChartPoint[]): string {
  const baseline = box.top + box.height
  return `${chartLinePath(points)} L${points.at(-1)!.x},${baseline} L${points[0]!.x},${baseline} Z`
}
