import { describe, expect, it } from 'vitest'
import { cssEasingValue, springEasingSamples, staticEasingValue } from '../src/shared/easing.js'

describe('shared easing — numeric samples', () => {
  it('returns the stops the linear() curve is written from', () => {
    const samples = springEasingSamples('spring()')!
    expect(cssEasingValue('spring()')).toBe(`linear(${samples.join(', ')})`)
  })

  it('starts exactly at 0 and ends exactly at 1', () => {
    for (const token of ['spring()', 'spring(bounce:0.5)', 'spring(stiffness:180 damping:40)']) {
      const samples = springEasingSamples(token)!
      expect(samples[0]).toBe(0)
      expect(samples.at(-1)).toBe(1)
      expect(samples.length).toBeGreaterThanOrEqual(17)
    }
  })

  it('overshoots for a bouncy spring and stays monotone for a damped one', () => {
    expect(Math.max(...springEasingSamples('spring(bounce:0.6)')!)).toBeGreaterThan(1)
    expect(Math.max(...springEasingSamples('spring(stiffness:180 damping:60)')!)).toBeLessThanOrEqual(1)
  })

  it('is undefined for anything that is not a spring token', () => {
    expect(springEasingSamples('ease-out')).toBeUndefined()
    expect(springEasingSamples('back-out')).toBeUndefined()
  })
})

describe('shared easing — static values', () => {
  it('resolves keywords, functions and springs without a stylesheet', () => {
    expect(staticEasingValue('ease-out')).toBe('ease-out')
    expect(staticEasingValue('cubic-bezier(0.1, 0.2, 0.3, 0.4)')).toBe('cubic-bezier(0.1, 0.2, 0.3, 0.4)')
    expect(staticEasingValue('spring()')).toMatch(/^linear\(/)
  })

  it('leaves a kUInetic keyword to the host', () => {
    expect(staticEasingValue('back-out')).toBeUndefined()
    expect(cssEasingValue('back-out')).toBe('var(--kui-ease-back-out, ease-out)')
  })
})
