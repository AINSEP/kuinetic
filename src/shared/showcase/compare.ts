import type { ParameterSchema } from '../types.js'
import { attributeChannel, SUBTREE_CHANNEL } from '../types.js'
import { widgetDescriptor } from './widget.js'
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
  'worklet'
  return 50 - 50 * Math.cos((Math.PI * phase) / 100)
}

/** The phase at which the sweep passes `percent` heading toward 100% (or 0% when `reverse`). */
export function startPhase(percent: number, reverse: boolean): number {
  'worklet'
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
  'worklet'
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
  'worklet'
  let best = 0
  for (let k = 1; k < positions.length; k++) {
    const distance = Math.abs(positions[k]! - percent)
    const bestDistance = Math.abs(positions[best]! - percent)
    if (distance < bestDistance || (distance === bestDistance && percent >= positions[k]!)) best = k
  }
  return best
}

const COMPARE_AXES = ['x', 'y'] as const

export const COMPARE_AXIS_ATTR = 'data-kui-compare-axis'

export const COMPARE_DIVIDERS_ATTR = 'data-kui-compare-dividers'

const compareParams: ParameterSchema = {
  position: {
    type: 'percentage',
    default: '50%',
    cssProperty: '--kui-compare',
  },
  /*
   * Where each divider of a three-or-more frame starts, as one quoted, space-separated list —
   * `positions:'20% 45% 80%'` — because a comma would start a new step, not a new value. Default
   * (empty) is an even split. `position:` stays the two-media spelling: it is a single percentage
   * and every existing page relies on it validating as one.
   */
  positions: { type: 'text', default: '', cssProperty: '--kui-compare-positions' },
  axis: {
    type: 'keyword',
    default: 'x',
    cssProperty: '--kui-compare-axis',
    keywords: [...COMPARE_AXES],
  },
  /*
   * The auto-drag, in `background-media`'s words (`src/effects/catalog/media.ts`): `always` starts
   * at load, `in-view` the first time the slider is on screen, `never` (default) not at all.
   *
   * Not `on:load` / `on:enter`, because the activation grammar already has a job here: it is what
   * *builds* the slider, and a widget accepts only `on:load` (`src/showcase/shared.ts`) so the
   * control exists before a keyboard user tabs to it. `on:enter` would defer the widget, not the
   * motion — so the motion's start is its own parameter.
   */
  autoplay: {
    type: 'keyword',
    default: 'never',
    cssProperty: '--kui-compare-autoplay',
    keywords: ['never', 'in-view', 'always'],
  },
  /** One edge-to-edge sweep. The positional spelling (`compare 4s`) means the same thing. */
  duration: { type: 'time', default: '3s', cssProperty: '--kui-compare-duration' },
  /** Head toward 0% first instead of 100%. */
  reverse: { type: 'keyword', default: 'false', cssProperty: '--kui-compare-reverse', keywords: ['true', 'false'] },
  /** Sweep back and forth until someone takes the handle, instead of one pass. */
  loop: { type: 'keyword', default: 'false', cssProperty: '--kui-compare-loop', keywords: ['true', 'false'] },
}

export const COMPARE_DESCRIPTOR = widgetDescriptor('compare', {
  // The layers it stacks and the range, handle and surface it appends; the axis and divider
  // markers it writes on the host. Not `clip`: its `clip-path` is on the after layer, never the
  // host, so a `wipe-up` revealing the whole slider is not a fight over one property.
  channels: [SUBTREE_CHANNEL, attributeChannel(COMPARE_AXIS_ATTR), attributeChannel(COMPARE_DIVIDERS_ATTR)],
  parameters: compareParams,
  perfClass: 'paint',
})
