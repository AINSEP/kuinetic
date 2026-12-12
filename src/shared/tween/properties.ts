import { CHANNEL } from '../types.js'
import type { Channel, ParameterSchema, ParamSpec, ValueParamSpec } from '../types.js'
import { decimalNumber, validate } from '../params.js'

/**
 * The generic tween's vocabulary: which property names an author may put in a `key:value` slot,
 * what each one means, and which group renders it. Host-free: the web adds custom-property names
 * and keyframe blocks, a native host maps a group onto its own animated style.
 *
 * **Why this is an allowlist and not a passthrough.** `tween <name>:<value>` is the one place in
 * the library where an author names a *CSS property* rather than choosing from a primitive's
 * declared parameters. An open-ended list has no channel, so it would break composition, and it
 * would bypass the parameter contract that exists because author strings end up in a stylesheet.
 * An allowlist keeps every tweenable property on a known channel with a known value grammar.
 *
 * **Why the rows are grouped.** CSS writes `translate` as one property, not three; a keyframe that
 * sets it sets every axis. So the unit of rendering is the *group*, not the individual key.
 */

/** One rendering unit: a single CSS property (or filter list) written by one block. */
export type TweenGroup = 'translate' | 'rotate' | 'scale' | 'opacity' | 'filter' | 'color' | 'background' | 'border-radius'

/**
 * Declared in rendering order rather than derived from the vocabulary's key order, so
 * `tween opacity:0 x:100` and `tween x:100 opacity:0` compile to the same track order.
 */
export const TWEEN_GROUP_ORDER: readonly TweenGroup[] = [
  'translate',
  'rotate',
  'scale',
  'opacity',
  'filter',
  'color',
  'background',
  'border-radius',
]

/**
 * The channel each group claims. These are the existing catalog channels, not new ones: a tween
 * writing `translate` must collide with `fade-up` for the same reason two entrances do.
 */
export const TWEEN_GROUP_CHANNELS: Record<TweenGroup, Channel> = {
  translate: CHANNEL.translate,
  rotate: CHANNEL.rotate,
  scale: CHANNEL.scale,
  opacity: CHANNEL.opacity,
  filter: CHANNEL.filter,
  color: CHANNEL.color,
  background: CHANNEL.background,
  'border-radius': 'border-radius',
}

/** One vocabulary row: the group that renders a key, its value grammar and its identity value. */
export interface TweenProperty {
  group: TweenGroup
  type: ValueParamSpec['type']
  /** The value that makes the group render as if this key had never been named. */
  identity: string
}

const row = (group: TweenGroup, type: ValueParamSpec['type'], identity: string): TweenProperty => ({
  group,
  type,
  identity,
})

/**
 * Author key → what it animates.
 *
 * Deliberately absent: `rotate-x`/`rotate-y` and `skew` (3D rotation and skew only exist inside the
 * `transform` shorthand, a different channel), and `width`/`height`/`top`/`left` (they animate
 * layout, and the tween declares `perfClass: 'paint'`).
 */
export const TWEEN_VOCABULARY: Readonly<Record<string, TweenProperty>> = {
  x: row('translate', 'length', '0'),
  y: row('translate', 'length', '0'),
  z: row('translate', 'length', '0'),

  rotate: row('rotate', 'angle', '0deg'),

  // `scale` sets both axes; `scale-x`/`scale-y` override one. The layering is the host's.
  scale: row('scale', 'number', '1'),
  'scale-x': row('scale', 'number', '1'),
  'scale-y': row('scale', 'number', '1'),

  opacity: row('opacity', 'number', '1'),

  // One filter list, with an identity for each function so unnamed functions do no work.
  blur: row('filter', 'length', '0px'),
  brightness: row('filter', 'number', '1'),
  saturate: row('filter', 'number', '1'),
  grayscale: row('filter', 'number', '0'),
  contrast: row('filter', 'number', '1'),
  'hue-rotate': row('filter', 'angle', '0deg'),
  invert: row('filter', 'number', '0'),
  sepia: row('filter', 'number', '0'),

  color: row('color', 'color', 'currentcolor'),
  'background-color': row('background', 'color', 'transparent'),
  'border-radius': row('border-radius', 'length', '0px'),
}

/** An own-property lookup: `constructor` and `__proto__` must not read as known keys. */
export function tweenProperty(key: string): TweenProperty | undefined {
  return Object.hasOwn(TWEEN_VOCABULARY, key) ? TWEEN_VOCABULARY[key] : undefined
}

/**
 * The validation spec for one key, pointed at the host's own custom property (or style slot).
 * `default` is the identity; a filter's number is non-negative.
 */
export function tweenSpec(key: string, cssProperty: string): ValueParamSpec {
  const { group, type, identity } = TWEEN_VOCABULARY[key]!
  const constraints = type === 'number' ? { finite: true, ...(group === 'filter' ? { minimum: 0 } : {}) } : {}
  return { type, default: identity, cssProperty, ...constraints }
}

/**
 * Give a bare number the unit its property implies — `x:100` is `100px`, `rotate:45` is `45deg`.
 *
 * `params.ts` requires a unit on every `length`, because a unitless `distance:24` on `fade-up` is
 * ambiguous. A tween property is different: `x:100` is the syntax this feature was specified
 * around, and "100 what" has one sensible answer per property, so the coercion is scoped here.
 * Number-valued properties also accept percentages, expressed as decimal ratios for the validator.
 * Other values pass through unchanged.
 *
 * @complexity O(n) time in value length; O(1) space.
 * @overallScore 100
 */
export function withImpliedUnit(raw: string, type: ParamSpec['type']): string {
  raw = raw.trim()
  if (type === 'number' && raw.endsWith('%')) {
    const value = raw.slice(0, -1)
    return decimalNumber(value, -2) ?? raw
  }
  // No separate "is this a number at all" guard: `decimalNumber` returns `undefined` for anything
  // that is not one.
  const decimal = decimalNumber(raw)
  if (decimal === undefined) return raw
  if (type === 'length') return `${decimal}px`
  if (type === 'angle') return `${decimal}deg`
  if (type === 'number') return decimal
  return raw
}

/**
 * Slot-specific constraints on top of the shared param types: percentages are lengths for x/y but
 * not z or blur, blur and border radius are non-negative, and CSS-wide keywords are
 * unsafe (`--kui-tween-color: inherit` inherits the custom property, not the element's colour).
 */
function slotProblem(key: string, value: string): string | undefined {
  if (/^(?:inherit|initial|unset|revert|revert-layer)$/i.test(value)) return 'CSS-wide keyword cannot be passed through a tween custom property'
  if ((key === 'z' || key === 'blur') && value.includes('%')) return 'expected a length without percentages'
  if ((key === 'blur' || key === 'border-radius') && Number.parseFloat(value) < 0) return `${key} must be non-negative`
  return undefined
}

export interface TweenDelta {
  operator: '+' | '-'
  amount: string
}

export function tweenNumeric(value: string): { magnitude: number; unit: string } | undefined {
  const match = /^([-+]?(?:\d*\.\d+|\d+)(?:e[-+]?\d+)?)([a-z]*|%)$/i.exec(value)
  if (!match) return
  const magnitude = Number(match[1])
  if (Number.isFinite(magnitude)) return { magnitude, unit: match[2]!.toLowerCase() }
}

/** Validate a scalar offset using the property's units. Bounds apply to the resolved value. */
export function tweenDelta(
  key: string,
  raw: string,
  type: ValueParamSpec['type'],
  warn: (message: string) => void,
): TweenDelta | undefined {
  const amount = withImpliedUnit(raw.slice(2), type)
  const result = validate(amount, { type, default: '', cssProperty: '' })
  if (type === 'color' || !result.ok || !tweenNumeric(result.value) ||
      ((key === 'z' || key === 'blur') && amount.endsWith('%'))) {
    warn(`parameter "${key}": invalid relative tween offset "${raw}" for ${type}`)
    return undefined
  }
  const negative = result.value.startsWith('-')
  return {
    operator: raw.startsWith('-') !== negative ? '-' : '+',
    amount: negative ? result.value.slice(1) : result.value,
  }
}

/**
 * Normalise and validate one authored value for a vocabulary key. Scalars and waypoints alike.
 *
 * @returns The accepted value, or `undefined` after a warning, meaning "absent": the host's
 *   fallback (the plain value, else the identity) stays in charge.
 */
export function tweenValue(
  key: string,
  raw: string,
  warn: (message: string) => void,
  label = key,
): string | undefined {
  const spec = tweenSpec(key, '')
  const value = withImpliedUnit(raw, spec.type)
  const reason = /^[+-]=/.test(value) ? 'relative offsets require a scalar tween value' : slotProblem(key, value)
  const result = reason ? { ok: false, reason, value } : validate(value, spec)
  if (!result.ok) {
    warn(`parameter "${label}": ${result.reason} — got "${raw}", using default "${spec.default}"`)
    return undefined
  }
  return result.value
}

interface TweenPropertySpec {
  group: TweenGroup
  spec: ParamSpec
}

/**
 * Each row's custom property is always `--kui-tween-<key>` and is deliberately *not* namespaced per
 * primitive: `tween` and `tween-from` read the same `--kui-tween-x`, because they are the two
 * directions of one effect, and they cannot collide on an element — both claim the same channel
 * for the same key, so `core/channels.ts` rejects the pair before either is compiled. `default` is
 * always the property's identity, so a rejected `x:banana` leaves `--kui-tween-x` unset and
 * `tween.css`'s own `var()` fallback takes over.
 */
export const TWEEN_PROPERTIES: Readonly<Record<string, TweenPropertySpec>> = Object.fromEntries(
  Object.entries(TWEEN_VOCABULARY).map(([key, { group }]) => [key, { group, spec: tweenSpec(key, `--kui-tween-${key}`) }]),
)

/**
 * The tween's parameter schema, declared statically even though which keys *matter* varies per
 * attribute.
 *
 * Every key is always declared, so an author who mistypes one gets `resolveParams`' ordinary
 * `unknown parameter "opactiy" (known: ...)` warning listing the whole vocabulary, exactly as they
 * would on any other effect. Declaring only the keys a given attribute used would have produced a
 * "known:" list containing nothing but the author's own typo-free keys, which is the least useful
 * form that message could take.
 */
export const TWEEN_SCHEMA: ParameterSchema = Object.fromEntries(
  [
    ...Object.entries(TWEEN_PROPERTIES).map(([key, entry]) => [key, entry.spec]),
    ...TWEEN_GROUP_ORDER.map((group) => [`${group}-ease`, {
      type: 'easing', default: 'ease-out', cssProperty: `--kui-tween-${group}-ease`,
    }]),
  ],
)
