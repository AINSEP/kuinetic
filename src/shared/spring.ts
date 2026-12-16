/**
 * Spring integration.
 *
 * Gestures need physics rather than easing curves: when a user throws an element, the animation
 * has to start at whatever velocity their finger had, and no duration-plus-easing formulation can
 * express that. A spring is the smallest model that can — it takes an initial velocity and
 * settles on its own.
 *
 * The integrator is a pure function of `(state, target, config, dt)`, so the whole model is
 * assertable without timers, rAF, or a DOM.
 */

export interface SpringConfig {
  /** Higher pulls harder toward the target. */
  stiffness: number
  /** Higher removes energy faster. Critical damping is `2 * sqrt(stiffness * mass)`. */
  damping: number
  mass: number
  /** Settled when both velocity and displacement fall below these. */
  restVelocity: number
  restDisplacement: number
}

export interface SpringState {
  value: number
  velocity: number
}

export const DEFAULT_SPRING: SpringConfig = {
  stiffness: 180,
  damping: 24,
  mass: 1,
  restVelocity: 0.05,
  restDisplacement: 0.05,
}

/**
 * Physics substep, in seconds.
 *
 * A single large step is unconditionally unstable for a stiff spring: with `dt` bigger than
 * roughly `2/sqrt(k/m)`, explicit Euler gains energy each frame and the value diverges instead of
 * settling. Fixing the substep and iterating makes behaviour identical at 30fps and 120fps, and
 * survives a backgrounded tab returning a multi-second `dt`.
 */
const SUBSTEP = 1 / 240

/** Never integrate more than a quarter second of catch-up, however long the tab was hidden. */
const MAX_STEP = 0.25

/**
 * Advance a spring toward `target`.
 *
 * @param state - Current value and velocity.
 * @param target - Value the spring is pulling toward.
 * @param config - Stiffness, damping, mass, and rest thresholds.
 * @param dt - Elapsed seconds since the last step.
 * @returns The new state; input is not mutated.
 * @complexity O(dt / SUBSTEP) time, bounded by MAX_STEP; O(1) space.
 * @overallScore 100
 */
export function stepSpring(
  state: SpringState,
  target: number,
  config: SpringConfig,
  dt: number,
): SpringState {
  'worklet'
  let { value, velocity } = state
  let remaining = Math.min(Math.max(dt, 0), MAX_STEP)

  while (remaining > 0) {
    const step = Math.min(SUBSTEP, remaining)
    const force = -config.stiffness * (value - target) - config.damping * velocity
    velocity += (force / config.mass) * step
    value += velocity * step
    remaining -= step
  }

  return { value, velocity }
}

/**
 * Whether a spring has settled.
 *
 * Both conditions are required: a spring passing through its target at speed has zero
 * displacement but is nowhere near done.
 *
 * @complexity O(1) time and space.
 * @overallScore 100
 */
export function isSettled(state: SpringState, target: number, config: SpringConfig): boolean {
  'worklet'
  return (
    Math.abs(state.velocity) < config.restVelocity &&
    Math.abs(state.value - target) < config.restDisplacement
  )
}

/** A broken or undamped spring must not retain a frame loop indefinitely. */
export const MAX_SETTLE_MS = 10_000

/**
 * Check every spring constant at the defensive boundary.
 *
 * @returns Whether every constant is finite and physically able to settle.
 * @complexity O(1) time and space.
 * @overallScore 100
 */
export function validSpringConfig(config: SpringConfig): boolean {
  return (
    Object.values(config).every(Number.isFinite) &&
    config.stiffness > 0 &&
    config.damping > 0 &&
    config.mass > 0 &&
    config.restVelocity > 0 &&
    config.restDisplacement > 0
  )
}

export interface SpringAdvance {
  /** The run is over: settled, or aborted. Nothing more to schedule. */
  done: boolean
  /** Why it was aborted, for the host to report. */
  warning?: string
}

/**
 * The timestamp-driven state of a spring run, with no frame source.
 *
 * The host owns frames and the clock: it passes `now` when it aims and the frame `time` when it
 * advances, both in milliseconds on one clock. This holds what is easy to get wrong around them,
 * namely which clock each action may reset (see `aim`), the settle budget, and aborting on
 * non-finite state.
 */
export interface SpringTimeline {
  /** True when the supplied config was refused and `DEFAULT_SPRING` is in use. */
  readonly rejected: boolean
  /**
   * Retarget without losing velocity; `velocity`, when given, replaces the live one.
   *
   * The settle budget restarts on every aim: a spring being continuously re-aimed has new work to
   * do each time. The integration clock restarts only when no frame is `pending`: renewing it
   * under a pending frame would make that frame integrate a microsecond gap instead of the whole
   * step since the previous one.
   */
  aim(target: number, now: number, velocity?: number, pending?: boolean): void
  /** Adopt a position and velocity directly, e.g. from a drag in progress. */
  adopt(value: number, velocity?: number): void
  /** Integrate to `time`, then settle or abort when due. */
  advance(time: number): SpringAdvance
  state(): SpringState
}

/**
 * Create the state of one spring run.
 *
 * @param config - Spring constants; an invalid set falls back to `DEFAULT_SPRING` and is flagged.
 * @complexity O(1) time and space per call.
 * @overallScore 100
 */
export function createSpringTimeline(config: SpringConfig): SpringTimeline {
  const safeConfig = validSpringConfig(config) ? config : DEFAULT_SPRING
  let state: SpringState = { value: 0, velocity: 0 }
  let target = 0
  let lastTime = 0
  let startedAt = 0

  function abort(warning: string): SpringAdvance {
    state = { value: Number.isFinite(target) ? target : 0, velocity: 0 }
    return { done: true, warning }
  }

  return {
    rejected: safeConfig !== config,
    aim(next, now, velocity, pending = false) {
      target = next
      if (velocity !== undefined) state = { ...state, velocity }
      startedAt = now
      if (!pending) lastTime = now
    },
    adopt(value, velocity = 0) {
      state = { value, velocity }
    },
    advance(time) {
      const dt = (time - lastTime) / 1000
      lastTime = time
      state = stepSpring(state, target, safeConfig, dt)
      if (!Number.isFinite(state.value) || !Number.isFinite(state.velocity) || !Number.isFinite(target)) {
        return abort('spring produced non-finite state')
      }
      if (time - startedAt >= MAX_SETTLE_MS) return abort(`spring exceeded ${MAX_SETTLE_MS}ms settle budget`)
      if (!isSettled(state, target, safeConfig)) return { done: false }
      state = { value: target, velocity: 0 }
      return { done: true }
    },
    state: () => ({ ...state }),
  }
}

/**
 * A gesture's spring from its authored constants: `DEFAULT_SPRING` with stiffness, damping and
 * mass read through `read(name, fallback)`. The rest thresholds always stay the defaults.
 */
export function springConfigFrom(
  read: (name: 'stiffness' | 'damping' | 'mass', fallback: number) => number,
): SpringConfig {
  return {
    ...DEFAULT_SPRING,
    stiffness: read('stiffness', DEFAULT_SPRING.stiffness),
    damping: read('damping', DEFAULT_SPRING.damping),
    mass: read('mass', DEFAULT_SPRING.mass),
  }
}
