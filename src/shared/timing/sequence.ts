import { toMilliseconds } from '../js-params.js'
import { repeatCount } from '../repeat.js'

/**
 * The numeric half of `at:` sequencing: which timing value wins, which repeat a member plays, and
 * where an anchored segment lands in milliseconds. The grammar, the CSS expressions and the
 * warnings stay in `../sequence.ts`, which calls these.
 */

/**
 * Milliseconds from a CSS time, or `undefined` when it is not one.
 *
 * Distinct from `toMilliseconds`' own fallback parameter because the caller has to be able to tell
 * "unreadable" from "zero": defaulting an unparsable duration to `0` would stack the next effect
 * straight on top of this one, a plausible-looking wrong answer rather than a missing one.
 *
 * @complexity O(n) time in value length; O(1) space.
 * @overallScore 100
 */
export function timeMs(value: string): number | undefined {
  const ms = toMilliseconds(value, Number.NaN)
  return Number.isFinite(ms) ? ms : undefined
}

/** Whether a value is a time this module can do arithmetic with. */
export function isReadableTime(value: string): boolean {
  return timeMs(value) !== undefined
}

/**
 * What a timing custom property is expected to resolve to: the first *readable* candidate, given in
 * precedence order (authored key, preset override, primitive default).
 *
 * Readable rather than merely present, because that is what the cascade does: a value the validator
 * rejected never reaches the custom property, so CSS falls through to the next candidate and the
 * numeric mirror has to make the same choice.
 *
 * @complexity O(1) time and space — three short-string time matches.
 * @overallScore 100
 */
export function cascadeTime(candidates: readonly (string | undefined)[]): string | undefined {
  return candidates.find((value) => value !== undefined && isReadableTime(value))
}

/**
 * The repeat a segment plays for sequencing: its sanitized `repeat:`, or `infinite` for an ambient
 * (idle-phase) CSS keyframe track that never wrote one — those loop without being asked to.
 *
 * @complexity O(1) time and space.
 * @overallScore 100
 */
export function memberRepeat(
  repeat: string | undefined,
  cssKeyframes: boolean,
  idle: boolean,
): string | undefined {
  return repeat ?? (cssKeyframes && idle ? 'infinite' : undefined)
}

/**
 * Whether a segment's renderer can act on a computed delay: every CSS keyframe track, and a JS
 * primitive only when it declares a `delay` parameter.
 *
 * @complexity O(1) time and space.
 * @overallScore 100
 */
export function isPositionable(cssKeyframes: boolean, declaresDelay: boolean): boolean {
  return cssKeyframes || declaresDelay
}

/**
 * Where `at:after` lands: the end of the previous segment's *whole* playback, plus the signed
 * offset. That is every iteration and gap, not one pass — "after" means the end the visitor sees.
 * (`at:with` needs no helper: it is the anchor's own start plus the offset.)
 *
 * Never called for a previous segment with an infinite repeat: that has no end, and the caller
 * refuses it by name first.
 *
 * @param anchorMs - The previous segment's resolved start.
 * @param previous - Its readable per-iteration duration, repeat and gap.
 * @complexity O(1) time and space.
 * @overallScore 100
 */
export function endOfPlaybackMs(
  anchorMs: number,
  offsetMs: number,
  previous: { durationMs: number; repeat?: string; repeatDelay?: number },
): number {
  const count = repeatCount(previous.repeat) ?? 1
  // Summed left to right in the original order so floating-point results stay bit-identical.
  return anchorMs + previous.durationMs * count + (previous.repeatDelay ?? 0) * (count - 1) + offsetMs
}
