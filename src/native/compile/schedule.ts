import { derivePhase } from '../../shared/composition/decisions.js'
import { repeatCount } from '../../shared/repeat.js'
import { resolveSequence } from '../../shared/sequence.js'
import type { SequenceMember } from '../../shared/sequence.js'
import { playbackSpanMs } from '../../shared/timing/playback.js'
import { isPositionable, memberRepeat } from '../../shared/timing/sequence.js'
import type { EffectPhase, Timeline } from '../../shared/types.js'
import type { ResolvedEffect } from './resolve.js'

/** An effect with its place on the timeline. `endMs` is `null` for a loop with no end. */
export interface Scheduled {
  index: number
  effect: ResolvedEffect
  repeat: string | undefined
  startMs: number
  endMs: number | null
  phase: EffectPhase | undefined
}

function memberOf(effect: ResolvedEffect, repeat: string | undefined): SequenceMember {
  const { spec, primitive } = effect
  return {
    name: spec.name,
    primitiveId: primitive.id,
    at: spec.at,
    delay: spec.delay,
    duration: spec.duration,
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
): Scheduled[] {
  const entries = [...resolved]
  const repeats = entries.map(([, effect]) =>
    memberRepeat(effect.repeat, effect.keyframed, effect.preset?.phase === 'idle'))
  const members = entries.map(([, effect], i) => memberOf(effect, repeats[i]))
  const steps = resolveSequence(members, timeline, warn)
  return entries.map(([index, effect], i) => {
    const startMs = steps[i]!.delayMs
    const count = repeatCount(repeats[i]) ?? 1
    const span = Math.max(0, playbackSpanMs(effect.durationMs, count, effect.repeatDelayMs))
    return {
      index, effect, repeat: repeats[i], startMs,
      endMs: repeats[i] === 'infinite' ? null : startMs + span,
      phase: derivePhase({ repeat: repeats[i], declared: effect.preset?.phase }),
    }
  })
}
