import { interactionRepeat, interactionTiming, linearInteraction } from '../interaction/tracks.js'
import { svgParameters } from '../svg/draw.js'
import { morphPresets, svgLoopLegs } from '../svg/morph.js'
import { ADVANCED_TIER_CATALOG, DEFAULT_TIER_CATALOG, THREE_D_TIER_CATALOG } from '../../shared/catalog/index.js'
import type { PresetDescriptor, PrimitiveDescriptor, TrackDescriptor } from '../../shared/motion/descriptors.js'
import { PROGRESS_RING_TRACK } from '../../shared/motion/meters.js'
import { validate } from '../../shared/params.js'
import { resolvePlayback } from '../../shared/repeat.js'
import { SCROLL_PROGRESS_RING_TRACK } from '../../shared/scroll/tracks.js'
import { resolveRepeatGap } from '../../shared/timing/playback.js'
import { CSS_TIMING_PARAMETERS } from '../../shared/timing/parameters.js'
import { VAR_AXIS_DESCRIPTOR, varAxisVariant } from '../../shared/text/tracks.js'
import { cascadeTime, timeMs } from '../../shared/timing/sequence.js'
import { readTween } from '../../shared/tween/model.js'
import type { TweenDirection, TweenRead } from '../../shared/tween/model.js'
import { foldScrollParams } from '../scroll/timeline.js'
import type { EffectSpec, ParameterSchema, Timeline } from '../../shared/types.js'
import { framingTiming } from '../media/framing.js'
import { fieldTiming } from '../forms/fields.js'
import { textPlaybackLoops } from '../text/playback.js'
import { splitMotion } from '../text/split.js'
import { pageTiming } from '../transitions/compile.js'

/** One spec, resolved against the shared catalogs and ready to sequence. */
export interface ResolvedEffect {
  spec: EffectSpec
  preset: PresetDescriptor | undefined
  primitive: PrimitiveDescriptor
  tracks: TrackDescriptor[]
  /** Whether the effect plays a keyframe track (the web's `css-keyframes` renderer, natively a playhead track). */
  keyframed: boolean
  tween?: TweenRead & { direction: TweenDirection }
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
  diagnostics: string[]
  rejectedParams: ReadonlySet<string>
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

// The two presets deliberately reuse a CSS keyframe name in different stylesheets.
const TRACK_BY_PRESET = new Map([
  ['progress-ring', PROGRESS_RING_TRACK],
  ['scroll-progress-ring', SCROLL_PROGRESS_RING_TRACK],
])

/**
 * Preset (or bare primitive id) to primitive to tracks. `undefined` for a name the catalogs do not
 * know, which `diagnose` has already reported.
 */
function find(name: string): Pick<ResolvedEffect, 'preset' | 'primitive' | 'tracks'> | undefined {
  const { presets, primitives, tracks } = catalogs()
  const preset = presets.get(name)
  const descriptor = primitives.get(preset?.primitive ?? name)
  if (!descriptor) return undefined
  const timing = interactionTiming(descriptor.id)
  const primitive = timing ? { ...descriptor, parameters: { ...descriptor.parameters, ...timing } } : descriptor
  const track = TRACK_BY_PRESET.get(name) ?? (preset?.track === undefined ? undefined : tracks.get(preset.track))
  return { preset, primitive, tracks: track ? [track] : [] }
}

/** Shared adds the timing keys to a keyframed primitive's schema only on the web side; native does the same. */
function schemaOf(primitive: PrimitiveDescriptor, keyframed: boolean): ParameterSchema {
  return keyframed ? { ...CSS_TIMING_PARAMETERS, ...primitive.parameters } : primitive.parameters
}

type Found = NonNullable<ReturnType<typeof find>>

/** Sanitised repeat, repeat gap and yoyo, through shared's playback rules. */
function playbackOf(spec: EffectSpec, found: Found & { keyframed: boolean }, timeline: Timeline, warn: (message: string) => void) {
  const keyframed = found.keyframed || morphPresets.has(spec.name)
  const playback = resolvePlayback({
    name: spec.name, renderer: keyframed ? 'css-keyframes' : 'javascript', cloak: found.preset?.cloak,
    timeline, repeat: spec.repeat, yoyo: spec.yoyo,
  })
  const repeat = spec.repeat === undefined ? found.preset?.repeat ?? interactionRepeat(spec.name) : playback.repeat
  const gap = spec.repeatDelay
    ? resolveRepeatGap({ name: spec.name, repeat, repeatDelay: spec.repeatDelay, timeline, keyframeTrack: keyframed, support: true })
    : { repeatDelay: undefined, warnings: [] }
  for (const message of [...playback.warnings, ...gap.warnings]) warn(message)
  return { repeat, repeatDelayMs: gap.repeatDelay ?? 0, yoyo: playback.yoyo === true }
}

/** Keep named values in parameter form, including the schema fallback for a rejected value. */
function validatedParams(spec: EffectSpec, schema: ParameterSchema, warn: (message: string) => void, rejected: Set<string>): Record<string, string> {
  const params: Record<string, string> = {}
  for (const [key, raw] of Object.entries(spec.params)) {
    const param = Object.hasOwn(schema, key) ? schema[key] : undefined
    if (key === 'target' && !param) {
      params[key] = raw // shared grammar also uses this for a CSS target selector
      continue
    }
    if (!param) {
      const keys = Object.keys(schema).join(', ') || 'none'
      warn(`"${spec.name}": unknown parameter "${key}" (known: ${keys})`)
      continue
    }
    const result = validate(raw, param)
    params[key] = result.value
    if (!result.ok) {
      rejected.add(key)
      warn(`"${spec.name}": parameter "${key}": ${result.reason} — got "${raw}", using default "${param.default}"`)
    }
  }
  return params
}

function readEffectTween(raw: EffectSpec, found: Found, warn: (message: string) => void): ResolvedEffect['tween'] {
  const direction = found.preset?.tweenDirection
  return direction && { ...readTween(direction, raw.params, (message) => warn(`"${raw.name}": ${message}`)), direction }
}

function parameterDefaults(name: string, found: Found, keyframed: boolean) {
  // The step-progress alias keeps its identity. Deck options come from the slide preset.
  const slide = name === 'carousel' ? catalogs().presets.get('carousel-slide') : undefined
  const schema = { ...schemaOf(found.primitive, keyframed), ...svgParameters(found) }
  const merged = slide ? { ...schema, ...catalogs().primitives.get(slide.primitive)!.parameters } : schema
  const defaults = Object.fromEntries(Object.entries(merged).map(([key, param]) => [key, param.default]))
  return { schema: merged, defaults: { ...defaults, ...found.preset?.params, ...slide?.params } }
}

function compareTiming({ autoplay, loop }: Record<string, string>, duration: number, diagnostics: string[]) {
  if (autoplay === 'never') return { durationMs: 0 }
  const minimum = 250
  if (duration < minimum) diagnostics.push(`"compare": sweep duration clamped to ${minimum}ms`)
  // The native clock gives the sequence of dividers one out-and-back pass.
  return { durationMs: 2 * Math.max(minimum, duration), ease: 'linear', repeat: loop === 'true' ? 'infinite' : undefined }
}

function effectEase(spec: EffectSpec, params: Record<string, string>, legs: number): string {
  const ease = spec.easing ?? params.ease ?? CSS_TIMING_PARAMETERS.ease!.default
  if (legs > 1) params.ease = ease
  return legs > 1 || linearInteraction(spec.name) ? 'linear' : ease
}

function effectTiming(spec: EffectSpec, params: Record<string, string>, found: Found, schema: ParameterSchema) {
  const authoredTime = (key: 'duration' | 'delay') => {
    if (key === 'duration' && found.primitive.id === 'scene') return `${params.duration}ms`
    return cascadeTime([spec.params[key], found.preset?.params?.[key], schema[key]?.default])
  }
  const legs = morphPresets.has(spec.name) ? svgLoopLegs(found.primitive.id, params) : 0
  const duration = timeMs(spec.duration ?? authoredTime('duration') ?? '') ?? 0
  const durationMs = duration * Math.max(legs, 1)
  return {
    spec: legs > 1 ? { ...spec, duration: `${durationMs}ms` } : spec,
    cascadeDuration: authoredTime('duration'), cascadeDelay: authoredTime('delay'),
    durationMs, ease: found.primitive.id === 'scene' || found.primitive.id === 'camera-scene'
      ? spec.easing ?? 'linear' : effectEase(spec, params, legs), legs,
  }
}

function withNativeTiming(name: string, found: Found): Found {
  const timing = fieldTiming(name) ?? pageTiming(found.primitive.id)
  if (!timing) return found
  const { primitive } = found
  return { ...found, primitive: { ...primitive, parameters: { ...timing, ...primitive.parameters } } }
}

function readParameters(raw: EffectSpec, found: Found, schema: ParameterSchema, warn: (message: string) => void) {
  const axis = found.primitive.id === VAR_AXIS_DESCRIPTOR.id ? varAxisVariant(raw, warn) : undefined
  const rejectedParams = new Set(axis?.params && !axis.schema ? ['axis'] : [])
  const authored = { ...raw, params: axis?.params ?? raw.params }
  const params = validatedParams(authored, { ...schema, ...axis?.schema }, warn, rejectedParams)
  return { params, rejectedParams }
}

function resolveOne(raw: EffectSpec, preset: Found, timeline: Timeline): ResolvedEffect {
  const found = withNativeTiming(raw.name, preset)
  const diagnostics: string[] = []
  const warn = (message: string) => diagnostics.push(message)
  raw = foldScrollParams(raw, found.primitive.id, warn)
  const tween = readEffectTween(raw, found, warn)
  const keyframed = found.tracks.length > 0 || tween !== undefined
  const { schema, defaults } = parameterDefaults(raw.name, found, keyframed)
  const named = readParameters(tween ? { ...raw, params: tween.params } : raw, found, schema, warn)
  const spec = { ...raw, params: named.params }
  const params = { ...defaults, ...spec.params }
  const { legs, ...timing } = effectTiming(spec, params, found, schema)
  const playback = playbackOf(spec, { ...found, keyframed }, timeline, warn)
  if (legs && timeline === 'time') playback.repeat ??= 'infinite'
  return { ...found, keyframed, tween, params, diagnostics, rejectedParams: named.rejectedParams, ...timing, ...playback,
    ...(found.primitive.id === 'split-text-motion' && splitMotion(params)),
    ...(textPlaybackLoops(found.primitive.id, params) && { repeat: 'infinite' }),
    ...framingTiming(found.primitive.id, params, timing.durationMs, spec),
    ...(found.primitive.id === 'compare' && compareTiming(params, timing.durationMs, diagnostics)),
  }
}

/**
 * Resolve every spec, in authored order. Unknown effects are skipped (reported elsewhere) and the
 * rest keep their authored index.
 */
export function resolveEffects(
  specs: readonly EffectSpec[], timeline: Timeline,
): Map<number, ResolvedEffect> {
  const out = new Map<number, ResolvedEffect>()
  for (const [index, spec] of specs.entries()) {
    const found = find(spec.name)
    if (found) out.set(index, resolveOne(spec, found, timeline))
  }
  return out
}
