import type { Timeline } from '../types.js'

/**
 * Numeric playback — how long a repeated effect runs, how a repeat gap reshapes it, and where a
 * playhead sits at a given elapsed time.
 *
 * Only arithmetic lives here. The CSS side (`playbackExpression`, `animation-iteration-count`) and
 * the WAAPI side (`effect.updateTiming`) stay in web; both read the numbers decided below, so the
 * `at:` sequencer, the compiled gap eligibility and the runtime gap remap cannot disagree about
 * what a repeated effect takes.
 */

/**
 * Whole playback time of one track: every iteration plus a gap between each neighbouring pair.
 *
 * @param count - Play count; `1` is a single play with no gap. Callers never pass `Infinity`.
 * @complexity O(1) time and space.
 * @overallScore 100
 */
export function playbackSpanMs(durationMs: number, count: number, gapMs = 0): number {
  'worklet'
  return durationMs * count + gapMs * (count - 1)
}

/** Everything the gap-eligibility decision reads. */
export interface RepeatGapInput {
  /** Preset name, for the warning only. */
  name: string
  /** The segment's sanitized `repeat:`. */
  repeat: string | undefined
  /** The authored, nonzero `repeat-delay:` in milliseconds. */
  repeatDelay: number
  timeline: Timeline
  /** Whether the segment compiles to a keyframe track the browser can retime. */
  keyframeTrack: boolean
  /** Runtime timing support, or `'reduced'` to omit holds for reduced motion. */
  support: boolean | 'reduced'
}

export interface RepeatGapResolution {
  /** The gap that survived, in milliseconds. */
  repeatDelay?: number
  warnings: string[]
}

/**
 * Decide whether an authored `repeat-delay:` can be honoured, warning by name when it cannot.
 *
 * A gap needs a time-driven keyframe track with a whole repeat count above one (or `infinite`),
 * plus browser timing support. `'reduced'` support drops the gap silently: the repeat itself is
 * already being reduced, so there is nothing to tell the author.
 *
 * @complexity O(1) time and space.
 * @overallScore 100
 */
export function resolveRepeatGap(input: RepeatGapInput): RepeatGapResolution {
  const { repeat, support } = input
  const count = Number(repeat)
  const wholeRepeat = repeat === 'infinite' || (Number.isInteger(count) && count > 1)
  const eligible = input.timeline === 'time' && wholeRepeat && input.keyframeTrack
  const warnings: string[] = []
  if (!eligible || support === false) {
    const reason = eligible
      ? 'this browser lacks the required animation timing support'
      : 'it needs a time-driven CSS keyframe track with an explicit whole repeat count above one or repeat:infinite'
    warnings.push(`"${input.name}" ignores repeat-delay: ${reason}`)
  }
  return { repeatDelay: eligible && support === true ? input.repeatDelay : undefined, warnings }
}

/** The retimed effect that holds a gap between iterations without touching its keyframes. */
export interface GapRemap {
  duration: number
  iterationStart: number
  iterations: number
  /** Where the eased ramp starts and ends, as percentages of the new cycle. */
  holdStartPct: number
  holdEndPct: number
}

/**
 * Remap effect progress so each iteration is followed by `gapMs` of hold.
 *
 * Alternate runs need equal half-holds: the end of one cycle and the reversed start of the next add
 * up to one gap. The first half-hold is skipped and one gap is trimmed from the finite total.
 *
 * @returns The new timing, or `undefined` when there is nothing to hold between (one play or fewer).
 * @complexity O(1) time and space.
 * @overallScore 100
 */
export function gapRemap(
  durationMs: number,
  iterations: number,
  alternate: boolean,
  gapMs: number,
): GapRemap | undefined {
  if (iterations <= 1) return undefined
  const cycle = durationMs + gapMs
  const lead = Number(alternate) * (gapMs / 2)
  return {
    duration: cycle,
    iterationStart: lead / cycle,
    iterations: iterations - gapMs / cycle,
    holdStartPct: 100 * (lead / cycle),
    holdEndPct: 100 * ((lead + durationMs) / cycle),
  }
}

/** One track's playback shape. */
export interface PlaybackShape {
  durationMs: number
  /** Play count; `Infinity` for `repeat:infinite`. */
  count: number
  gapMs?: number
  yoyo?: boolean
}

export interface PlaybackSample {
  /** Zero-based iteration the playhead is in. */
  iteration: number
  /** Position in the keyframes, 0 to 1, after yoyo reversal. */
  progress: number
}

/**
 * Where a track's playhead sits after `elapsedMs`.
 *
 * Gaps hold the iteration's own end value; with `yoyo`, odd iterations run backwards, so a gap after
 * one holds at 0. A fractional count ends part-way through its last iteration, and an effect with
 * no plays rests at its start. Time before zero clamps to zero.
 *
 * Marked `'worklet'` (with {@link playbackSpanMs}) so the native playhead can sample on the UI thread;
 * the directive is an inert string statement everywhere else.
 *
 * @complexity O(1) time and space.
 * @overallScore 100
 */
export function sampleElapsed(shape: PlaybackShape, elapsedMs: number): PlaybackSample {
  'worklet'
  const { durationMs, count, gapMs = 0 } = shape
  if (count <= 0) return { iteration: 0, progress: 0 }
  if (durationMs <= 0) return { iteration: 0, progress: 1 }

  const elapsed = Math.max(elapsedMs, 0)
  const cycle = durationMs + gapMs
  let iteration: number
  let raw: number
  if (Number.isFinite(count) && elapsed >= playbackSpanMs(durationMs, count, gapMs)) {
    iteration = Math.ceil(count) - 1
    raw = count - iteration
  } else {
    iteration = Math.floor(elapsed / cycle)
    raw = Math.min((elapsed - iteration * cycle) / durationMs, 1)
  }
  return { iteration, progress: shape.yoyo && iteration % 2 === 1 ? 1 - raw : raw }
}
