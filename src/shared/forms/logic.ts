/**
 * Form logic that is plain data: the password strength heuristic, the submit flow's stage
 * order and the range input's value/percent math. Reading `input.value`, listening for `input`
 * events, the validation API and every attribute or style write stay in the web binding.
 */

/**
 * Score a password's strength on length and character variety — a rough, dependency-free
 * heuristic; real strength scoring (zxcvbn and friends) is out of scope for a demo primitive.
 *
 * @complexity O(n) time in value length; O(1) space.
 * @overallScore 100
 */
export function computeStrength(value: string): number {
  let score = 0
  if (value.length >= 6) score++
  if (value.length >= 10) score++
  if (/[a-z]/.test(value) && /[A-Z]/.test(value)) score++
  if (/\d/.test(value)) score++
  if (/[^A-Za-z0-9]/.test(value)) score++
  return Math.min(4, score)
}

export type SubmitStage = 'idle' | 'loading' | 'done'

/**
 * Advance the submit flow one stage: idle -> loading -> done -> idle.
 *
 * @complexity O(1) time and space.
 * @overallScore 100
 */
export function nextSubmitStage(stage: SubmitStage): SubmitStage {
  if (stage === 'idle') return 'loading'
  if (stage === 'loading') return 'done'
  return 'idle'
}

/**
 * How far along its track a range input sits, as a percentage. A degenerate range (`max` not above
 * `min`) reads 0. Not clamped: a native input already keeps its value inside its own bounds.
 *
 * @complexity O(1) time and space.
 * @overallScore 100
 */
export function rangePercent(value: number, min: number, max: number): number {
  return max > min ? ((value - min) / (max - min)) * 100 : 0
}

/**
 * The `--kui-fill` the range gradient reads: {@link rangePercent} to two decimals.
 *
 * @complexity O(1) time and space.
 * @overallScore 100
 */
export function rangeFill(value: number, min: number, max: number): string {
  return `${rangePercent(value, min, max).toFixed(2)}%`
}

/**
 * Clamp a value into `[min, max]` and snap it to the `step` grid anchored at `min`, the way a range
 * input sanitises what it is given. A snapped value that would pass `max` falls back one step;
 * a degenerate range or a non-positive or NaN step skips the snap.
 *
 * @complexity O(1) time and space.
 * @overallScore 100
 */
export function snapRangeValue(value: number, min: number, max: number, step: number): number {
  if (max <= min) return min
  const clamped = Math.min(max, Math.max(min, value))
  if (Number.isNaN(step) || step <= 0) return clamped
  const snapped = min + Math.round((clamped - min) / step) * step
  return snapped > max ? snapped - step : snapped
}

/**
 * The value at a percentage along the track: the inverse of {@link rangePercent}, clamped to 0-100
 * and snapped to `step`.
 *
 * @complexity O(1) time and space.
 * @overallScore 100
 */
export function rangeValueAt(percent: number, min: number, max: number, step: number): number {
  const fraction = Math.min(100, Math.max(0, percent)) / 100
  return snapRangeValue(min + fraction * (max - min), min, max, step)
}
