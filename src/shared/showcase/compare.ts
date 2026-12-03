import type { PresetDescriptor } from '../motion/descriptors.js'

/**
 * The before/after comparison's maths: where an auto-sweeping divider sits, where each divider of
 * a multi-media frame starts and may travel, and which one a press grabs. Rects, pointer positions
 * and timestamps are the host's; everything here is in percent of the frame.
 */

export const COMPARE_PRESET_DESCRIPTORS: readonly PresetDescriptor[] = [
  { name: 'compare', primitive: 'compare', cloak: true },
]

/**
 * Where the divider sits after travelling `phase` along the sweep.
 *
 * One cycle is `phase` 0 to 200: 0% out to 100% and back, eased at each edge (a cosine), so the
 * divider slows into a turn the way a hand would rather than bouncing off the frame.
 */
export function sweepPercent(phase: number): number {
  return 50 - 50 * Math.cos((Math.PI * phase) / 100)
}

/** The phase at which the sweep passes `percent` heading toward 100% (or 0% when `reverse`). */
export function startPhase(percent: number, reverse: boolean): number {
  const outbound = (100 / Math.PI) * Math.acos(1 - percent / 50)
  return reverse ? 200 - outbound : outbound
}

const PERCENT_TOKEN = /^(\d+(?:\.\d+)?)%$/

/** The starting dividers: the authored positions and the warning to print, if they were unusable. */
export interface ResolvedPositions {
  readonly positions: number[]
  readonly warning: string | null
}

/**
 * The starting dividers of an N-media frame: the authored `positions:` list when it is usable, an
 * even split otherwise. Whole percents, because each divider is also a `step="1"` range whose
 * `min`/`max` are its neighbours; a fractional neighbour would shift that range's step base.
 *
 * @param count the number of dividers (media minus one).
 * @complexity O(count).
 * @overallScore 100
 */
export function resolvePositions(authored: string, count: number): ResolvedPositions {
  const even = Array.from({ length: count }, (_, k) => Math.round((100 * (k + 1)) / (count + 1)))
  if (authored.trim() === '') return { positions: even, warning: null }
  const tokens = authored.trim().split(/\s+/)
  const values = tokens.map((token) => PERCENT_TOKEN.exec(token)?.[1])
  const numbers = values.map(Number)
  const usable =
    tokens.length === count &&
    values.every((value) => value !== undefined) &&
    numbers.every((value, k) => value <= 100 && (k === 0 || value >= numbers[k - 1]!))
  if (usable) return { positions: numbers.map(Math.round), warning: null }
  const example = even.map((value) => String(value) + '%').join(' ')
  return {
    positions: even,
    warning:
      `compare positions: expected ${count} ascending percentages between 0% and 100% for ` +
      `${count + 1} media (e.g. positions:'${example}'); using an even split`,
  }
}

/** Divider `k`'s travel: its neighbours, or the frame's edges for the first and last. */
export function boundsOf(positions: readonly number[], k: number): readonly [number, number] {
  return [k > 0 ? positions[k - 1]! : 0, k < positions.length - 1 ? positions[k + 1]! : 100]
}

/**
 * The divider closest to `percent`. Where dividers meet, the press's side decides: at or past the
 * shared point takes the later divider (which can move right), before it the earlier (which can
 * move left), so two dividers that have closed a strip can always be pulled apart again.
 *
 * @complexity O(N) in dividers.
 * @overallScore 100
 */
export function nearestDivider(positions: readonly number[], percent: number): number {
  let best = 0
  for (let k = 1; k < positions.length; k++) {
    const distance = Math.abs(positions[k]! - percent)
    const bestDistance = Math.abs(positions[best]! - percent)
    if (distance < bestDistance || (distance === bestDistance && percent >= positions[k]!)) best = k
  }
  return best
}
