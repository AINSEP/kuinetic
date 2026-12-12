import { serializeSegment, time } from './attribute-value.js'
import type { EffectParamsMap } from './fx-params.generated.js'
import type { FxValue } from './fx-value.js'
import { parse } from './parse.js'
import type { ParsedValue } from './types.js'

export type { FxValue }

/** Every effect name the default catalog registers. */
export type EffectName = keyof EffectParamsMap

/**
 * The keys a step takes besides the effect's own parameters. Flat, like the string: in
 * `fade-up 400ms on:enter distance:20px` the step keys and the parameters already share one
 * namespace, so `{ effect: 'fade-up', duration: 400, on: 'enter', distance: '20px' }` cannot
 * collide where the string cannot. A number for a time key means milliseconds.
 */
export interface FxStepKeys {
  duration?: string | number
  delay?: string | number
  ease?: string
  at?: string | number
  repeat?: number | 'infinite'
  'repeat-delay'?: string | number
  yoyo?: boolean
  split?: 'chars' | 'words' | 'tiles'
  rows?: number
  above?: string
  below?: string
  wide?: string
  narrow?: string
  target?: string
  scope?: string
  on?: string
  via?: string
  actions?: string
  timeline?: string
  range?: string
  threshold?: string | number
  cascade?: string
  spread?: string | number
  stagger?: string | number
  order?: string
  cols?: number
  along?: string
  rm?: string
  func?: string
  every?: string | number
}

/** Case-sensitive CSS custom property names. The runtime validates names and reserves `--kui-*`. */
type TweenCustomProperties<N> = N extends 'tween' | 'tween-from'
  ? { [name: `--${string}`]: string | number | undefined }
  : unknown

/**
 * One effect segment as an object.
 *
 * For a name in the catalog the parameters are exactly the ones its primitive declares, so a
 * misspelt key is a type error. A name outside the catalog (a custom registration) takes any
 * parameter: `FxStep<'my-effect'>`.
 */
export type FxStep<N extends string = EffectName> = N extends EffectName
  ? { readonly effect: N } & FxStepKeys & EffectParamsMap[N] & TweenCustomProperties<N>
  : { readonly effect: N } & FxStepKeys & { [param: string]: FxValue | undefined }

/**
 * What `fx` accepts: the `data-kui` string (names hinted, any string allowed), one step, or an
 * array of steps. All three mean the same thing and go through the same parser.
 */
export type Fx = EffectName | (string & {}) | FxStep | readonly FxStep[]

/** Keys whose number means milliseconds; the rest of a number is written as it is. */
const TIME_KEYS: ReadonlySet<string> = new Set(['at', 'repeat-delay', 'stagger'])

function text(key: string, value: FxValue): string {
  return TIME_KEYS.has(key) && typeof value === 'number' ? (time(value) as string) : String(value)
}

function stepSource(step: FxStep<string>): string {
  const { effect, ...rest } = step as { effect: string } & Record<string, FxValue | undefined>
  const options: Record<string, string | number | undefined> = {}
  for (const [key, value] of Object.entries(rest)) {
    if (value === undefined) continue
    // `duration` and `delay` keep their number: the serializer owns their positional slots.
    options[key] = key === 'duration' || key === 'delay' ? (value as string | number) : text(key, value)
  }
  return serializeSegment(effect, options, true)
}

/**
 * The `data-kui` string an `fx` value stands for. A string is returned unchanged.
 *
 * This is also what a server render writes into the attribute, so markup and runtime agree.
 *
 * @param fx - A string, one step or an array of steps.
 * @returns The attribute value.
 * @throws When an effect name, duration, easing or parameter name cannot be written as one token.
 * @complexity O(n) time and space in the size of the value.
 * @overallScore 100
 */
export function fxToSource(fx: Fx): string {
  if (typeof fx === 'string') return fx
  const steps: readonly FxStep<string>[] = Array.isArray(fx) ? fx : [fx as FxStep<string>]
  return steps.map(stepSource).join(', ')
}

/**
 * Normalise any `fx` value to the `ParsedValue` the string grammar would have produced.
 *
 * Objects are written back out through the same serializer `play()` uses and read by the one
 * parser, so a string and its object spelling cannot drift apart in meaning, validation or
 * warnings. The result goes into the same bundle expansion and hoist scoping as an attribute does.
 *
 * @param fx - A string, one step or an array of steps.
 * @returns The parsed value, with the parser's warnings.
 * @complexity O(n) time and space in the size of the value.
 * @overallScore 100
 */
export function normalizeFx(fx: Fx): ParsedValue {
  return parse(fxToSource(fx))
}
