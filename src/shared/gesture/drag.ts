/**
 * Draggable limits, detents and wrapping, as arithmetic over numbers the host measured.
 *
 * The web reads `getBoundingClientRect` and client sizes; a native host reads its own layout and
 * passes the same shape. Ranges are offsets of the dragged element's translation, so a resize
 * re-measures and the host re-aims the release from the new range.
 *
 * Native pan calls the functions marked 'worklet' on the UI thread. The directives are inert on web.
 */

import { rubberBand } from './math.js'

export type DragAxis = 'x' | 'y'
export interface DragPoint {
  x: number
  y: number
}
export type DragRange = Record<DragAxis, [number, number]>

export const unboundedRange = (): DragRange => ({ x: [-Infinity, Infinity], y: [-Infinity, Infinity] })

export function clampTo(value: number, range: readonly [number, number]): number {
  'worklet'
  return Math.max(range[0], Math.min(range[1], value))
}

/** The stop closest to `value`. A tie keeps the earlier-listed stop; no stops returns `value`. */
export function nearestStop(stops: number[], value: number): number {
  'worklet'
  return stops.reduce((best, stop) => {
    return Math.abs(stop - value) < Math.abs(best - value) ? stop : best
  }, stops[0] ?? value)
}

/** Space-separated pixel stops. `valid` is false when any entry is not a finite number. */
export function parseDetents(text: string): { stops: number[]; valid: boolean } {
  const stops = text.trim().split(/\s+/).filter(Boolean).map(Number)
  return { stops, valid: stops.every(Number.isFinite) }
}

/**
 * Wrap periods from `"320"` or `"320 240"`; one value serves both axes.
 *
 * Empty text is valid and disables wrapping. Anything else that is not one or two positive finite
 * numbers is invalid and also disables it, so the host can warn once.
 */
export function parsePeriods(value: string): { periods: DragPoint; valid: boolean } {
  if (!value) return { periods: { x: 0, y: 0 }, valid: true }
  const parts = value.trim().split(/\s+/).map(Number)
  if (parts.length > 2 || parts.some((part) => !Number.isFinite(part) || part <= 0)) {
    return { periods: { x: 0, y: 0 }, valid: false }
  }
  return { periods: { x: parts[0]!, y: parts[1] ?? parts[0]! }, valid: true }
}

export interface LimitMeasure {
  /** The limit box's border box, in viewport pixels. */
  outer: { left: number; top: number; width: number; height: number }
  /** The dragged element's border box, in viewport pixels. */
  host: { left: number; top: number; right: number; bottom: number }
  /** The limit box's layout metrics, unscaled. */
  box: {
    offsetWidth: number
    offsetHeight: number
    clientLeft: number
    clientTop: number
    clientWidth: number
    clientHeight: number
  }
  /** What the element is displaying now; the range is relative to its rest position. */
  displayed: DragPoint
}

/**
 * How many viewport pixels one local pixel spans: a rendered box size over its layout size.
 *
 * A drag range is spent as a local `translate`, while `getBoundingClientRect` reports transformed
 * pixels, so any CSS scale on the box or an ancestor has to be divided out. A zero (or missing)
 * layout size counts as unscaled.
 */
export function layoutScale(rendered: number, layout: number): number {
  return (layout > 0 ? rendered / layout : 1) || 1
}

/**
 * Where the element's translation may go to stay inside a limit box.
 *
 * Divides out any CSS scale on the box (a zero layout size counts as unscaled), and sorts each
 * axis so a host larger than its box still gets an ordered range. A locked-away axis keeps the
 * range it had.
 */
export function measureRange(measure: LimitMeasure, current: DragRange, axis: string): DragRange {
  const { outer, host, box, displayed } = measure
  const scale = layoutScale(outer.width, box.offsetWidth)
  const scaleY = layoutScale(outer.height, box.offsetHeight)
  const left = outer.left + box.clientLeft * scale
  const top = outer.top + box.clientTop * scaleY
  const x: [number, number] = [
    (left - host.left) / scale + displayed.x,
    (left + box.clientWidth * scale - host.right) / scale + displayed.x,
  ]
  const y: [number, number] = [
    (top - host.top) / scaleY + displayed.y,
    (top + box.clientHeight * scaleY - host.bottom) / scaleY + displayed.y,
  ]
  x.sort((a, b) => a - b)
  y.sort((a, b) => a - b)
  return { x: axis === 'y' ? current.x : x, y: axis === 'x' ? current.y : y }
}

export interface ProjectOptions {
  /** Present when the drag is limited: past the range the value is rubber-banded. */
  limits?: { range: readonly [number, number]; reach: number; resistance: number }
  /** Wrap period in pixels; zero leaves the value alone. */
  period: number
}

/** What a raw offset displays as: held inside its limits with resistance, or wrapped. */
export function project(value: number, options: ProjectOptions): number {
  'worklet'
  if (options.limits) {
    const { range, reach, resistance } = options.limits
    const boundary = clampTo(value, range)
    return boundary + rubberBand(value - boundary, reach, resistance)
  }
  const { period } = options
  return period > 0 ? ((value % period) + period) % period : value
}
