import type { ParsedValue, Timeline } from '../../shared/types.js'
import { resolveEffects } from './resolve.js'
import { sequence } from './schedule.js'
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

/**
 * Compile a parsed declaration: resolve each spec through the shared catalogs, then sequence the
 * whole declaration. Pure and serializable. Unknown effects are skipped; `diagnose` already
 * reports them.
 */
export function compileDeclaration(parsed: ParsedValue): CompiledDeclaration {
  const diagnostics: string[] = []
  const warn = (message: string) => diagnostics.push(message)
  const timeline = (parsed.timeline ?? 'time') as Timeline

  const steps = sequence(resolveEffects(parsed.specs, timeline, warn), timeline, warn).map((step): CompiledStep => {
    const { effect } = step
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
    }
  })
  const spanMs = steps.some((step) => step.endMs === null) ? null : Math.max(0, ...steps.map((step) => step.endMs!))
  return { steps, spanMs, diagnostics }
}
