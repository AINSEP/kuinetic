import type { EffectPhase, ReducedMotionPolicy } from '../../shared/types.js'

/**
 * The compiler's output: plain numbers, strings, arrays and objects only, so a worklet playhead
 * can be handed it as it is (commit 5). `null` stands in for "no end" (`repeat:infinite`).
 */

/** Which ends of a track the descriptor declares. An `omitted` end resolves against the element's own value. */
export interface CompiledTrack {
  id: string
  /** The CSS properties the track writes, in declaration order. */
  properties: string[]
  from: 'declared' | 'omitted'
  to: 'declared' | 'omitted'
}

/** Where a step's motion lands. Keyed parts join `host` in a later commit. */
export type CompiledTarget = { kind: 'host' }

export type StepSupport = 'supported' | 'unsupported' | 'dropped'

export interface CompiledStep {
  /** Index of the spec in the authored declaration (unknown effects keep their index, absent here). */
  index: number
  effect: string
  primitive: string
  tracks: CompiledTrack[]
  channels: string[]
  phase?: EffectPhase
  /** Schema defaults, then the preset's own overrides, then the authored values. */
  params: Record<string, string>
  startMs: number
  durationMs: number
  /** `null` when the step never ends. */
  endMs: number | null
  ease: string
  /** Play count; `'infinite'` loops forever. */
  repeat: number | 'infinite'
  repeatDelayMs: number
  yoyo: boolean
  /** Set when shared's additive resolution rescued a channel clash. */
  composite?: 'add'
  support: StepSupport
  /** Absent until bound; only a supported step has one. */
  target: CompiledTarget | null
}

export interface CompiledDeclaration {
  steps: CompiledStep[]
  /** Whole declaration, in ms; `null` when any supported step loops forever. */
  spanMs: number | null
  /** The element-wide reduced-motion policy: the strictest of the live steps' (a loop counts as `disable`), then `rm:`. */
  reducedMotion: ReducedMotionPolicy
  /** Developer messages for everything the compiler refused, dropped or cannot run natively. */
  diagnostics: string[]
}
