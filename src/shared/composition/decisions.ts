import { additiveChannels, describeConflicts } from './channels.js'
import type { Conflict } from './channels.js'
import type { Channel, EffectPhase } from '../types.js'

/**
 * The host-free half of `compile.ts`'s composition planner: the yes/no decisions and the refusal
 * sentence, taken as plain data. Which entries exist, in what order they are resolved, sequenced
 * and partitioned by target stays in `compile.ts`; only what a single entry or a finished
 * diagnosis *is* lives here, so another renderer can word a refusal the same way.
 */

/** The facts about one entry that decide when it holds its channels. */
export interface PhaseFacts {
  /** The entry's `repeat`, already resolved. `'infinite'` promotes any preset to an idle loop. */
  repeat?: string
  /** The preset's own `phase` declaration, when it makes one. */
  declared?: EffectPhase
  /** Whether the preset emits CSS `transitions`, which is `state` by construction. */
  transitions?: boolean
}

/**
 * When one entry holds the channels it claims: an authored infinite repeat first, then the
 * preset's declaration, then `state` derived from transitions, else unknown (`undefined`, which
 * collides with everything).
 *
 * @complexity O(1) time and space.
 * @overallScore 100
 */
export function derivePhase(facts: PhaseFacts): EffectPhase | undefined {
  if (facts.repeat === 'infinite') return 'idle'
  if (facts.declared) return facts.declared
  if (facts.transitions) return 'state'
  return undefined
}

/** The facts about one entry that decide whether its track can carry `animation-composition: add`. */
export interface AdditiveFacts {
  /** The primitive's renderer name; only `css-keyframes` produces an animation track. */
  renderer: string
  /** Whether a variant supplies its own keyframe blocks, so one block no longer writes every channel. */
  variantKeyframes: boolean
  channels: readonly Channel[]
}

/**
 * Whether an entry's tracks could be made additive without lying about what they animate: it must
 * render through CSS keyframes, compile exactly one block, and claim only additive channels.
 *
 * @complexity O(c) time in the channel count; O(1) space.
 * @overallScore 100
 */
export function additivelyComposable(facts: AdditiveFacts): boolean {
  if (facts.renderer !== 'css-keyframes') return false
  if (facts.variantKeyframes) return false
  return additiveChannels(facts.channels)
}

/** Identifies a composition refusal among the compiled plan's warnings. */
export const REFUSAL_PREFIX = 'cannot compose:'

/**
 * The `cannot compose:` warning for a list that is cut down to its first effect.
 *
 * Names what was dropped as well as what clashed, and joins the channel diagnosis with any
 * delivery clobbers in one sentence, because the list is cut down once and the author is owed
 * every reason together.
 *
 * @param names - Effect names in list order; the first is the one that survives.
 * @param remedy - The trailing advice, already worded (combo suggestion or nesting hint).
 * @complexity O(n) time in names and diagnoses; O(n) space.
 * @overallScore 100
 */
export function refusalWarning(
  names: readonly string[], conflicts: Conflict[], clobbers: readonly string[], remedy: string,
): string {
  const dropped = names.slice(1).map((name) => `"${name}"`)
  const loss = `Dropped ${dropped.join(', ')} — only "${names[0]!}" will run.`
  const diagnosis = [describeConflicts(conflicts), ...clobbers].filter(Boolean)
  return `${REFUSAL_PREFIX} ${diagnosis.join('; ')}. ${loss} ${remedy}`
}
