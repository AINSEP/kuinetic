import { additiveResolution, claimsOverlap, findConflicts } from '../../shared/composition/channels.js'
import type { ChannelClaim } from '../../shared/composition/channels.js'
import { additivelyComposable, derivePhase, refusalWarning } from '../../shared/composition/decisions.js'
import { PRESSABLE_DESCRIPTOR } from '../../shared/gesture/descriptors.js'
import { isSafeCssValue } from '../../shared/params.js'
import { repeatCount } from '../../shared/repeat.js'
import { resolveSequence, startsAfter } from '../../shared/sequence.js'
import type { SequenceMember, SequenceStep } from '../../shared/sequence.js'
import { playbackSpanMs } from '../../shared/timing/playback.js'
import { isPositionable, memberRepeat } from '../../shared/timing/sequence.js'
import type { EffectPhase, Timeline } from '../../shared/types.js'
import type { ResolvedEffect } from './resolve.js'

/** An effect with its place on the timeline. `endMs` is `null` for a loop with no end. */
export interface Scheduled {
  index: number
  effect: ResolvedEffect
  /** What shared sequenced, kept as the window `startsAfter` reads. */
  member: SequenceMember
  step: SequenceStep
  repeat: string | undefined
  startMs: number
  endMs: number | null
  phase: EffectPhase | undefined
  composite?: 'add'
  dropped: boolean
}

function memberOf(effect: ResolvedEffect, repeat: string | undefined, duration: number | undefined): SequenceMember {
  const { spec, primitive } = effect
  const measured = (duration ?? (primitive.id === 'compare' ? effect.durationMs : undefined))
  const authoredDuration = measured === undefined ? spec.duration : `${measured}ms`
  return {
    name: spec.name,
    primitiveId: primitive.id,
    at: spec.at,
    delay: spec.delay,
    duration: primitive.id === PRESSABLE_DESCRIPTOR.id ? '0ms' : authoredDuration,
    cascadeDelay: effect.cascadeDelay,
    cascadeDuration: effect.cascadeDuration,
    repeat,
    repeatDelay: effect.repeatDelayMs || undefined,
    positionable: isPositionable(effect.keyframed, Object.hasOwn(primitive.parameters, 'delay')),
  }
}

/**
 * Sequence the full declaration through shared `resolveSequence` (`at:`, `with`/`after`, signed
 * offsets, repeat gaps), then give each step its absolute start and end.
 */
export function sequence(
  resolved: Map<number, ResolvedEffect>, timeline: Timeline, warn: (message: string) => void,
  durations?: readonly (number | null)[],
): Scheduled[] {
  const entries = [...resolved]
  const repeats = entries.map(([, effect]) =>
    memberRepeat(effect.repeat, effect.keyframed, effect.preset?.phase === 'idle'))
  const members = entries.map(([, effect], i) => memberOf(effect, repeats[i], durations?.[i] ?? undefined))
  const steps = resolveSequence(members, timeline, warn)
  return entries.map(([index, effect], i) => {
    const startMs = steps[i]!.delayMs
    const count = repeatCount(repeats[i]) ?? 1
    const duration = effect.primitive.id === PRESSABLE_DESCRIPTOR.id ? 0 : durations?.[i] ?? effect.durationMs
    const span = Math.max(0, playbackSpanMs(duration, count, effect.repeatDelayMs))
    return {
      index, effect, member: members[i]!, step: steps[i]!, repeat: repeats[i], startMs, dropped: false,
      endMs: repeats[i] === 'infinite' ? null : startMs + span,
      phase: derivePhase({ repeat: repeats[i], declared: effect.preset?.phase }),
    }
  })
}

/** A step's window for `startsAfter`: a keyframed step's own `cascade:` is its per-rank step, like the web's `trackCascadeStep`. */
function windowOf(step: Scheduled) {
  const cascade = step.effect.spec.hoists?.cascade
  return { step: step.step, member: step.member, stagger: step.effect.keyframed && cascade !== undefined && isSafeCssValue(cascade) ? cascade : undefined }
}

/**
 * Record which claims hand a channel over: the same rule as the web's `resolveHandoffs`. Two
 * keyframed steps sharing a channel hand off when shared's `startsAfter` says one starts no
 * earlier than the other ends, and shared's `follows` then exempts the pair from conflict.
 */
function recordHandoffs(steps: Paintable[], claims: ChannelClaim[]): void {
  steps.forEach((second, i) => {
    for (let j = 0; j < i; j++) {
      const first = steps[j]!
      const [a, b] = [claims[j]!, claims[i]!]
      if (!claimsOverlap(a, b)) continue
      if (!a.channels.some((channel) => b.channels.includes(channel))) continue
      const forward = handsOff(first, second)
      if (!forward && !handsOff(second, first)) continue
      const [before, after] = forward ? [a, b] : [b, a]
      after.follows ??= new Set()
      after.follows.add(before)
    }
  })
}

type Paintable = Scheduled & { channels: string[]; svgHandoff?: boolean }

function handsOff(earlier: Paintable, later: Paintable) {
  if (earlier.effect.keyframed && later.effect.keyframed) return startsAfter(windowOf(earlier), windowOf(later))
  // Bound SVG path and text paints select a single writer, so the compiled windows suffice.
  return earlier.svgHandoff && later.svgHandoff && earlier.endMs !== null && later.startMs >= earlier.endMs
}

/**
 * Check channel clashes the way the web does: handoffs, then `findConflicts`, then
 * `additiveResolution`, else the list is cut down to its first effect.
 */
export function compose(steps: Paintable[], timeline: Timeline, warn: (message: string) => void): Paintable[] {
  if (steps.length <= 1) return steps
  const claims: ChannelClaim[] = steps.map((step) => ({
    name: step.effect.spec.name,
    channels: step.channels,
    gate: step.effect.spec.gate,
    phase: step.phase,
    additive: additivelyComposable({
      renderer: step.effect.keyframed ? 'css-keyframes' : 'javascript',
      variantKeyframes: step.effect.tween !== undefined,
      channels: step.channels,
    }),
  }))
  if (timeline === 'time') recordHandoffs(steps, claims)
  const conflicts = findConflicts(claims)
  if (conflicts.length === 0) return steps
  const additive = additiveResolution(claims, conflicts)
  if (additive) return steps.map((step, i) => (additive.has(i) ? { ...step, composite: 'add' as const } : step))
  warn(refusalWarning(claims.map((c) => c.name), conflicts, [], 'Apply them to nested elements, or register a combined effect.'))
  return steps.map((step, i) => ({ ...step, dropped: i > 0 }))
}
