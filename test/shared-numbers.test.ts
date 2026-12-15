import { describe, expect, it } from 'vitest'
import { formatCount, groupDigits, odometerTokens, paddedDigits } from '../src/shared/numbers/format.js'
import type { CountFormat, NumberFormatSpec } from '../src/shared/numbers/format.js'
import {
  COUNT_STEP_MS,
  easeOutCubic,
  reconcileTokens,
  resolveEasing,
  tweenStep,
  tweenTiming,
  tweenValue,
} from '../src/shared/numbers/playback.js'

const options = (format: CountFormat, decimals = 2, currency = 'USD') => ({ format, decimals, currency })
const spy = () => {
  const specs: NumberFormatSpec[] = []
  return { specs, factory: (spec: NumberFormatSpec) => (specs.push(spec), { format: (value: number) => `<${String(value)}>` }) }
}
const flat = (text: string) => text.replace(/\s/g, ' ')
const german = (spec: NumberFormatSpec) => new Intl.NumberFormat('de-DE', spec)

describe('formatCount', () => {
  it('asks the host formatter for the spec of each family', () => {
    const cases: [CountFormat, NumberFormatSpec][] = [
      ['number', { minimumFractionDigits: 2, maximumFractionDigits: 2 }],
      ['currency', { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 2 }],
      ['percent', { style: 'percent', minimumFractionDigits: 2, maximumFractionDigits: 2 }],
      ['compact', { notation: 'compact', maximumFractionDigits: 1 }],
    ]
    for (const [format, spec] of cases) {
      const { specs, factory } = spy()
      expect(formatCount(1234.5, options(format), factory)).toBe('<1234.5>')
      expect(specs).toEqual([spec])
    }
  })

  it('formats through an injected locale formatter', () => {
    expect(formatCount(1234.5, options('number', 1), german)).toBe('1.234,5')
    expect(flat(formatCount(-1234.5, options('currency', 2, 'EUR'), german))).toBe('-1.234,50 €')
    expect(flat(formatCount(0.256, options('percent', 0), german))).toBe('26 %')
    expect(formatCount(-12345, options('compact'), german)).toBe('-12.345')
  })

  it('lets a formatter that rejects the spec propagate', () => {
    const reject = (): never => { throw new RangeError('bad currency') }
    expect(() => formatCount(1, options('currency', 2, 'US'), reject)).toThrow('bad currency')
  })
})

describe('digit helpers', () => {
  it('pads, rounds and clamps to a fixed width', () => {
    expect([paddedDigits(42, 5), paddedDigits(-3, 2), paddedDigits(7.6, 1), paddedDigits(12345, 3), paddedDigits(0, 0)])
      .toEqual(['00042', '00', '8', '12345', '0'])
  })

  it('groups from the right in threes', () => {
    expect(['', '1', '123', '1234', '1234567', '000042'].map(groupDigits))
      .toEqual(['', '1', '123', '1,234', '1,234,567', '000,042'])
  })

  it('tags digits and separators', () => {
    expect(odometerTokens('12,480')).toEqual([
      { char: '1', digit: true },
      { char: '2', digit: true },
      { char: ',', digit: false },
      { char: '4', digit: true },
      { char: '8', digit: true },
      { char: '0', digit: true },
    ])
    expect(odometerTokens('')).toEqual([])
  })
})

describe('easing and interpolation', () => {
  it('clamps and eases out', () => {
    expect([easeOutCubic(-1), easeOutCubic(0), easeOutCubic(0.25), easeOutCubic(0.5), easeOutCubic(1), easeOutCubic(2)])
      .toEqual([0, 0, 0.578125, 0.875, 1, 1])
  })

  it('interpolates without clamping the ratio', () => {
    expect([tweenValue(0, 10, 20), tweenValue(0.25, 10, 20), tweenValue(0.5, 20, 10), tweenValue(1, 10, 20), tweenValue(2, 0, 10)])
      .toEqual([10, 12.5, 15, 20, 20])
  })

  it('resolves keywords, beziers and linear, clamping the input', () => {
    const ignore = () => {}
    const linear = resolveEasing('linear', ignore)
    expect([linear(-1), linear(0.5), linear(3)]).toEqual([0, 0.5, 1])
    const inOut = resolveEasing('ease-in-out', ignore)
    expect([inOut(0), inOut(0.5), inOut(1)]).toEqual([0, 0.5, 1])
    expect(resolveEasing('cubic-bezier(0, 0, 1, 1)', ignore)(0.5)).toBe(0.5)
    expect(resolveEasing('back-out', ignore)(0.5)).toBeCloseTo(1.0874006702187315, 10)
    expect(resolveEasing('ease', ignore)(0.5)).toBeCloseTo(0.8024033876954126, 10)
  })

  it('defaults to ease-out, warning only for an authored easing it cannot map', () => {
    const warnings: string[] = []
    expect(resolveEasing(undefined, (message) => warnings.push(message))).toBe(easeOutCubic)
    expect(warnings).toEqual([])
    expect(resolveEasing('steps(4)', (message) => warnings.push(message))).toBe(easeOutCubic)
    expect(resolveEasing('steps(4)')).toBe(easeOutCubic)
    expect(warnings).toEqual(['easing "steps(4)" has no JS equivalent for a JS-driven tween — using the default ease-out'])
  })
})

describe('tween timing and steps', () => {
  it('collapses to one millisecond under reduced motion and clamps negatives', () => {
    expect(tweenTiming(1600, 200, false)).toEqual({ durationMs: 1600, delayMs: 200 })
    expect(tweenTiming(1600, 200, true)).toEqual({ durationMs: 1, delayMs: 200 })
    expect(tweenTiming(-5, -5, false)).toEqual({ durationMs: 0, delayMs: 0 })
  })

  it('advances one step per call and completes at the boundary', () => {
    const linear = (t: number) => t
    expect(COUNT_STEP_MS).toBe(16)
    expect(tweenStep(0, { from: 0, to: 100, durationMs: 160, easing: linear })).toEqual({ elapsedMs: 16, value: 10, done: false })
    expect(tweenStep(144, { from: 0, to: 100, durationMs: 160, easing: linear })).toEqual({ elapsedMs: 160, value: 100, done: true })
    expect(tweenStep(160, { from: 0, to: 100, durationMs: 160, easing: linear })).toEqual({ elapsedMs: 176, value: 100, done: true })
    expect(tweenStep(0, { from: 5, to: 9, durationMs: 0, easing: linear })).toEqual({ elapsedMs: 16, value: 9, done: true })
    expect(tweenStep(0, { from: 0, to: 100, durationMs: 1, easing: linear })).toEqual({ elapsedMs: 16, value: 100, done: true })
    const eased = tweenStep(0, { from: 0, to: 100, durationMs: 160, easing: easeOutCubic })
    expect(eased.value).toBeCloseTo(27.1, 10)
    expect(eased.done).toBe(false)
  })
})

describe('reconcileTokens', () => {
  const tokens = (text: string) => Array.from(text, (c, i) => ({ c, i }))
  const match = (value: string, previous: string) =>
    reconcileTokens(value, tokens(previous), (token) => token.c).map(({ char, survivor }) => [char, survivor?.i])

  it('reuses the previous tokens when a digit is added', () => {
    expect(match('12,480', '1,248')).toEqual([['1', 0], ['2', 2], [',', 1], ['4', 3], ['8', 4], ['0', undefined]])
  })

  it('drops the unmatched previous tokens when a digit is removed', () => {
    expect(match('1,248', '12,480')).toEqual([['1', 0], [',', 2], ['2', 1], ['4', 3], ['8', 4]])
  })

  it('hands each previous token out once, so repeats create new tokens', () => {
    expect(match('11', '1')).toEqual([['1', undefined], ['1', 0]])
    expect(match('1,000', '1,000')).toEqual([['1', 0], [',', 1], ['0', 2], ['0', 3], ['0', 4]])
  })

  it('handles empty input on either side', () => {
    expect(match('', '12')).toEqual([])
    expect(match('9', '')).toEqual([['9', undefined]])
  })
})
