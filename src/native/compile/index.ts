import type { ParsedValue, ReducedMotionPolicy, Timeline } from '../../shared/types.js'
import { loopPolicy, resolvedPolicy, strictestPolicy } from '../../shared/reduced-motion.js'
import { prepareRenderer } from '../renderers.js'
import { resolveEffects } from './resolve.js'
import { compose, sequence } from './schedule.js'
import type { Scheduled } from './schedule.js'
import type { CompiledDeclaration, CompiledStep } from './types.js'

export type { CompiledDeclaration } from './types.js'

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

function compileStep(step: Scheduled, output: ReturnType<typeof prepareRenderer>, diagnostics: string[]): CompiledStep {
  const { effect, dropped } = step
  const rendered = dropped ? { renderer: null, channels: [], problems: [], style: { channels: [] } } : output
  const available = rendered.renderer === null ? 'unsupported' : 'supported'
  if (!dropped) diagnostics.push(...effect.diagnostics)
  return {
    index: step.index,
    effect: effect.spec.name,
    primitive: effect.primitive.id,
    tracks: describeTracks(effect),
    channels: rendered.channels,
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
    support: dropped ? 'dropped' : available,
    renderer: rendered.renderer,
    bindingProblems: rendered.problems,
    style: rendered.style,
    target: null,
  }
}

/**
 * Sequence the full declaration, then compose the outputs native renderers can prepare.
 * The resulting plan is serializable. Its targets are set when a host attaches.
 */
export function compileDeclaration(parsed: ParsedValue): CompiledDeclaration {
  const diagnostics: string[] = []
  const warn = (message: string) => diagnostics.push(message)
  const timeline = (parsed.timeline ?? 'time') as Timeline

  const scheduled = sequence(resolveEffects(parsed.specs, timeline), timeline, warn)
  const outputs = scheduled.map((step) => prepareRenderer(step.effect))
  const paintable = scheduled.flatMap((step, i) =>
    outputs[i]!.renderer === null ? [] : [{ ...step, channels: outputs[i]!.channels }])
  const composed = new Map(compose(paintable, timeline, warn).map((step) => [step.index, step]))
  const steps = scheduled.map((step, i) => compileStep(composed.get(step.index) ?? step, outputs[i]!, diagnostics))
  const folded = scheduled.reduce(
    (policy, step, i) => (steps[i]!.support !== 'supported' ? policy : strictestPolicy(policy, loopPolicy(step.effect.primitive.reducedMotion ?? 'shorten', step.repeat))),
    'shorten' as ReducedMotionPolicy,
  )
  const reducedMotion = resolvedPolicy(folded, parsed.rm, diagnostics)
  const live = steps.filter((step) => step.support === 'supported')
  const spanMs = live.some((step) => step.endMs === null) ? null : Math.max(0, ...live.map((step) => step.endMs!))
  return { steps, spanMs, reducedMotion, diagnostics }
}
