import { validate } from '../../core/params.js'
import type { EffectSpec, ParamSpec, ParameterSchema, PerfClass } from '../../core/types.js'
import { TWEEN_GEOMETRY_PARAMS } from '../../shared/tween/descriptors.js'
import { tweenBlockId, tweenPropertySlot } from '../../shared/tween/tracks.js'
import type { TweenBlockKind } from '../../shared/tween/tracks.js'
import { clampWaypoints, readWaypoints } from '../../shared/tween/waypoints.js'
import type { TweenDirection } from '../../shared/tween/model.js'
import { tweenDelta } from '../../shared/tween/properties.js'
import type { TweenDelta } from '../../shared/tween/properties.js'
import { withImpliedUnit } from './properties.js'

const CUSTOM_VALUE: ParamSpec = { type: 'text', default: '', cssProperty: '' }
const CUSTOM_NAME = /^--[-\w\u0080-\u{10ffff}]+$/u
const CSS_WIDE = /^(?:inherit|initial|unset|revert|revert-layer)$/i

export interface PropertyTrack {
  property: string
  name: string
  kind: TweenBlockKind
  perfClass: PerfClass
  values: string[]
  slots: Record<string, string>
  relative?: { key: string; slot: string; delta: TweenDelta }
}

type PropertySpec = Pick<EffectSpec, 'gate'> & { direction: TweenDirection }

function parameterFor(key: string): ParamSpec | undefined {
  if (Object.hasOwn(TWEEN_GEOMETRY_PARAMS, key)) return TWEEN_GEOMETRY_PARAMS[key]
  if (CUSTOM_NAME.test(key) && !key.startsWith('--kui-')) return CUSTOM_VALUE
}

function checkedValue(key: string, raw: string, spec: ParamSpec, warn: (message: string) => void): string | undefined {
  const result = validate(withImpliedUnit(raw, spec.type), spec)
  if (result.ok && !CSS_WIDE.test(result.value) && !result.value.includes('\\')) return result.value
  warn(`parameter "${key}": ${result.reason ?? 'unsupported CSS value'} — got "${raw}"`)
}

/** Extend the web tween with length-valued geometry and site-defined CSS properties. */
export function readPropertyTracks(
  direction: TweenDirection,
  gate: EffectSpec['gate'],
  params: Record<string, string>,
  warn: (message: string) => void,
): { tracks: PropertyTrack[]; counts: number[]; schema: ParameterSchema; gatedVars: Record<string, string> } {
  const tracks: PropertyTrack[] = []
  const counts: number[] = []
  const schema: ParameterSchema = {}
  const gatedVars: Record<string, string> = {}
  const output = { schema, gatedVars, params }
  for (const [key, raw] of Object.entries(params)) {
    const spec = parameterFor(key)
    if (!spec) continue
    delete params[key]
    const parts = readWaypoints(raw)
    const track = readTrack({ key, parts, spec }, { direction, gate }, warn)
    if (!track) continue
    counts.push(parts.length)
    tracks.push(track)
    writeSlots(track, spec, gate, output)
  }
  return { tracks, counts, schema, gatedVars }
}

function writeSlots(
  track: PropertyTrack,
  spec: ParamSpec,
  gate: EffectSpec['gate'],
  { schema, gatedVars, params }: { schema: ParameterSchema; gatedVars: Record<string, string>; params: Record<string, string> },
): void {
  const band = spec !== CUSTOM_VALUE && gate ? gateBand(gate) : undefined
  if (track.relative && band) {
    const slot = tweenPropertySlot(track.name, 'plain')
    const input = `${slot}-${band}`
    gatedVars[input] = slot
    // The compiler owns the band switch. Only activation can supply the endpoint it reads.
    params[input] = `var(${track.relative.slot})`
    schema[input] = { ...spec, cssProperty: input }
  }
  for (const [slot, value] of Object.entries(track.slots)) {
    const input = band ? `${slot}-${band}` : slot
    if (band) gatedVars[input] = slot
    params[input] = value
    schema[input] = { ...spec, cssProperty: input }
  }
}

export function gateBand(gate: EffectSpec['gate']): string {
  return [gate?.above, gate?.below, gate?.wide, gate?.narrow].map((edge) => edge ?? 'any').join('-')
}

function readTrack(
  { key, parts: authored, spec }: { key: string; parts: string[]; spec: ParamSpec },
  { direction, gate }: PropertySpec,
  warn: (message: string) => void,
): PropertyTrack | undefined {
  const parts = clampWaypoints(key, authored, warn)
  if (parts.some((part) => /^[+-]=/.test(part))) return readRelativeTrack({ key, parts, spec }, { direction, gate }, warn)
  const checked = parts.map((value, i) => checkedValue(parts.length === 1 ? key : `${key}[${i + 1}]`, value, spec, warn))
  const first = checked.find((value) => value !== undefined)
  if (first === undefined) return
  const values = checked.map((value) => value ?? first)
  const track = propertyTrack(key, spec, values.length === 1 ? direction : values.length, gate)
  track.values = values
  track.slots = Object.fromEntries(values.map((value, i) => [tweenPropertySlot(track.name, i + 1), value]))
  return track
}

function readRelativeTrack(
  { key, parts, spec }: { key: string; parts: string[]; spec: ParamSpec },
  { direction, gate }: PropertySpec,
  warn: (message: string) => void,
): PropertyTrack | undefined {
  if (parts.length > 1) {
    warn(`parameter "${key}": relative offsets require a scalar tween value`)
    return
  }
  const delta = tweenDelta(key, parts[0]!, spec === CUSTOM_VALUE ? 'text' : 'length', warn)
  if (!delta) return
  const track = propertyTrack(key, spec, direction, gate)
  const slot = tweenPropertySlot(track.name, 'plain')
  track.relative = { key, delta, slot: gate && spec !== CUSTOM_VALUE ? `${slot}-${gateBand(gate)}-relative` : slot }
  return track
}

function propertyTrack(
  key: string,
  spec: ParamSpec,
  kind: TweenBlockKind,
  gate: EffectSpec['gate'],
): PropertyTrack {
  const geometry = spec !== CUSTOM_VALUE
  const name = geometry ? tweenBlockId(key, kind) : `kui-tween-property-${kind}-${gateBand(gate)}-${key}`
  return {
    property: geometry ? key.replace(/^svg-/, '') : key, name, kind, values: [], slots: {},
    perfClass: geometry ? 'layout' : 'paint',
  }
}
