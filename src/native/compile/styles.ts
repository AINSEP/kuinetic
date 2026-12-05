import type { TrackDeclaration, TrackValue } from '../../shared/motion/descriptors.js'
import { BAR_DESCRIPTOR } from '../../shared/geometry/three-d/scenes.js'
import { PROGRESS_DESCRIPTOR, SKEW_DESCRIPTOR } from '../../shared/scroll/tracks.js'
import { CSS_EXPRESSION } from './capabilities.js'
import type { ResolvedEffect } from './resolve.js'
import type { StyleChannel, StyleChannelTrack, StyleStop, StyleTrack } from './types.js'

/**
 * Shared track descriptors to native style channels, as plain data. A stop a track leaves out
 * stays out: the renderer fills that end from the host's own style, so an omitted `to` rests where
 * the element rests instead of at an invented 0 or 1.
 *
 * Properties follow what CSS's individual transform properties mean: `opacity`, `translate x [y]`,
 * `scale n` and `rotate angle`. Everything else (`transform` with perspective, filters, clips)
 * has no mapping here and is reported, which makes the step unsupported.
 */

export type Kind = 'length' | 'angle' | 'number'
type Unit = StyleChannelTrack['unit']

/** The channels a CSS property writes, in value order, and the kind of number each takes. */
const PROPERTIES: Readonly<Record<string, { channels: readonly StyleChannel[]; kind: Kind }>> = {
  opacity: { channels: ['opacity'], kind: 'number' },
  translate: { channels: ['translateX', 'translateY'], kind: 'length' },
  scale: { channels: ['scale'], kind: 'number' },
  rotate: { channels: ['rotate'], kind: 'angle' },
}

const PRIMITIVE_PROPERTIES: typeof PROPERTIES = {
  [BAR_DESCRIPTOR.id]: { channels: ['scaleX', 'scaleY'], kind: 'number' },
  [PROGRESS_DESCRIPTOR.id]: { channels: ['scaleX', 'scaleY'], kind: 'number' },
  [SKEW_DESCRIPTOR.id]: { channels: ['skewY'], kind: 'angle' },
}
const PRESET_ORIGINS: Readonly<Record<string, string>> = {
  'loading-bar': '0% 50%',
  'scroll-progress-bar': '0% 50%',
  'scroll-progress-bar-y': '50% 0%',
}

/** What `none` means per channel: the value that changes nothing. */
export const REST: Readonly<Record<StyleChannel, number>> = {
  opacity: 1, translateX: 0, translateY: 0, translateZ: 0, scale: 1, scaleX: 1, scaleY: 1, rotate: 0, skewY: 0, rotateX: 0, perspective: 600, flapScale: 1,
  color: 0x000000ff, backgroundColor: 0, borderRadius: 0,
}

export interface Quantity {
  value: number
  unit: Unit
}

const to = (unit: Unit, factor = 1) => (n: number): Quantity => ({ value: n * factor, unit })

/** Per kind, the CSS units native can place and how each converts to the channel's own unit. */
const UNITS: Readonly<Record<Kind, Readonly<Record<string, (n: number) => Quantity>>>> = {
  angle: { '': to('deg'), deg: to('deg'), turn: to('deg', 360), rad: to('deg', 180 / Math.PI), grad: to('deg', 0.9) },
  length: { '': to('px'), px: to('px'), '%': to('%') },
  number: { '': to(''), '%': to('', 0.01) },
}

/** A value, or the reason there is none. */
type Result<T> = { value: T } | { why: string }

const NUMBER = /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?/i

/** A CSS number with its unit in the channel's unit, or the reason native cannot use it. */
export function quantity(text: string, kind: Kind): Result<Quantity> {
  const trimmed = text.trim()
  const lead = NUMBER.exec(trimmed)?.[0]
  if (lead === undefined) {
    return { why: CSS_EXPRESSION.test(trimmed) ? `"${text}" is a CSS expression, which native cannot evaluate` : `"${text}" is not a number native can use` }
  }
  const unit = trimmed.slice(lead.length).toLowerCase()
  const convert = UNITS[kind][unit]
  return convert ? { value: convert(Number(lead)) } : { why: `"${text}" has unit "${unit}", which native cannot convert here` }
}

/** Space-separated words, keeping a parenthesised expression (`calc(1px + 2px)`) whole. */
function words(text: string): string[] {
  const out: string[] = ['']
  let depth = 0
  for (const char of text.trim()) {
    depth += Number(char === '(') - Number(char === ')')
    if (depth === 0 && /\s/.test(char)) {
      if (out[out.length - 1] !== '') out.push('')
    } else out[out.length - 1] += char
  }
  return out
}

/** A parameter's text: authored, then the preset's, then the track's own fallback; else the merged value. */
export function paramText(value: Extract<TrackValue, { param: string }>, effect: ResolvedEffect): string | undefined {
  if (value.fallback === undefined) return effect.params[value.param]
  return effect.spec.params[value.param] ?? effect.preset?.params?.[value.param] ?? value.fallback
}

interface Resolved {
  text: string
  /** Negation and the track's own factor. */
  sign: number
  inline: boolean
}

/** A track value as text and factors, or the reason it has no native reading. */
function resolved(value: TrackValue, effect: ResolvedEffect): Result<Resolved> {
  if ('literal' in value) return { value: { text: value.literal === 'none' ? '' : value.literal, sign: 1, inline: false } }
  if (!('param' in value)) return { why: 'a transform function or value list' }
  const text = paramText(value, effect)
  if (text === undefined) return { why: `parameter "${value.param}" is not defined` }
  return { value: { text, sign: (value.negate ? -1 : 1) * (value.scale ?? 1), inline: value.logical === 'inline' } }
}

interface Draft {
  unit: Unit | undefined
  stops: Map<number, StyleStop>
}

/** Where a declaration's stop sits along the track, 0 to 1. */
export const positions = (at: number | string | readonly (number | string)[]): number[] =>
  (Array.isArray(at) ? at : [at]).map((point) => {
    if (point === 'from') return 0
    return point === 'to' ? 1 : Number(point) / 100
  })

/** Builds one effect's channels, collecting what native cannot map. */
class Builder {
  readonly problems: string[] = []
  private readonly drafts = new Map<StyleChannel, Draft>()

  constructor(private readonly effect: ResolvedEffect) {}

  private report(message: string): void {
    const text = `"${this.effect.spec.name}": ${message}`
    if (!this.problems.includes(text)) this.problems.push(text)
  }

  /** One channel's value at some points; a zero fits any length unit, two other units cannot interpolate. */
  private place(channel: StyleChannel, parsed: Quantity, found: Resolved, at: number[]): void {
    const draft = this.drafts.get(channel) ?? { unit: undefined, stops: new Map<number, StyleStop>() }
    this.drafts.set(channel, draft)
    if (parsed.value !== 0 || parsed.unit !== 'px') {
      if (draft.unit !== undefined && draft.unit !== parsed.unit) {
        this.report(`channel "${channel}" mixes "${draft.unit}" and "${parsed.unit}", which native cannot interpolate`)
        return
      }
      draft.unit = parsed.unit
    }
    for (const point of at) draft.stops.set(point, { at: point, value: parsed.value * found.sign, ...(found.inline && { inline: true }) })
  }

  write(declaration: TrackDeclaration, at: number[]): void {
    const { property } = declaration
    const primitive = this.effect.primitive.id
    const mapping = PRIMITIVE_PROPERTIES[primitive] ?? PROPERTIES[property]
    // A literal may include several values. The shared skew track wraps its angle in skewY().
    const values = declaration.values.flatMap((value): TrackValue[] => {
      if ('literal' in value) return words(value.literal).map((literal) => ({ literal }))
      if (primitive === SKEW_DESCRIPTOR.id && 'fn' in value) return [value.arg]
      return [value]
    })
    if (!mapping || values.length > mapping.channels.length) {
      this.report(mapping ? `property "${property}" with ${values.length} values has no native style mapping yet` : `property "${property}" has no native style mapping yet`)
      return
    }
    mapping.channels.forEach((channel, i) => {
      const source = values[i] ?? { literal: 'none' }
      const found = resolved(source, this.effect)
      if ('why' in found) {
        this.report(`${found.why} (in "${property}")`)
        return
      }
      const parsed = quantity(found.value.text === '' ? String(REST[channel]) : found.value.text, mapping.kind)
      const named = 'param' in source ? 'parameter "' + source.param + '" ' : ''
      if ('why' in parsed) this.report(`${named}value ${parsed.why} (in "${property}")`)
      else this.place(channel, parsed.value, found.value, at)
    })
  }

  channels(): StyleChannelTrack[] {
    // Only a length can still be unset here: all its values were zero.
    return [...this.drafts].map(([channel, draft]) => ({
      channel,
      unit: draft.unit ?? 'px',
      stops: [...draft.stops.values()].sort((a, b) => a.at - b.at),
    }))
  }
}

/**
 * The style track for one resolved effect. `problems` name the effect and the parameter, property
 * or unit native could not map; a non-empty list means the step cannot run.
 */
export function styleTrackOf(effect: ResolvedEffect): { track: StyleTrack; problems: string[] } {
  const builder = new Builder(effect)
  // `rotate-static` animates nothing and has no track: its `angle` (unset means leave the host alone) holds the whole run.
  const fixed = effect.primitive.id === 'rotate-static' ? effect.params.angle : undefined
  if (fixed) builder.write({ property: 'rotate', values: [{ literal: fixed }] }, [0, 1])
  const stops = effect.tracks.flatMap((track) => track.stops)
  for (const stop of stops) for (const declaration of stop.declarations) builder.write(declaration, positions(stop.at))
  const rotateOrigin = effect.primitive.id === 'rotate' && effect.params.origin === 'right-angle' ? '0% 0%' : undefined
  const origin = PRESET_ORIGINS[effect.spec.name] ?? rotateOrigin
  return { track: { channels: builder.channels(), ...(origin && { origin }) }, problems: builder.problems }
}
