import { ADVANCED_TIER_CATALOG, DEFAULT_TIER_CATALOG, THREE_D_TIER_CATALOG } from '../../shared/catalog/index.js'
import type { PresetDescriptor, PrimitiveDescriptor, TrackDescriptor } from '../../shared/motion/descriptors.js'
import { resolvePlayback } from '../../shared/repeat.js'
import { resolveRepeatGap } from '../../shared/timing/playback.js'
import { CSS_TIMING_PARAMETERS } from '../../shared/timing/parameters.js'
import { cascadeTime, timeMs } from '../../shared/timing/sequence.js'
import type { EffectSpec, ParameterSchema, Timeline } from '../../shared/types.js'

/** One spec, resolved against the shared catalogs and ready to sequence. */
export interface ResolvedEffect {
  spec: EffectSpec
  preset: PresetDescriptor | undefined
  primitive: PrimitiveDescriptor
  tracks: TrackDescriptor[]
  /** Whether the effect plays a keyframe track (the web's `css-keyframes` renderer, natively a playhead track). */
  keyframed: boolean
  params: Record<string, string>
  /** The readable duration/delay the cascade lands on: authored key, preset override, schema default. */
  cascadeDuration: string | undefined
  cascadeDelay: string | undefined
  durationMs: number
  ease: string
  /** Sanitised `repeat:` as `memberRepeat`/`repeatCount` read it. */
  repeat: string | undefined
  repeatDelayMs: number
  yoyo: boolean
}

export interface Lookup {
  presets: Map<string, PresetDescriptor>
  primitives: Map<string, PrimitiveDescriptor>
  tracks: Map<string, TrackDescriptor>
}

let lookup: Lookup | undefined

/** The three tier catalogs, indexed once on first use (diagnostics reads the same index). */
export function catalogs(): Lookup {
  if (lookup) return lookup
  const tiers = [DEFAULT_TIER_CATALOG, ADVANCED_TIER_CATALOG, THREE_D_TIER_CATALOG]
  const index = <T>(rows: readonly T[], key: (row: T) => string) => new Map(rows.map((row) => [key(row), row]))
  lookup = {
    presets: index(tiers.flatMap((tier) => tier.presets), (preset) => preset.name),
    primitives: index(tiers.flatMap((tier) => tier.primitives), (primitive) => primitive.id),
    tracks: index(tiers.flatMap((tier) => tier.tracks), (track) => track.id),
  }
  return lookup
}

/**
 * Preset (or bare primitive id) to primitive to tracks. `undefined` for a name the catalogs do not
 * know, which `diagnose` has already reported.
 */
function find(name: string): Pick<ResolvedEffect, 'preset' | 'primitive' | 'tracks'> | undefined {
  const { presets, primitives, tracks } = catalogs()
  const preset = presets.get(name)
  const primitive = primitives.get(preset?.primitive ?? name)
  if (!primitive) return undefined
  const track = preset?.track === undefined ? undefined : tracks.get(preset.track)
  return { preset, primitive, tracks: track ? [track] : [] }
}

/** Shared adds the timing keys to a keyframed primitive's schema only on the web side; native does the same. */
function schemaOf(primitive: PrimitiveDescriptor, keyframed: boolean): ParameterSchema {
  return keyframed ? { ...CSS_TIMING_PARAMETERS, ...primitive.parameters } : primitive.parameters
}

type Found = NonNullable<ReturnType<typeof find>>

/** Sanitised repeat, repeat gap and yoyo, through shared's playback rules. */
function playbackOf(spec: EffectSpec, found: Found, timeline: Timeline, warn: (message: string) => void) {
  const keyframed = found.tracks.length > 0
  const playback = resolvePlayback({
    name: spec.name, renderer: keyframed ? 'css-keyframes' : 'javascript', cloak: found.preset?.cloak,
    timeline, repeat: spec.repeat, yoyo: spec.yoyo,
  })
  const repeat = spec.repeat === undefined ? found.preset?.repeat : playback.repeat
  const gap = spec.repeatDelay
    ? resolveRepeatGap({ name: spec.name, repeat, repeatDelay: spec.repeatDelay, timeline, keyframeTrack: keyframed, support: true })
    : { repeatDelay: undefined, warnings: [] }
  for (const message of [...playback.warnings, ...gap.warnings]) warn(message)
  return { repeat, repeatDelayMs: gap.repeatDelay ?? 0, yoyo: playback.yoyo === true }
}

function resolveOne(spec: EffectSpec, found: Found, timeline: Timeline, warn: (message: string) => void): ResolvedEffect {
  const keyframed = found.tracks.length > 0
  const schema = schemaOf(found.primitive, keyframed)
  const defaults = Object.fromEntries(Object.entries(schema).map(([key, param]) => [key, param.default]))
  const params = { ...defaults, ...found.preset?.params, ...spec.params }
  const authoredTime = (key: 'duration' | 'delay') =>
    cascadeTime([spec.params[key], found.preset?.params?.[key], schema[key]?.default])
  return {
    spec, ...found, keyframed, params,
    cascadeDuration: authoredTime('duration'),
    cascadeDelay: authoredTime('delay'),
    durationMs: timeMs(spec.duration ?? authoredTime('duration') ?? '') ?? 0,
    ease: spec.easing ?? params.ease ?? CSS_TIMING_PARAMETERS.ease!.default,
    ...playbackOf(spec, found, timeline, warn),
  }
}

/**
 * Resolve every spec, in authored order. Unknown effects are skipped (reported elsewhere) and the
 * rest keep their authored index.
 */
export function resolveEffects(
  specs: readonly EffectSpec[], timeline: Timeline, warn: (message: string) => void,
): Map<number, ResolvedEffect> {
  const out = new Map<number, ResolvedEffect>()
  for (const [index, spec] of specs.entries()) {
    const found = find(spec.name)
    if (found) out.set(index, resolveOne(spec, found, timeline, warn))
  }
  return out
}
