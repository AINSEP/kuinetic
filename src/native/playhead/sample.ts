import { springEasingSamples } from '../../shared/easing.js'
import { resolveEasing } from '../../shared/numbers/playback.js'
import { sampleElapsed } from '../../shared/timing/playback.js'
import type { PlaybackShape } from '../../shared/timing/playback.js'
import type { CompiledDeclaration } from '../compile/index.js'
import { usesPlayhead } from '../compile/types.js'

/**
 * The playhead's sampler. `buildPlan` runs once on the JS thread and turns a compiled declaration
 * into plain data (numbers, booleans, arrays); `sampleDeclaration` is a worklet that reads only
 * that data, so the UI thread never calls a closure. Row 8 maps the samples to styles.
 */

/** An easing as data: a lookup table (bezier, keyword, spring stops) or a `steps()` staircase. */
export interface Curve {
  /** Evenly spaced stops from 0 to 1; interpolated linearly. */
  table: number[]
  /** `steps(n)` count; 0 means use `table`. */
  steps: number
  /** `steps(n, start)`: jump at the start of each interval instead of the end. */
  start: boolean
}

export interface PlanStep {
  /** Only a supported step runs; the rest rest at 0, `before`. */
  live: boolean
  startMs: number
  /** Absolute end; `null` for `repeat:infinite`. */
  endMs: number | null
  shape: PlaybackShape
  curve: Curve
  path: boolean
  groups?: { curve: Curve; intervals: number }[]
}

export interface Plan {
  steps: PlanStep[]
  /** Whole declaration in ms; `null` when it never ends. */
  spanMs: number | null
  /** Where reduced motion settles: the end of every step that ends (all of them, for a finite plan). */
  restMs: number
  /** An input-driven renderer stays available after the timed span finishes. */
  interactive?: true
  /** The only unbounded tracks are gated hover beams. */
  gatedHoverLoop?: true
}

export type StepPhase = 'before' | 'active' | 'after'

/** One step at one instant: eased local progress, 0 to 1 (a spring or back curve may overshoot). */
export interface StepSample {
  progress: number
  state: StepPhase
  groups?: [interval: number, progress: number][]
  /** Path steps carry the transport direction multiplied by the yoyo direction. */
  direction?: number
}

const TABLE_STOPS = 64
const STEPS = /^steps\(\s*(\d+)\s*(?:,\s*(jump-start|start|jump-end|end)\s*)?\)$/
const LINEAR_CURVE: Curve = { table: [0, 1], steps: 0, start: false }

/** `steps(n[, start|end])`, `step-start` and `step-end` as a staircase; `undefined` for anything else. */
function stairs(ease: string): Curve | undefined {
  if (ease === 'step-start' || ease === 'step-end') return { table: [0, 1], steps: 1, start: ease === 'step-start' }
  const match = STEPS.exec(ease)
  const count = Number(match?.[1])
  return count > 0 ? { table: [0, 1], steps: count, start: match![2]?.endsWith('start') === true } : undefined
}

/** An authored easing as a `Curve`. Anything shared cannot evaluate falls back with a `warn`. */
export function curveOf(ease: string | undefined, warn: (message: string) => void): Curve {
  const staircase = stairs(ease ?? '')
  if (staircase) return staircase
  const spring = springEasingSamples(ease === 'spring' ? 'spring()' : ease ?? '')
  if (spring) return { table: spring, steps: 0, start: false }
  const evaluate = resolveEasing(ease, warn)
  return { table: Array.from({ length: TABLE_STOPS + 1 }, (_, i) => evaluate(i / TABLE_STOPS)), steps: 0, start: false }
}

/** Compile-time data for the sampler. Messages for easings shared cannot evaluate go to `warn`. */
export function buildPlan(compiled: CompiledDeclaration | undefined, warn: (message: string) => void): Plan {
  const scroll = compiled?.scroll !== undefined
  const steps = (compiled?.steps ?? []).map((step): PlanStep => {
    const live = step.support === 'supported' && usesPlayhead(step.renderer)
    const ease = step.style.numbers?.defaultEase ? undefined : step.ease
    const curve = live ? curveOf(ease, warn) : LINEAR_CURVE
    return {
      live, startMs: scroll ? 0 : step.startMs, endMs: scroll ? 1 : step.endMs,
      shape: {
        durationMs: scroll ? 1 : step.durationMs,
        count: step.repeat === 'infinite' ? Infinity : step.repeat,
        gapMs: step.repeatDelayMs,
        yoyo: step.yoyo,
      },
      curve,
      path: step.style.path !== undefined,
      groups: step.style.tween?.groups.map(({ ease, intervals }) => ({
        curve: ease === step.ease ? curve : curveOf(ease, warn), intervals,
      })),
    }
  })
  const ends = steps.flatMap((step) => (step.live && step.endMs !== null ? [step.endMs] : []))
  const interactive = compiled?.steps.some((step) => step.renderer === 'simulation')
  const gatedHoverLoop = compiled?.spanMs === null && steps.every((step, index) =>
    !step.live || step.endMs !== null || compiled.steps[index]!.effect === 'beam-border')
  return { steps, spanMs: compiled ? compiled.spanMs : 0, restMs: Math.max(0, ...ends),
    ...(interactive && { interactive: true }), ...(gatedHoverLoop && { gatedHoverLoop: true }) }
}

export function applyCurve(curve: Curve, t: number): number {
  'worklet'
  if (curve.steps > 0) {
    if (t >= 1) return 1
    return (curve.start ? Math.ceil(t * curve.steps) : Math.floor(t * curve.steps)) / curve.steps
  }
  const { table } = curve
  const at = Math.min(Math.max(t, 0), 1) * (table.length - 1)
  const i = Math.min(Math.floor(at), table.length - 2)
  return table[i]! + (table[i + 1]! - table[i]!) * (at - i)
}

/** CSS applies easing inside each waypoint interval. Keep the interval even if a curve overshoots. */
function groupSample(curve: Curve, intervals: number, progress: number): [number, number] {
  'worklet'
  const offset = progress * intervals
  const index = Math.min(Math.floor(offset), intervals - 1)
  return [index, applyCurve(curve, offset - index)]
}

/**
 * One step at global `elapsedMs`: signed offsets are in `startMs`, repeat gaps and yoyo come from
 * shared's `sampleElapsed`, then the step's easing is applied to the directed progress (as CSS
 * does). Before the step starts, and for a step that cannot run, progress is 0.
 */
export function sampleStep(step: PlanStep, elapsedMs: number, direction: number): StepSample {
  'worklet'
  const local = elapsedMs - step.startMs
  if (!step.live || local < 0) return step.path ? { progress: 0, state: 'before', direction } : { progress: 0, state: 'before' }
  const { progress: directed, iteration } = sampleElapsed(step.shape, local)
  const progress = applyCurve(step.curve, directed)
  const state = step.endMs !== null && elapsedMs >= step.endMs ? 'after' : 'active'
  if (step.path) return { progress, state, direction: step.shape.yoyo && iteration % 2 === 1 ? -direction : direction }
  return step.groups ? { progress, state, groups: step.groups.map(({ curve, intervals }) => groupSample(curve, intervals, directed)) }
    : { progress, state }
}

/** Every step of the plan, in compiled order. */
export function sampleDeclaration(plan: Plan, elapsedMs: number, direction = 1): StepSample[] {
  'worklet'
  return plan.steps.map((step) => sampleStep(step, elapsedMs, direction))
}

/** `elapsed` over the whole span, 0 to 1; `undefined` when it never ends, 0 for an empty plan. */
export function normalizedProgress(spanMs: number | null, elapsedMs: number): number | undefined {
  'worklet'
  if (spanMs === null) return undefined
  return spanMs > 0 ? Math.min(elapsedMs / spanMs, 1) : 0
}
