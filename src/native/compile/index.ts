import type { ParsedValue, ReducedMotionPolicy } from '../../shared/types.js'
import { loopPolicy, resolvedPolicy, strictestPolicy } from '../../shared/reduced-motion.js'
import { bindGestureAxes, bindRenderer, prepareRenderer, withoutRenderer } from '../renderers.js'
import type { Attachment } from '../renderers.js'
import { readTimeline } from '../scroll/timeline.js'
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

function compileStep(step: Scheduled, rendered: ReturnType<typeof prepareRenderer>): CompiledStep {
  const { effect } = step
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
    support: rendered.renderer === null ? 'unsupported' : 'supported',
    renderer: rendered.renderer,
    bindingProblems: rendered.problems,
    style: rendered.style,
    target: null,
  }
}

/** Schedule authored steps once, then compose only the renderers available at each attachment. */
export function prepareDeclaration(parsed: ParsedValue) {
  const sequenceWarnings: string[] = []
  const { timeline, scroll } = readTimeline(parsed, (message) => sequenceWarnings.push(message))
  const scheduled = sequence(resolveEffects(parsed.specs, timeline), timeline, (message) => sequenceWarnings.push(message))
  const prepared = scheduled.map((step) => compileStep(step, prepareRenderer(step.effect)))
  const policies = new Map(scheduled.map(({ index, effect, repeat }) => [index, loopPolicy(effect.primitive.reducedMotion ?? 'shorten', repeat)]))
  const playback = (steps: CompiledStep[], diagnostics: string[]): CompiledDeclaration => {
    const live = steps.filter((step) => step.support === 'supported' && step.renderer !== 'hold')
    const policy = live.reduce(
      (current, step) => strictestPolicy(current, policies.get(step.index)!),
      'shorten' as ReducedMotionPolicy,
    )
    const reducedMotion = resolvedPolicy(policy, parsed.rm, diagnostics)
    const timed = scroll ? [] : live.filter((step) => step.renderer !== 'scroll-progress' && step.renderer !== 'navigation-scroll')
    const spanMs = timed.some((step) => step.endMs === null) ? null : Math.max(0, ...timed.map((step) => step.endMs!))
    return { steps, spanMs, reducedMotion, diagnostics, ...(scroll && { scroll }) }
  }
  const bind = (host?: Attachment) => {
    const attachmentWarnings: string[] = []
    const available = host ? bindGestureAxes(prepared.map((step) => bindRenderer(step, host, timeline, attachmentWarnings)), attachmentWarnings)
      : prepared
    const diagnostics = [...sequenceWarnings]
    const paintable = scheduled.flatMap((step, i) => available[i]!.renderer === null ? [] : [{ ...step, channels: available[i]!.channels }])
    const composed = new Map(compose(paintable, timeline, (message) => diagnostics.push(message)).map((step) => [step.index, step]))
    const steps = available.map((step, i) => {
      const result = composed.get(step.index)
      if (result?.dropped) return withoutRenderer(step, 'dropped')
      diagnostics.push(...scheduled[i]!.effect.diagnostics)
      return result?.composite ? { ...step, composite: result.composite } : step
    })
    diagnostics.push(...attachmentWarnings)
    return playback(steps, diagnostics)
  }
  // A controller uses the union of the steps its attached hosts can paint on the same clock.
  const attachedPlayback = (bindings: readonly string[]) => playback(prepared.map((step, i) =>
    bindings.some((mask) => mask[i] === '1') ? step : withoutRenderer(step, 'unsupported')), [])
  return { bind, attachedPlayback }
}

export function compileDeclaration(parsed: ParsedValue): CompiledDeclaration {
  return prepareDeclaration(parsed).bind()
}
