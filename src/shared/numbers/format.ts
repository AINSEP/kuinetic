/**
 * Counter text as pure functions: how a tweened value is formatted, and how an odometer splits a
 * digit string into rolling columns and static separators.
 *
 * `Intl.NumberFormat` is a host global (`src/shared` is lint-restricted from reading globals), so
 * the host passes in a factory for it, typed structurally so any engine's formatter fits. The web
 * binding is `(spec) => new Intl.NumberFormat(undefined, spec)`.
 */

import type { EffectParams } from '../types.js'

/** Formats `count` can render its tweened value in. */
export type CountFormat = 'number' | 'currency' | 'percent' | 'compact'

export const MAX_COUNT_DECIMALS = 6

export interface CountFormatOptions {
  format: CountFormat
  decimals: number
  currency: string
}

/** The `Intl.NumberFormat` options this module ever asks a host formatter for. */
export interface NumberFormatSpec {
  style?: 'currency' | 'percent'
  currency?: string
  notation?: 'compact'
  minimumFractionDigits?: number
  maximumFractionDigits?: number
}

/** Host-supplied formatter factory. May throw on a spec the engine rejects (a malformed currency). */
export type NumberFormatterFactory = (spec: NumberFormatSpec) => { format(value: number): string }

const COMPACT_SPEC: NumberFormatSpec = { notation: 'compact', maximumFractionDigits: 1 }

/** Count fractional places in the number's shortest decimal spelling, including exponent notation. */
function fractionPlaces(value: number): number {
  const [significand, exponent = '0'] = value.toString().split('e')
  const fraction = significand!.split('.')[1]
  return (fraction?.length ?? 0) - Number(exponent)
}

/**
 * Resolve the formatting for a whole run so its fractional width never changes mid-count.
 * For percent, shift the decimal point instead of multiplying a binary float by 100.
 */
export function countFormatOptions(from: number, to: number, params: EffectParams): CountFormatOptions {
  const format = params.text('format', 'number') as CountFormat
  const currency = params.text('currency', 'USD')
  // The empty schema default falls back to NaN here, leaving an authored zero intact.
  const explicit = params.num('decimals', Number.NaN)
  const shift = format === 'percent' ? 2 : 0
  const places = Number.isNaN(explicit)
    ? Math.max(fractionPlaces(from), fractionPlaces(to)) - shift
    : Math.round(explicit)
  return { format, currency, decimals: Math.min(MAX_COUNT_DECIMALS, Math.max(0, places)) }
}

/**
 * Format a tweened numeric value for display, sharing one formatter shape across the four
 * text-rendered count presets rather than each hand-rolling its own string building.
 *
 * @param value - Current tweened value.
 * @param options - Which display family to use, decimal precision, and currency code.
 * @param formatter - Host formatter factory, e.g. one bound to `Intl.NumberFormat`.
 * @returns The formatted string for this frame.
 * @complexity O(1) time and space (bounded by the host formatter's own cost).
 */
export function formatCount(value: number, options: CountFormatOptions, formatter: NumberFormatterFactory): string {
  const { format, decimals, currency } = options
  const digits = { minimumFractionDigits: decimals, maximumFractionDigits: decimals }
  if (format === 'currency') return formatter({ style: 'currency', currency, ...digits }).format(value)
  if (format === 'percent') return formatter({ style: 'percent', ...digits }).format(value)
  if (format === 'compact') return formatter(COMPACT_SPEC).format(value)
  return formatter(digits).format(value)
}

/**
 * Render a non-negative integer as a fixed-width digit string, so an odometer's column count
 * never changes mid-count — only the digits inside each column do.
 *
 * @param value - Non-negative integer to render.
 * @param width - Minimum digit count; shorter values are left-padded with zeros.
 * @complexity O(w) time and space in the output width.
 */
export function paddedDigits(value: number, width: number): string {
  return Math.round(Math.max(0, value)).toString().padStart(width, '0')
}

/**
 * Insert thousands separators into a fixed-width digit string, grouping from the right.
 *
 * @complexity O(n) time and space in digit count.
 */
export function groupDigits(digits: string): string {
  const groups: string[] = []
  for (let end = digits.length; end > 0; end -= 3) {
    groups.unshift(digits.slice(Math.max(0, end - 3), end))
  }
  return groups.join(',')
}

/**
 * Split a grouped digit string into its digit characters and the separators between them, so the
 * odometer can roll digits in place while leaving separators static.
 *
 * @param grouped - A grouped digit string, e.g. "12,480".
 * @returns One token per character, tagged as a rolling digit or a static separator.
 * @complexity O(n) time and space in string length.
 */
export function odometerTokens(grouped: string): { char: string; digit: boolean }[] {
  return [...grouped].map((char) => ({ char, digit: char >= '0' && char <= '9' }))
}
