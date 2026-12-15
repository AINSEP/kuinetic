/**
 * Cadence and auto-motion rules as numbers and booleans: the period floor, how far a frame spins,
 * whether a motion is allowed to run, and what one `every:` tick does.
 *
 * Hosts supply the facts (measured visibility, pause reasons, each member's lifecycle status and
 * finite-work completion) and carry out the answer; timers, observers and `replay` stay in web.
 */

/**
 * The shortest period a cadence, autoplay or spin runs at, in milliseconds.
 *
 * Faster than this stops reading as a demonstration and starts reading as a flicker, and for a
 * carousel it is faster than a person can follow. Clamped with a warning rather than refused.
 */
export const MIN_PERIOD_MS = 2000

/**
 * The longest frame a spin integrates over, in milliseconds. A dropped frame or a debugger pause
 * otherwise arrives as one enormous `dt` and the ring leaps.
 */
export const MAX_FRAME_MS = 100

/**
 * An authored signed period, floored to {@link MIN_PERIOD_MS} in magnitude.
 *
 * `0` (or a non-finite value) means off and stays `0`; the sign is the direction and survives the
 * floor.
 *
 * @complexity O(1) time and space.
 * @overallScore 100
 */
export function clampPeriod(ms: number, minimumMs = MIN_PERIOD_MS): number {
  if (!Number.isFinite(ms) || ms === 0) return 0
  return Math.sign(ms) * Math.max(minimumMs, Math.abs(ms))
}

/**
 * How far one frame advances a spin, in whole cycles. Expressed in cycles rather than places so a
 * `spin:40s` ring stays a 40-second ring whatever its slide count.
 *
 * @param dtMs - Milliseconds since the previous frame, before capping.
 * @param periodMs - Signed milliseconds per cycle; non-zero.
 * @complexity O(1) time and space.
 * @overallScore 100
 */
export function cyclesFor(dtMs: number, periodMs: number): number {
  return Math.min(Math.max(dtMs, 0), MAX_FRAME_MS) / periodMs
}

/**
 * The cycles to advance on a frame. The first frame after a start or a resume (`lastFrameAt` is
 * `null`) only records the clock: integrating from the last frame before a pause would move the
 * deck by however long it was paused for.
 *
 * @complexity O(1) time and space.
 * @overallScore 100
 */
export function spinAdvance(lastFrameAt: number | null, now: number, periodMs: number): number {
  return lastFrameAt === null ? 0 : cyclesFor(now - lastFrameAt, periodMs)
}

/**
 * Read an `every:` value into milliseconds; `NaN` when it is not an `s`/`ms` time.
 *
 * @complexity O(n) time in the token length; O(1) space.
 * @overallScore 100
 */
export function everyToMs(every: string): number {
  const token = every.trim()
  const milliseconds = token.endsWith('ms')
  if (!milliseconds && !token.endsWith('s')) return Number.NaN
  const value = Number(token.slice(0, milliseconds ? -2 : -1))
  return value * (milliseconds ? 1 : 1000)
}

/** Every reason a timed motion holds still. A host reports each as a boolean. */
export interface MotionPauses {
  /** The author's pause control (or reduced motion, which starts paused). */
  userPaused: boolean
  hovered: boolean
  focused: boolean
  /** Whether the element is on screen; offscreen is a pause. */
  onscreen: boolean
  gesture: boolean
  held: boolean
  viewing: boolean
  scopePaused: boolean
  /** The tab is hidden. */
  hidden: boolean
}

/**
 * Whether a motion may run: none of its pause reasons holds. Pause and resume are this flipping;
 * each reason lifts independently, so one control never lifts another's pause.
 *
 * @complexity O(1) time and space.
 * @overallScore 100
 */
export function motionActive(pauses: MotionPauses): boolean {
  return (
    !pauses.userPaused &&
    !pauses.hovered &&
    !pauses.focused &&
    pauses.onscreen &&
    !pauses.gesture &&
    !pauses.held &&
    !pauses.viewing &&
    !pauses.scopePaused &&
    !pauses.hidden
  )
}

/** One member of a cadence's group (the host element or a derived `target:` match). */
export interface CadenceMember {
  /** Lifecycle status, or `undefined` when the member has no installed state. */
  status: string | undefined
  /**
   * Finite work: `true` when it has finished, `false` while it still runs, `undefined` when this
   * member has none (a looping or untimed declaration).
   */
  done?: boolean
}

/** What one `every:` tick should do. */
export type CadenceAction = 'activate' | 'cycle' | 'replay' | 'skip'

/**
 * Whether every member is idle with at least one piece of finite work finished. A member still
 * `ready` or `pending`, or with finite work still running, vetoes a replay; a `failed` member is
 * ignored. A declaration with no finite work never replays (it already loops).
 *
 * @complexity O(m) time in members; O(1) space.
 * @overallScore 100
 */
function replayReady(members: readonly CadenceMember[]): boolean {
  let hasFiniteWork = false
  for (const member of members) {
    if (member.status === undefined || member.status === 'ready' || member.status === 'pending') return false
    if (member.status === 'failed') continue
    if (member.done === false) return false
    hasFiniteWork ||= member.done === true
  }
  return hasFiniteWork
}

/**
 * One `every:` step, in order, and exactly one of them:
 *
 * 1. never activated (`ready`) -> `activate`; a tick never both activates and cycles.
 * 2. no state, `pending` or `failed` -> `skip`; nothing is installed to step.
 * 3. the host group has cycle hooks -> `cycle`; replaying would reset the state being shown.
 * 4. every member idle with finite work done -> `replay`; a busy tick (finite work running, not
 *    started, or none) -> `skip`, so work is never replayed over itself.
 *
 * @param hostStatus - The host element's lifecycle status.
 * @param hasCycleHooks - Whether the host group composes a primitive with a cycle hook.
 * @param members - The host followed by its derived members.
 * @complexity O(m) time in members; O(1) space.
 * @overallScore 100
 */
export function cadenceAction(
  hostStatus: string | undefined,
  hasCycleHooks: boolean,
  members: readonly CadenceMember[],
): CadenceAction {
  if (hostStatus === 'ready') return 'activate'
  if (hostStatus === undefined || hostStatus === 'pending' || hostStatus === 'failed') return 'skip'
  if (hasCycleHooks) return 'cycle'
  return replayReady(members) ? 'replay' : 'skip'
}
