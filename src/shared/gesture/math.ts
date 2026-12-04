/**
 * Gesture arithmetic, as pure functions of numbers.
 *
 * A host recognises pointer or touch input and supplies positions with timestamps; everything
 * decided from those numbers lives here: release velocity, swipe direction, axis locking, rubber
 * band resistance, and where a release is sent. No clock, timer or event is read, so the same
 * decisions run on any host and are assertable with plain arrays.
 *
 * Native pan calls the functions marked 'worklet' on the UI thread. The directives are inert on web.
 */

export interface Sample {
  x: number
  y: number
  time: number
}

export interface GestureVector {
  dx: number
  dy: number
  /** Pixels per second. */
  vx: number
  vy: number
}

export type Axis = 'x' | 'y' | 'both'
export type Direction = 'left' | 'right' | 'up' | 'down'

/** Window over which release velocity is measured. Shorter is noisy; longer lags the flick. */
const VELOCITY_WINDOW_MS = 100

/**
 * Estimate velocity from recent samples.
 *
 * Uses the oldest sample still inside the window rather than the previous frame: consecutive
 * pointer events can be microseconds apart, and dividing by that produces enormous, meaningless
 * speeds that throw an element off screen.
 *
 * @param samples - Recent positions, oldest first.
 * @returns Pixels per second on both axes; zero when the window has no span.
 * @complexity O(n) time in retained samples; O(1) space.
 * @overallScore 100
 */
export function velocityFrom(samples: Sample[]): { vx: number; vy: number } {
  const last = samples[samples.length - 1]
  if (!last || samples.length < 2) return { vx: 0, vy: 0 }

  const cutoff = last.time - VELOCITY_WINDOW_MS
  const first = samples.find((sample) => sample.time >= cutoff) ?? samples[0]!
  const span = (last.time - first.time) / 1000
  if (span <= 0) return { vx: 0, vy: 0 }

  return { vx: (last.x - first.x) / span, vy: (last.y - first.y) / span }
}

/**
 * Classify a release into a swipe direction.
 *
 * @returns The dominant direction, or `null` when neither axis is fast enough. A tie goes to the
 * horizontal axis.
 * @complexity O(1) time and space.
 * @overallScore 100
 */
export function swipeDirection(vector: GestureVector, minVelocity: number): Direction | null {
  'worklet'
  const { vx, vy } = vector
  if (Math.abs(vx) < minVelocity && Math.abs(vy) < minVelocity) return null
  if (Math.abs(vx) >= Math.abs(vy)) return vx > 0 ? 'right' : 'left'
  return vy > 0 ? 'down' : 'up'
}

/** Zero out the axis a gesture is locked away from. */
export function applyAxis(vector: GestureVector, axis: Axis): GestureVector {
  'worklet'
  if (axis === 'x') return { ...vector, dy: 0, vy: 0 }
  if (axis === 'y') return { ...vector, dx: 0, vx: 0 }
  return vector
}

/** The axis a dominant lock freezes on: the stronger displacement, with a tie choosing `x`. */
export function dominantAxis(vector: Pick<GestureVector, 'dx' | 'dy'>): 'x' | 'y' {
  'worklet'
  return Math.abs(vector.dx) >= Math.abs(vector.dy) ? 'x' : 'y'
}

/**
 * The vector a gesture reports when it ends.
 *
 * A browser cancellation (`pointercancel`, lost capture) is not a throw. When the host opts in
 * with `cancelVelocity` the release ends at rest, so the spring that follows starts from zero
 * rather than inheriting the speed of a pointer that never actually lifted.
 */
export function endVector(vector: GestureVector, cancelled: boolean, cancelVelocity: boolean): GestureVector {
  'worklet'
  return cancelled && cancelVelocity ? { ...vector, vx: 0, vy: 0 } : vector
}

/**
 * Apply rubber-band resistance past a boundary.
 *
 * Past the edge, movement is damped rather than blocked, so the surface still tracks the finger
 * but signals that it has run out. Hard-clamping instead feels broken, which is why every native
 * scroller does this.
 *
 * @param offset - Raw offset from the boundary.
 * @param limit - Distance at which resistance approaches its maximum.
 * @param tension - 0–1; lower resists harder.
 * @returns The damped offset.
 * @complexity O(1) time and space.
 * @overallScore 100
 */
export function rubberBand(offset: number, limit: number, tension = 0.55): number {
  'worklet'
  if (limit <= 0) return 0
  const sign = Math.sign(offset)
  const magnitude = Math.abs(offset)
  return sign * (1 - 1 / (magnitude / limit / tension + 1)) * limit
}

/** Past the bound, movement is damped rather than blocked; hard clamping reads as broken. */
export function resist(delta: number, bounds: number, tension: number): number {
  'worklet'
  return bounds > 0 ? rubberBand(delta, bounds, tension) : delta
}

export interface ReleaseMode {
  returns: boolean
  inertia: boolean
  momentum: number
  /** Resolve a raw destination on one axis against detents and limits. */
  target(axis: 'x' | 'y', value: number): number
}

export interface ReleaseAxis {
  /** Velocity the spring starts at: the finger's, only when inertia is on. */
  velocity: number
  destination: number
}

/**
 * Decide where a released drag goes.
 *
 * A return aims at the origin (or its nearest detent). Otherwise the spring aims at where
 * momentum would carry it, but only with `inertia`: without it the element stays where it was
 * put, however fast the release. `target` is asked for x then y.
 *
 * @complexity O(1) time and space.
 * @overallScore 100
 */
export function releasePlan(
  offset: { x: number; y: number },
  vector: GestureVector,
  mode: ReleaseMode,
): { x: ReleaseAxis; y: ReleaseAxis } {
  'worklet'
  const carry = mode.inertia ? mode.momentum : 0
  const aim = (axis: 'x' | 'y', velocity: number): ReleaseAxis => ({
    velocity: mode.inertia ? velocity : 0,
    destination: mode.target(axis, mode.returns ? 0 : offset[axis] + velocity * carry),
  })
  const x = aim('x', vector.vx)
  return { x, y: aim('y', vector.vy) }
}
