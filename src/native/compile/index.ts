import type { ParsedValue, ReducedMotionPolicy } from '../../shared/types.js'
import { loopPolicy, resolvedPolicy, strictestPolicy } from '../../shared/reduced-motion.js'
import { splitRevealFinishMs } from '../../shared/text/reveal.js'
import { bindGestureAxes, bindRenderer, prepareRenderer, withoutRenderer } from '../renderers.js'
import type { Attachment } from '../renderers.js'
import { incompatibleFraming } from '../media/index.js'
import { readTimeline } from '../scroll/timeline.js'
import { resolveEffects } from './resolve.js'
import { compose, sequence } from './schedule.js'
import type { Scheduled } from './schedule.js'
import { usesPlayhead } from './types.js'
import type { CompiledDeclaration, CompiledStep } from './types.js'
import { splitRuns } from '../text/split.js'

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

export interface PlaybackBinding {
  /** 1 paints, 0 does not, x is explicitly refused and cannot reserve sequence time. */
  mask: string
  durations: (number | null)[]
  awaitingTextLayout?: boolean
}

function bindTextSurfaces(steps: CompiledStep[], diagnostics: string[]) {
  if (!steps.some(({ style }) => style.split)) return steps
  // SVG glyph paint replaces the paragraph; it cannot paint the native split runs.
  return steps.map((step) => {
    const { paint } = step.style
    if (!paint || 'extent' in paint) return step
    diagnostics.push(`"${step.effect}": cannot combine SVG text paint with split runs on one Kui.Text`)
    return { ...withoutRenderer(step, 'unsupported'), omitFromSequence: true as const }
  })
}

function splitDuration(step: CompiledStep, host: Attachment): number | null {
  const split = step.style.split
  if (!split || step.endMs === null) return null
  const count = split.unit === 'lines' ? host.textLines ?? Number(Boolean(host.text))
    : splitRuns(host.text!, split.unit).filter(({ animated }) => animated).length
  // A negative stagger starts later runs early, so the first run still determines the end.
  return splitRevealFinishMs({ ...split, delayMs: 0, staggerMs: Math.max(0, split.staggerMs) }, count)
}

function textDuration(step: CompiledStep, host: Attachment): number | null {
  if (step.endMs === null) return null
  return step.style.textPlayback?.program?.duration ?? splitDuration(step, host)
}

function retimeSchedule(
  { resolved, timeline, scheduled, sequenceWarnings }: {
    resolved: ReturnType<typeof resolveEffects>; timeline: Parameters<typeof sequence>[1]; scheduled: Scheduled[]; sequenceWarnings: string[]
  },
  durations: readonly (number | null)[], diagnostics: string[], omitted: readonly boolean[],
) {
  const warn = (message: string) => diagnostics.push(message)
  if (omitted.some(Boolean)) {
    const included = new Map([...resolved].filter((_, i) => !omitted[i]))
    const timed = sequence(included, timeline, warn, durations.filter((_, i) => !omitted[i]))
    const byIndex = new Map(timed.map((step) => [step.index, step]))
    // Retain sample slots in the original order for the bound renderers.
    return scheduled.map((step) => byIndex.get(step.index) ?? step)
  }
  if (durations.some((duration) => duration !== null)) return sequence(resolved, timeline, warn, durations)
  diagnostics.push(...sequenceWarnings)
  return scheduled
}

function bindFramingEffects(steps: CompiledStep[], warnings: string[]) {
  const conflict = incompatibleFraming(steps)
  if (!conflict) return steps
  return steps.map((step) => {
    if (!step.style.mask && !step.style.filter) return step
    warnings.push(`"${step.effect}": cannot share one SVG media surface with "${conflict.effect}"`)
    return withoutRenderer(step, 'unsupported')
  })
}

function paintableSteps(timed: Scheduled[], available: CompiledStep[]) {
  return timed.flatMap((step, i) => {
    const { renderer, channels, style: { svg } } = available[i]!
    const svgHandoff = svg?.marks.some(({ kind }) => kind === 'morph' || kind === 'text-path')
    return renderer === null ? [] : [{ ...step, channels, svgHandoff }]
  })
}

const retime = (step: CompiledStep, { startMs, endMs }: Scheduled, duration: number | null) =>
  ({ ...step, startMs, endMs, durationMs: duration ?? step.durationMs })

// Standalone and attached playback use the same authored policies after retiming.
function declarationPlayback(parsed: ParsedValue, scroll: CompiledDeclaration['scroll'], scheduled: Scheduled[]) {
  const policies = new Map(scheduled.map(({ index, effect, repeat }) => [index, loopPolicy(effect.primitive.reducedMotion ?? 'shorten', repeat)]))
  return (steps: CompiledStep[], diagnostics: string[]): CompiledDeclaration => {
    const live = steps.filter((step) => step.support === 'supported' && step.renderer !== 'hold')
    const policy = live.reduce(
      (current, step) => strictestPolicy(current, policies.get(step.index)!),
      'shorten' as ReducedMotionPolicy,
    )
    const reducedMotion = resolvedPolicy(policy, parsed.rm, diagnostics)
    const timed = scroll ? [] : live.filter((step) => usesPlayhead(step.renderer))
    const spanMs = timed.some((step) => step.endMs === null) ? null : Math.max(0, ...timed.map((step) => step.endMs!))
    const scrollDriven = scroll && live.some((step) => step.style.ambient?.kind !== 'glass')
    return { steps, spanMs, reducedMotion, diagnostics, ...(scrollDriven && { scroll }) }
  }
}

/** Schedule authored steps and include measured durations when a host provides them. */
export function prepareDeclaration(parsed: ParsedValue) {
  const sequenceWarnings: string[] = []
  const { timeline, scroll } = readTimeline(parsed, (message) => sequenceWarnings.push(message))
  const resolved = resolveEffects(parsed.specs, timeline)
  const scheduled = sequence(resolved, timeline, (message) => sequenceWarnings.push(message))
  const prepared = scheduled.map((step) => compileStep(step, prepareRenderer(step.effect)))
  const timing = { resolved, timeline, scheduled, sequenceWarnings }
  const playback = declarationPlayback(parsed, scroll, scheduled)
  const bind = (host?: Attachment) => {
    const attachmentWarnings: string[] = []
    const attached = host ? prepared.map((step) => bindRenderer(step, host, timeline, attachmentWarnings)) : prepared
    const available = host ? bindTextSurfaces(
      bindGestureAxes(bindFramingEffects(attached, attachmentWarnings), attachmentWarnings), attachmentWarnings,
    ) : attached
    const durations = host ? available.map((step) => textDuration(step, host)) : []
    const diagnostics: string[] = []
    const timed = retimeSchedule(timing, durations, diagnostics, available.map(({ omitFromSequence }) => omitFromSequence === true))
    const paintable = paintableSteps(timed, available)
    const composed = new Map(compose(paintable, timeline, (message) => diagnostics.push(message)).map((step) => [step.index, step]))
    const steps = available.map((step, i) => {
      const result = composed.get(step.index)
      if (result?.dropped) return withoutRenderer(step, 'dropped')
      diagnostics.push(...scheduled[i]!.effect.diagnostics)
      const painted = timed === scheduled ? step : retime(step, timed[i]!, durations[i]!)
      return result?.composite ? { ...painted, composite: result.composite } : painted
    })
    diagnostics.push(...attachmentWarnings)
    const bound = playback(steps, diagnostics)
    if (host?.text && host.textLines === undefined && steps.some(({ style }) => style.split?.unit === 'lines')) bound.awaitingTextLayout = true
    return bound
  }
  // A controller uses the union of the steps its attached hosts can paint on the same clock.
  const attachedPlayback = (bindings: readonly PlaybackBinding[]) => {
    const durations = prepared.map((_, i) => {
      const maximum = Math.max(-1, ...bindings.map((binding) => binding.durations[i] ?? -1))
      return maximum < 0 ? null : maximum
    })
    const omitted = prepared.map((_, i) => bindings.some(({ mask }) => mask[i] === 'x')
      && !bindings.some(({ mask }) => mask[i] === '1'))
    const timed = retimeSchedule(timing, durations, [], omitted)
    return playback(prepared.map((step, i) => {
      if (!bindings.some(({ mask }) => mask[i] === '1')) return withoutRenderer(step, 'unsupported')
      return timed === scheduled ? step : retime(step, timed[i]!, durations[i]!)
    }), [])
  }
  return { bind, attachedPlayback }
}

export function compileDeclaration(parsed: ParsedValue): CompiledDeclaration {
  return prepareDeclaration(parsed).bind()
}
