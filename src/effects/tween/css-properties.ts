import { validate } from '../../core/params.js'
import type { Cleanup, EffectSpec, ParamSpec, ParameterSchema } from '../../core/types.js'
import { TWEEN_GEOMETRY_PARAMS } from '../../shared/tween/descriptors.js'
import { tweenStops } from '../../shared/tween/tracks.js'
import type { TweenBlockKind } from '../../shared/tween/tracks.js'
import { clampWaypoints, readWaypoints } from '../../shared/tween/waypoints.js'
import type { TweenDirection } from '../../shared/tween/model.js'
import { withImpliedUnit } from './properties.js'

const CUSTOM_VALUE: ParamSpec = { type: 'text', default: '', cssProperty: '' }
const CUSTOM_NAME = /^--[-\w\u0080-\u{10ffff}]+$/u
const CSS_WIDE = /^(?:inherit|initial|unset|revert|revert-layer)$/i

export interface PropertyTrack {
  property: string
  name: string
  rule: string
  slots: Record<string, string>
}

function propertyFor(key: string): string | undefined {
  if (Object.hasOwn(TWEEN_GEOMETRY_PARAMS, key)) return key.replace(/^svg-/, '')
  if (CUSTOM_NAME.test(key) && !key.startsWith('--kui-')) return key
}

function checkedValue(key: string, raw: string, spec: ParamSpec, warn: (message: string) => void): string | undefined {
  const result = validate(withImpliedUnit(raw, spec.type), spec)
  if (result.ok && !CSS_WIDE.test(result.value) && !result.value.includes('\\')) return result.value
  warn(`parameter "${key}": ${result.reason ?? 'unsupported CSS value'} — got "${raw}"`)
}

function makeTrack(
  property: string,
  kind: TweenBlockKind,
  values: string[],
  gate: EffectSpec['gate'],
): PropertyTrack {
  // Keep conditional tracks on their own input slots. The compiler can install both at once.
  const band = [gate?.above, gate?.below, gate?.wide, gate?.narrow].map((edge) => edge ?? 'any').join('-')
  const name = `kui-tween-property-${kind}-${band}-${property}`
  const slots: Record<string, string> = {}
  const frames = tweenStops(kind).flatMap(({ at, values: step }) => {
    if (step === null) return []
    const index = step === 'plain' ? 0 : step - 1
    const slot = `--${name}-${index}`
    slots[slot] = values[index]!
    const selector = typeof at === 'number' ? `${at}%` : at
    return [`${selector} { ${property}: var(${slot}); }`]
  })
  return { property, name, slots, rule: `@keyframes ${name} { ${frames.join(' ')} }` }
}

/** Extend the web tween with length-valued geometry and site-defined CSS properties. */
export function readPropertyTracks(
  direction: TweenDirection,
  gate: EffectSpec['gate'],
  params: Record<string, string>,
  warn: (message: string) => void,
): { tracks: PropertyTrack[]; schema: ParameterSchema } {
  const tracks: PropertyTrack[] = []
  const schema: ParameterSchema = {}
  for (const [key, raw] of Object.entries(params)) {
    const property = propertyFor(key)
    if (!property) continue
    delete params[key]
    const track = readTrack(key, raw, { property, direction, gate }, warn)
    if (!track) continue
    tracks.push(track)
    for (const [slot, value] of Object.entries(track.slots)) {
      // Text slots are applied via CSSOM at setup. Declaring them here also lets the compiler
      // see which inputs two same-channel sequence steps would share.
      params[slot] = value
      schema[slot] = { ...CUSTOM_VALUE, cssProperty: slot }
    }
  }
  return { tracks, schema }
}

function readTrack(
  key: string,
  raw: string,
  { property, direction, gate }: { property: string; direction: TweenDirection; gate: EffectSpec['gate'] },
  warn: (message: string) => void,
): PropertyTrack | undefined {
  const spec = TWEEN_GEOMETRY_PARAMS[key] ?? CUSTOM_VALUE
  const parts = clampWaypoints(key, readWaypoints(raw), warn)
  const checked = parts.map((value, i) => checkedValue(parts.length === 1 ? key : `${key}[${i + 1}]`, value, spec, warn))
  const first = checked.find((value) => value !== undefined)
  if (first === undefined) return
  return makeTrack(property, parts.length === 1 ? direction : parts.length, checked.map((value) => value ?? first), gate)
}

interface InstalledRule {
  style: HTMLStyleElement
  users: number
}

const rootRules = new WeakMap<Document | ShadowRoot, Map<string, InstalledRule>>()

function sheetRoot(el: Element): Document | ShadowRoot {
  const root = el.getRootNode()
  return 'host' in root ? root as ShadowRoot : el.ownerDocument
}

/** Only CSS identifiers enter the stylesheet text. Values are written through the style ledger. */
export function installPropertyRule(el: Element, track: PropertyTrack): Cleanup {
  const root = sheetRoot(el)
  let rules = rootRules.get(root)
  if (!rules) {
    rules = new Map()
    rootRules.set(root, rules)
  }
  let installed = rules.get(track.name)
  if (!installed) {
    const style = el.ownerDocument.createElement('style')
    style.textContent = track.rule
    const container = 'host' in root ? root : root.head
    container.append(style)
    installed = { style, users: 0 }
    rules.set(track.name, installed)
  }
  installed.users++
  return () => {
    if (--installed.users === 0) {
      installed.style.remove()
      rules.delete(track.name)
    }
  }
}
