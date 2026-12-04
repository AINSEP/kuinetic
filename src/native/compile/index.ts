import type { ParsedValue, ReducedMotionPolicy, Timeline } from '../../shared/types.js'
import { loopPolicy, resolvedPolicy, strictestPolicy } from '../../shared/reduced-motion.js'
import { unsupported } from './capabilities.js'
import { styleTrackOf } from './styles.js'
import { resolveEffects } from './resolve.js'
import { compose, sequence } from './schedule.js'
import type { Scheduled } from './schedule.js'
import type { CompiledDeclaration, CompiledStep } from './types.js'

export type { CompiledDeclaration } from './types.js'
export { NATIVE_CHANNELS } from './capabilities.js'

/** The tracks' plain-data summary: which properties each writes and which ends it leaves open. */
function describeTracks({ tracks }: Scheduled['effect']): CompiledStep['tracks'] {
  return tracks.map((track) => {
    const ends = new Set(track.stops.flatMap((stop) => (Array.isArray(stop.at) ? stop.at : [stop.at])))
    return {
      id: track.id,
      properties: [...new Set(track.stops.flatMap((stop) => stop.declarations.map((d) => d.property)))],
      from: ends.has('from') || ends.has(0) ? 'declared' : 'omitted',
      to: ends.has('to') || ends.has(100) ? 'declared' : 'omitted',
    }
  })
}

/** Why native cannot run an effect: a channel with no mapping is reported once, by the channel; value problems only after that passes. */
function refusals(effect: Scheduled['effect'], styleProblems: string[]): string[] {
  const blocked = unsupported(effect)
  return blocked.length > 0 ? blocked : styleProblems
}

/**
 * Bind targets, after resolve, sequence and compose. Every supported step lands on the host today;
 * keyed parts add their own bindings here later.
 */
function bind(steps: CompiledStep[]): CompiledStep[] {
  return steps.map((step) => (step.support === 'supported' ? { ...step, target: { kind: 'host' } } : step))
}

/**
 * Compile a parsed declaration: resolve each spec through the shared catalogs, sequence the whole
 * declaration, check channel claims, classify native support, then bind targets. Pure and
 * serializable. Unknown effects are skipped; `diagnose` already reports them.
 */
export function compileDeclaration(parsed: ParsedValue): CompiledDeclaration {
  const diagnostics: string[] = []
  const warn = (message: string) => diagnostics.push(message)
  const timeline = (parsed.timeline ?? 'time') as Timeline

  const scheduled = compose(sequence(resolveEffects(parsed.specs, timeline, warn), timeline, warn), timeline, warn)
  const steps = bind(scheduled.map((step): CompiledStep => {
    const { effect } = step
    const { track, problems: styleProblems } = styleTrackOf(effect)
    const problems = step.dropped ? [] : refusals(effect, styleProblems)
    diagnostics.push(...problems)
    const support = problems.length > 0 ? 'unsupported' : 'supported'
    return {
      index: step.index,
      effect: effect.spec.name,
      primitive: effect.primitive.id,
      tracks: describeTracks(effect),
      channels: [...effect.primitive.channels],
      ...(step.phase && { phase: step.phase }),
      params: effect.params,
      startMs: step.startMs,
      durationMs: effect.durationMs,
      endMs: step.endMs,
      ease: effect.ease,
      repeat: step.repeat === 'infinite' ? 'infinite' : Number(step.repeat ?? 1),
      repeatDelayMs: effect.repeatDelayMs,
      yoyo: effect.yoyo,
      ...(step.composite && { composite: step.composite }),
      support: step.dropped ? 'dropped' : support,
      style: support === 'supported' ? track : { channels: [] },
      target: null,
    }
  }))
  const folded = scheduled.reduce(
    (policy, step, i) => (steps[i]!.support !== 'supported' ? policy : strictestPolicy(policy, loopPolicy(step.effect.primitive.reducedMotion ?? 'shorten', step.repeat))),
    'shorten' as ReducedMotionPolicy,
  )
  const reducedMotion = resolvedPolicy(folded, parsed.rm, diagnostics)
  const live = steps.filter((step) => step.support === 'supported')
  const spanMs = live.some((step) => step.endMs === null) ? null : Math.max(0, ...live.map((step) => step.endMs!))
  return { steps, spanMs, reducedMotion, diagnostics }
}
