/**
 * Carousel places and drag arithmetic: wrapping a place onto a ring, snapping a continuous position,
 * projecting a release, and the decay step of a finite coast. All over plain numbers; the host owns
 * pointers, frames and clocks.
 */

/** Seconds of coasting a release is projected forward. Longer overshoots; shorter feels braked. */
const MOMENTUM_SECONDS = 0.28

/** Places a single flick may carry, however hard it is thrown. */
const MAX_FLICK_PLACES = 4

/** Exponential decay rate of a coast, per second. */
const COAST_DECAY = 5

/** Longest frame a coast integrates, in milliseconds, so a stalled tab does not leap. */
const COAST_MAX_FRAME_MS = 32

/** Fastest a coast may start, in pixels per second. */
export const COAST_MAX_SPEED = 6000

/** Slowest a coast keeps moving, in pixels per second. */
export const COAST_MIN_SPEED = 8

/**
 * Where a release coasts to, before snapping: `velocity / travel * seconds` places, capped at
 * {@link MAX_FLICK_PLACES} either way so a hard flick stays legible.
 *
 * @complexity O(1) time and space.
 */
export function projectRelease(position: number, velocityPxPerSec: number, travelPx: number): number {
  if (travelPx <= 0) return position
  const places = (velocityPxPerSec / travelPx) * MOMENTUM_SECONDS
  const capped = Math.max(-MAX_FLICK_PLACES, Math.min(MAX_FLICK_PLACES, places))
  return position - capped
}

/**
 * The nearest whole place. `+ 0` normalises `Math.round(-0.4)`'s negative zero, which `Object.is`
 * and `JSON.stringify` treat as a different number.
 *
 * @complexity O(1) time and space.
 */
export function snapTo(projected: number): number {
  return Math.round(projected) + 0
}

/**
 * Bring a settled position onto `[0, total)`; `0` for an empty ring.
 *
 * @complexity O(1) time and space.
 */
export function wrapPlace(place: number, total: number): number {
  'worklet'
  return total > 0 ? ((place % total) + total) % total : 0
}

/**
 * The place equal to `place` modulo `total` that lies nearest `current`, so a jump takes the short
 * way round.
 *
 * @complexity O(1) time and space.
 */
export function nearestPlace(place: number, current: number, total: number): number {
  return place + Math.round((current - place) / total) * total
}

/**
 * Where the deck's continuous position rounds to, and how far past it the deck sits: the live
 * step wrapped into range, and the signed remainder in `[-0.5, 0.5)`.
 *
 * @complexity O(1) time and space.
 */
export function snapPosition(position: number, total: number): { step: number; drift: number } {
  'worklet'
  if (total <= 0) return { step: 0, drift: 0 }
  const nearest = Math.round(position)
  return { step: ((nearest % total) + total) % total, drift: position - nearest }
}

/** A horizontal drag of `dx` pixels from `from`; `sign` is which way the cards travel on screen. */
export function dragAcross(from: number, dx: number, sign: number, travelPx: number): number {
  return from - (sign * dx) / travelPx
}

/** A drum's vertical drag: dragging down advances the deck. */
export function dragDown(from: number, dy: number, travelPx: number): number {
  return from + dy / travelPx
}

/** A release that advances one place once the drag passed a quarter of a place, however fast. */
export function releaseAdvance(from: number, dx: number, travelPx: number): number {
  return snapTo(from) + Number(Math.abs(dx) >= travelPx / 4)
}

/**
 * One frame of a finite coast: how far it travels this frame and the speed it carries on with.
 * `elapsedMs` is clamped to `[0, 32]` so a stalled frame cannot throw the card.
 *
 * @complexity O(1) time and space.
 */
export function coastStep(speed: number, elapsedMs: number): { distance: number; speed: number } {
  const dt = Math.max(0, Math.min(COAST_MAX_FRAME_MS, elapsedMs)) / 1000
  return { distance: speed * (1 - Math.exp(-COAST_DECAY * dt)) / COAST_DECAY, speed: speed * Math.exp(-COAST_DECAY * dt) }
}

/** The speed a coast starts at, clamped to {@link COAST_MAX_SPEED} either way. */
export function clampCoastSpeed(velocity: number): number {
  return Math.max(-COAST_MAX_SPEED, Math.min(COAST_MAX_SPEED, velocity))
}
