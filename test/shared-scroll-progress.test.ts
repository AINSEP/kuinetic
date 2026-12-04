import { describe, expect, it } from 'vitest'
import {
  circularOffset,
  clamp01,
  indexWithin,
  isPinHolding,
  normalizeStepCount,
  pinTop,
  progressBetween,
  progressFrom,
  resolveDistance,
  stepIndexAt,
  stepStateFor,
  trackTravelFor,
} from '../src/shared/scroll/progress.js'

const viewport = { width: 1000, height: 800 }

describe('clamp01 and progress clamping', () => {
  it('clamps both ends and treats NaN as not started', () => {
    expect([-0.5, 0, 0.25, 1, 7, Number.NaN].map(clamp01)).toEqual([0, 0, 0.25, 1, 1, 0])
  })

  it('progressBetween clamps at and beyond both ends', () => {
    expect([100, 200, 300, 50, 900].map((at) => progressBetween(100, 300, at))).toEqual([0, 0.5, 1, 0, 1])
  })

  it('progressBetween returns 0 for zero-length and inverted ranges', () => {
    expect(progressBetween(200, 200, 200)).toBe(0)
    expect(progressBetween(300, 100, 200)).toBe(0)
  })

  it('progressFrom clamps at and beyond both ends', () => {
    expect([0, -100, -400, 50, -900].map((top) => progressFrom(top, 400))).toEqual([0, 0.25, 1, 0, 1])
  })

  it('progressFrom returns 0 for a non-positive span', () => {
    expect(progressFrom(-100, 0)).toBe(0)
    expect(progressFrom(-100, -5)).toBe(0)
  })
})

describe('resolveDistance', () => {
  it('defaults to the box height when nothing is authored', () => {
    expect(resolveDistance(undefined, 500, viewport)).toBe(500)
    expect(resolveDistance('', 500, viewport)).toBe(500)
  })

  it('resolves px, %, vh, vw and rem against the inputs', () => {
    expect(resolveDistance('300px', 500, viewport)).toBe(300)
    expect(resolveDistance('50%', 500, viewport)).toBe(250)
    expect(resolveDistance('200vh', 500, viewport)).toBe(1600)
    expect(resolveDistance('10vw', 500, viewport)).toBe(100)
    expect(resolveDistance('2rem', 500, viewport)).toBe(32)
  })

  it('follows the viewport it is given', () => {
    expect(resolveDistance('50vh', 500, { width: 0, height: 0 })).toBe(0)
  })

  it('falls back to the box height for what it cannot convert', () => {
    expect(resolveDistance('calc(100vh - 4rem)', 500, viewport)).toBe(500)
    expect(resolveDistance('bogus', 500, viewport)).toBe(500)
  })
})

describe('pin math', () => {
  it('writes the bare offset without a step and a staggered calc with one', () => {
    expect(pinTop('0px', '0')).toBe('0px')
    expect(pinTop('var(--kui-pin-offset, 0px)', '12px')).toBe('calc(var(--kui-pin-offset, 0px) + var(--kui-i, 0) * 12px)')
    expect(pinTop('5rem', '0px')).toBe('calc(5rem + var(--kui-i, 0) * 0px)')
  })

  it('holds only strictly inside the range and while sticky resolves', () => {
    expect(([[0, true], [0.5, true], [1, true], [0.5, false]] as const).map(([p, s]) => isPinHolding(p, s))).toEqual([
      false,
      true,
      false,
      false,
    ])
  })
})

describe('step marking decisions', () => {
  it('normalises the authored step count', () => {
    expect([-2, 0, 2.4, 2.5, 3.6].map(normalizeStepCount)).toEqual([0, 0, 2, 3, 4])
  })

  it('picks the step at slice boundaries, closing the last slice', () => {
    expect([0, 0.249, 0.25, 0.5, 0.999, 1, 1.5].map((p) => stepIndexAt(p, 4))).toEqual([0, 0, 1, 2, 3, 3, 3])
  })

  it('has no index to give without steps, and one step is always 0', () => {
    expect(stepIndexAt(0.7, 0)).toBe(0)
    expect(stepIndexAt(0.7, -1)).toBe(0)
    expect(stepIndexAt(0.5, 1)).toBe(0)
  })

  it('breaks a tie at a boundary toward the later step', () => {
    expect(stepIndexAt(0.5, 2)).toBe(1)
    expect(stepIndexAt(0.3333, 3)).toBe(0)
    expect(stepIndexAt(0.34, 3)).toBe(1)
    expect(stepIndexAt(1, 3)).toBe(2)
  })

  it('wraps an index onto its own ring', () => {
    expect(([[7, 5], [-1, 5], [0, 5], [5, 5], [4, 4], [-6, 4]] as const).map(([i, n]) => indexWithin(i, n))).toEqual([2, 4, 0, 0, 0, 2])
  })

  it('places steps around the ring, an even count splitting positive', () => {
    expect([0, 1, 2, 3, 4].map((p) => circularOffset(p, 0, 5))).toEqual([0, 1, 2, -2, -1])
    expect([0, 1, 2, 3].map((p) => circularOffset(p, 0, 4))).toEqual([0, 1, 2, -1])
    expect(circularOffset(0, 4, 5)).toBe(1)
    expect(circularOffset(1, 0, 0)).toBe(0)
    expect(circularOffset(1, 0, -3)).toBe(0)
  })

  it('classifies steps before, active and after the live one', () => {
    expect(([[0, 2], [1, 2], [2, 2], [3, 2], [0, 0], [1, 0]] as const).map(([p, i]) => stepStateFor(p, i))).toEqual([
      'before',
      'before',
      'active',
      'after',
      'active',
      'after',
    ])
  })
})

describe('trackTravelFor', () => {
  it('lets an authored length win', () => {
    expect(trackTravelFor('120px', 900, 300, 500)).toBe(120)
    expect(trackTravelFor('2rem', 0, 0, 0)).toBe(32)
    expect(trackTravelFor('10vw', 900, 300, 500)).toBe(0)
  })

  it('measures self overflow first when empty or auto', () => {
    expect(trackTravelFor('', 900, 300, 500)).toBe(600)
    expect(trackTravelFor('auto', 900, 300, 500)).toBe(600)
  })

  it('falls back to the width beyond the container, never negative', () => {
    expect(trackTravelFor('auto', 900, 900, 500)).toBe(400)
    expect(trackTravelFor('auto', 900, 900, 1200)).toBe(0)
    expect(trackTravelFor('auto', 900, 900, 900)).toBe(0)
  })
})
