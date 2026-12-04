import { describe, expect, it } from 'vitest'
import { buildArcLengthTable, sampleArcLength } from '../src/shared/path/arc-length.js'

const line = { length: 10, sample: (distance: number) => ({ x: distance, y: 0, angle: 0 }) }

describe('arc-length table', () => {
  it('uses cumulative distance across differently sized segments and clamps progress', () => {
    const table = buildArcLengthTable([
      line,
      { length: 30, sample: (distance) => ({ x: 10, y: distance, angle: 90 }) },
    ])!
    expect(table.length).toBe(40)
    for (const progress of [-1, 0, Number.NaN]) {
      expect(sampleArcLength(table, progress)).toEqual({ x: 0, y: 0, angle: 0 })
    }
    expect(sampleArcLength(table, 0.125)).toEqual({ x: 5, y: 0, angle: 0 })
    expect(sampleArcLength(table, 0.25)).toEqual({ x: 10, y: 0, angle: 90 })
    expect(sampleArcLength(table, 0.5)).toEqual({ x: 10, y: 10, angle: 90 })
    for (const progress of [1, 2, Infinity]) {
      expect(sampleArcLength(table, progress)).toEqual({ x: 10, y: 30, angle: 90 })
    }
  })

  it.each([170, -170])('interpolates from %s° along the short way through ±180°', (angle) => {
    const table = buildArcLengthTable([{
      length: 4,
      sample: (distance) => ({ x: -distance, y: 0, angle: distance === 0 ? angle : -angle }),
    }])!
    expect(sampleArcLength(table, 0.5)).toEqual({ x: -2, y: 0, angle: -180 })
  })

  it('skips zero-length segments without asking for a tangent', () => {
    const table = buildArcLengthTable([{
      length: 0,
      sample: () => { throw new Error('a zero-length segment must never be sampled') },
    }, line])!
    expect(sampleArcLength(table, 0)).toEqual({ x: 0, y: 0, angle: 0 })
  })

  it('reserves two endpoints per segment within the sample cap', () => {
    expect(buildArcLengthTable(Array(512).fill(line))?.samples).toHaveLength(1024)
    expect(buildArcLengthTable(Array(513).fill(line))).toBeUndefined()
  })

  it('returns no table for an empty path, invalid length or invalid pose', () => {
    expect(buildArcLengthTable([])).toBeUndefined()
    expect(buildArcLengthTable([{ ...line, length: Infinity }])).toBeUndefined()
    expect(buildArcLengthTable([line, { ...line, length: -1 }])).toBeUndefined()
    expect(buildArcLengthTable([{
      length: 10,
      sample: () => ({ x: 0, y: 0, angle: Number.NaN }),
    }])).toBeUndefined()
  })
})
