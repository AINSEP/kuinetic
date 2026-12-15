import { describe, expect, it } from 'vitest'
import { seededRandom, staggerOffsetsMs, staggerRanks, staggerStepMs } from '../src/shared/stagger.js'
import { staggerRanks as webStaggerRanks } from '../src/core/stagger.js'

it('eases budgeted gaps while preserving the first and last ranked starts', () => {
  const ranks = [3, 1, 2, 2]
  expect(staggerOffsetsMs(ranks, { spread: 600, staggerEase: 'linear' })).toEqual([600, 200, 400, 400])
  expect(staggerOffsetsMs(ranks, { spread: 600, staggerEase: 'ease-in' })).toEqual([600, 200, 326.143, 326.143])
  expect(staggerOffsetsMs([0], { spread: 600, staggerEase: 'ease-out' })).toEqual([0])
  expect(staggerOffsetsMs([0, 1, 2], { cascade: 90, staggerEase: 'ease-out' })).toEqual([0, 90, 180])
})

describe('shared staggerRanks', () => {
  it('is the same function the web shim exports', () => {
    expect(webStaggerRanks).toBe(staggerRanks)
  })

  it('returns nothing for an empty group', () => {
    expect(staggerRanks(0, 'start')).toEqual([])
  })

  it('keeps the fixed permutation when no randomness is supplied', () => {
    expect(staggerRanks(6, 'random')).toEqual([0, 5, 4, 1, 2, 3])
  })

  it('shuffles from a seeded source, reproducibly', () => {
    expect(staggerRanks(6, 'random', [], { random: seededRandom(7) })).toEqual([4, 1, 2, 3, 5, 0])
    expect(staggerRanks(6, 'random', [], { random: seededRandom(7) })).toEqual([4, 1, 2, 3, 5, 0])
  })

  it('clamps a source that returns exactly 1', () => {
    expect(staggerRanks(6, 'random', [], { random: () => 1 })).toEqual([0, 1, 2, 3, 4, 5])
  })

  it('ranks over DOM index when the host supplies only randomness', () => {
    expect(staggerRanks(4, 'end', [], { random: () => 0 })).toEqual([3, 2, 1, 0])
  })

  it('ties grid ranks on symmetric cells', () => {
    expect(staggerRanks(4, 'center', [], { cols: 2 })).toEqual([0.707, 0.707, 0.707, 0.707])
    expect(staggerRanks(6, 'center', [], { cols: 3 })).toEqual([1.118, 0.5, 1.118, 1.118, 0.5, 1.118])
    expect(staggerRanks(6, 'edges', [], { cols: 3 })).toEqual([0, 0.618, 0, 0, 0.618, 0])
  })

  it('warns and falls back for a grid point without cols', () => {
    const warnings: string[] = []
    expect(staggerRanks(3, { x: 0, y: 0 }, warnings)).toEqual([0, 1, 2])
    expect(warnings).toHaveLength(1)
  })
})

describe('seededRandom', () => {
  it('draws a fixed sequence in [0, 1)', () => {
    const next = seededRandom(42)
    expect([next(), next(), next()]).toEqual([0.6011037519201636, 0.44829055899754167, 0.8524657934904099])
  })
})

describe('numeric stagger offsets', () => {
  it('spreads a budget over the largest rank', () => {
    expect(staggerOffsetsMs([0, 1, 2], { spread: 600 })).toEqual([0, 300, 600])
    expect(staggerOffsetsMs([0, 1, 2, 3], { spread: 100 })).toEqual([0, 33.333, 66.667, 100])
  })

  it('has no gaps when every rank is zero', () => {
    expect(staggerStepMs({ spread: 600 }, 0)).toBe(0)
    expect(staggerOffsetsMs([0, 0], { spread: 600 })).toEqual([0, 0])
    expect(staggerOffsetsMs([], { spread: 600 })).toEqual([])
  })

  it('multiplies a cascade step, and defaults to no offset', () => {
    expect(staggerOffsetsMs([0, 1, 2], { cascade: 90 })).toEqual([0, 90, 180])
    expect(staggerOffsetsMs([0, 1, 2], {})).toEqual([0, 0, 0])
  })

  it('lets spread win over cascade', () => {
    expect(staggerStepMs({ spread: 100, cascade: 90 }, 2)).toBe(50)
  })
})
