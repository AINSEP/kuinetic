import type { PointerRect } from './magnetic.js'

interface Point {
  x: number
  y: number
}

/** How far a scrollable host has scrolled and how thick its border is, as measured by the host. */
export interface HostOffsets {
  scrollLeft: number
  scrollTop: number
  clientLeft: number
  clientTop: number
}

/**
 * A viewport pointer position in a host's own content space, so trail images land where the
 * pointer is even when the host is scrolled or bordered.
 *
 * @complexity O(1) time and space.
 * @overallScore 100
 */
export function hostLocalPoint(client: Point, rect: PointerRect, host: HostOffsets): Point {
  'worklet'
  return {
    x: client.x - rect.left + host.scrollLeft - host.clientLeft,
    y: client.y - rect.top + host.scrollTop - host.clientTop,
  }
}

/**
 * Where a cursor dot springs to: the pointer, or the centre of the matched rect when snapping.
 *
 * @complexity O(1) time and space.
 * @overallScore 100
 */
export function cursorDotTarget(pointer: Point, rect: PointerRect | undefined, snapToCenter: boolean): Point {
  'worklet'
  if (!rect || !snapToCenter) return { x: pointer.x, y: pointer.y }
  return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }
}

/** The most points one move may emit, so a fast flick cannot flood the trail pool. */
const MAX_PER_MOVE = 4

/** Advance one distance sample, carrying unused spacing between events. */
export function sampleDistanceMove(previous: Point | undefined, point: Point, remainder: number,
  sample: { spacing: number; emit: (point: Point) => void }): number {
  'worklet'
  if (!previous) {
    sample.emit(point)
    return 0
  }
  const { spacing, emit } = sample
  const dx = point.x - previous.x
  const dy = point.y - previous.y
  const distance = Math.hypot(dx, dy)
  const count = Math.min(MAX_PER_MOVE, Math.floor((distance + remainder) / spacing))
  for (let i = 0; i < count; i++) {
    const fraction = (spacing - remainder + i * spacing) / distance
    emit({ x: previous.x + dx * fraction, y: previous.y + dy * fraction })
  }
  return (remainder + distance) % spacing
}

/** Distance-spaced trail sampler for hosts that keep their state in a closure. */
export function distanceSampler(spacing: number, emit: (point: Point) => void) {
  let previous: Point | undefined
  let remainder = 0
  const sample = { spacing, emit }
  return {
    reset() { previous = undefined; remainder = 0 },
    move(point: Point) {
      remainder = sampleDistanceMove(previous, point, remainder, sample)
      previous = point
    },
  }
}
