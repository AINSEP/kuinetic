import type { PrepareContext } from '../../core/effect-context.js'
import type { EffectSpec, EffectVariant } from '../../core/types.js'
import { decimalNumber, isSafeCssValue, validate } from '../../shared/params.js'
import { splitTopLevel } from '../../shared/parse.js'
import type { TweenPlan, TweenRead } from '../../shared/tween/model.js'
import { tweenNumeric, tweenProperty, tweenValue, withImpliedUnit } from '../../shared/tween/properties.js'
import type { TweenDelta } from '../../shared/tween/properties.js'
import { TWEEN_GROUP_WRITES } from '../../shared/tween/tracks.js'
import { gateBand } from '../../core/breakpoints.js'
import type { PropertyTrack } from './css-properties.js'

interface RelativeSlot {
  key: string
  slot: string
  delta: TweenDelta
}

interface RelativeTrack {
  name: string
  property: string
  slots: RelativeSlot[]
}

export function relativeTracks(
  variant: EffectVariant,
  read: TweenRead,
  plan: TweenPlan,
  { properties, gate }: { properties: PropertyTrack[]; gate: EffectSpec['gate'] },
): RelativeTrack[] {
  const tracks = plan.tracks.flatMap(({ group }, index) => {
    const { property, reads } = TWEEN_GROUP_WRITES[group]
    const slots = reads.flatMap(({ key, fallback }) => {
      const uniform = fallback && read.params[key] === undefined ? read.relative.get(fallback) : undefined
      const delta = read.relative.get(key) ?? uniform
      if (!delta) return []
      const slot = variant.schema![key]!.cssProperty!
      if (!gate) return [{ key, delta, slot }]
      // A gated relative endpoint belongs to its own band: the runtime writes the band's slot and
      // the plain slot the keyframes read is bound to it through the gated-vars chain, so another
      // band's tween cannot overwrite it before playback.
      const input = `${slot}-${gateBand(gate)}`
      variant.gatedVars ??= {}
      variant.gatedVars[input] = slot
      variant.params![input] = `var(${input}-relative)`
      variant.schema![input] = { ...variant.schema![key]!, cssProperty: input }
      return [{ key, delta, slot: `${input}-relative` }]
    })
    return slots.length ? [{ name: variant.keyframes![index]!, property, slots }] : []
  })
  for (const { name, property, relative } of properties) {
    if (relative) tracks.push({ name, property, slots: [relative] })
  }
  return tracks
}

/** Keep a relative track absent until a successful read, including its from-state. */
export function gateRelativeTracks(variant: EffectVariant, tracks: RelativeTrack[], gate: EffectSpec['gate']): void {
  if (tracks.length === 0) return
  variant.keyframeGates = Object.fromEntries(tracks.map(({ name }) => {
    const ready = gate ? `--${name}-ready-${gateBand(gate)}` : `--${name}-ready`
    // A local value prevents a nested tween from inheriting an ancestor's readiness.
    variant.params![ready] = 'none'
    variant.schema![ready] = { type: 'keyword', keywords: ['none'], default: 'none', cssProperty: ready }
    return [name, ready]
  }))
}

function filterValue(key: string, rendered: string, identity: string): string | undefined {
  const prefix = `${key}(`
  const functions = splitTopLevel(rendered, ' ').filter((part) => part.startsWith(prefix))
  if (functions.length > 1) return undefined
  return functions[0]?.slice(prefix.length, -1) ?? identity
}

function rotateValue(rendered: string): string | undefined {
  const parts = splitTopLevel(rendered, ' ')
  const axis = parts.slice(0, -1).join(' ')
  return axis === '' || axis === 'z' || axis === '0 0 1' ? parts.at(-1) : undefined
}

function scaleValue(key: string, rendered: string): string | undefined {
  const [x, y = x] = splitTopLevel(rendered, ' ')
  return key === 'scale-y' ? y : x
}

function currentValue(key: string, property: string, style: CSSStyleDeclaration): string | undefined {
  const rendered = style.getPropertyValue(property).trim()
  const entry = tweenProperty(key)
  if (!entry) return rendered || undefined
  const { group, identity } = entry
  if (rendered === '' || rendered === 'none') return identity
  if (group === 'translate') return splitTopLevel(rendered, ' ')[['x', 'y', 'z'].indexOf(key)] ?? identity
  if (group === 'scale') return scaleValue(key, rendered)
  if (group === 'rotate') return rotateValue(rendered)
  if (group === 'filter') return filterValue(key, rendered, identity)
  return rendered
}

function addDelta(base: string, { operator, amount }: TweenDelta): string | undefined {
  const start = tweenNumeric(base)
  const offset = tweenNumeric(amount)!
  if (!start || start.unit !== offset.unit) return `calc(${base} ${operator} ${amount})`
  const sum = String(operator === '+' ? start.magnitude + offset.magnitude : start.magnitude - offset.magnitude)
  const number = decimalNumber(sum)
  if (number !== undefined) return `${number}${offset.unit}`
}

const CUSTOM_TYPES = [
  ['number', 'scale'], ['length', 'left'], ['angle', 'rotate'], ['time', 'animation-delay'],
] as const

function customEndpoint(base: string, delta: TweenDelta, css?: typeof CSS): string | undefined {
  const start = tweenNumeric(base)
  const offset = tweenNumeric(delta.amount)!
  if (start && Boolean(start.unit) !== Boolean(offset.unit)) return
  const value = addDelta(base, delta)
  if (!value || !isSafeCssValue(value)) return
  const syntax = CUSTOM_TYPES.find(([type]) => validate(`1${offset.unit}`, { type, default: '', cssProperty: '' }).ok)
  if (!syntax) return
  const [type, property] = syntax
  const compatible = start
    ? validate(`1${start.unit}`, { type, default: '', cssProperty: '' }).ok
    : css?.supports?.(property, value)
  if (compatible) return value
}

function endpoint(key: string, current: string, delta: TweenDelta, css?: typeof CSS): string | undefined {
  if (key.startsWith('--')) return customEndpoint(current, delta, css)
  const length = { type: 'length', default: '', cssProperty: '' } as const
  const normalize = tweenProperty(key)
    ? (value: string) => tweenValue(key, value, () => {})
    : (value: string) => {
      const result = validate(withImpliedUnit(value, length.type), length)
      if (result.ok) return result.value
    }
  const base = normalize(current)
  const value = base === undefined ? undefined : addDelta(base, delta)
  if (value !== undefined) return normalize(value)
}

function resolveTrack(track: RelativeTrack, style: CSSStyleDeclaration, ctx: PrepareContext): string[] | undefined {
  const values: string[] = []
  const css = (ctx.win as Window & typeof globalThis).CSS
  for (const { key, delta } of track.slots) {
    const current = currentValue(key, track.property, style)
    const value = current === undefined ? undefined : endpoint(key, current, delta, css)
    if (value === undefined) {
      ctx.warn(`parameter "${key}": cannot resolve a relative tween from the current ${track.property}`)
      return
    }
    values.push(value)
  }
  return values
}

/** Resolve every endpoint against the same resting style before writing any CSS input. */
export function resolveRelative(el: Element, tracks: RelativeTrack[], ctx: PrepareContext): Map<string, string> {
  const resolved = new Map<string, string>()
  if (tracks.length === 0) return resolved
  const style = ctx.win.getComputedStyle(el)
  const results = tracks.map((track) => resolveTrack(track, style, ctx))
  tracks.forEach(({ property, slots }, index) => {
    const values = results[index]
    if (!values) return
    slots.forEach(({ slot }, i) => ctx.style.set(slot, values[i]!))
    resolved.set(property, values[0]!)
  })
  return resolved
}
