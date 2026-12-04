import { preparePathGeometry } from '../../src/native/path/geometry'
import { sampleArcLength } from '../../src/shared/path/arc-length'

describe('native SVG path geometry', () => {
  const warn = jest.fn()
  const tableFor = (path: string) => preparePathGeometry(path, { warn })

  beforeEach(() => warn.mockClear())

  it('samples halfway along a 100-point line using plain table data', () => {
    const table = tableFor('M0 0 L100 0')!
    expect(table.length).toBe(100)
    expect(JSON.parse(JSON.stringify(table))).toEqual(table)
    expect(sampleArcLength(table, 0.5)).toEqual({ x: 50, y: 0, angle: 0 })
    expect(warn).not.toHaveBeenCalled()
  })

  it('reaches the apex of a radius-50 semicircle within 0.05 points and degrees', () => {
    const table = tableFor('M0 0 A50 50 0 0 1 100 0')!
    const { x, y, angle } = sampleArcLength(table, 0.5)
    expect(Math.abs(table.length - 50 * Math.PI)).toBeLessThan(0.05)
    expect(Math.hypot(x - 50, y + 50)).toBeLessThan(0.05)
    expect(Math.abs(angle)).toBeLessThan(0.05)
  })

  it('jumps without interpolating between relative or absolute contours', () => {
    for (const path of ['M0 0 L10 0 M100 0 L110 0', 'm0 0 h10 m90 0 h10']) {
      const table = tableFor(path)!
      expect(table.length).toBe(20)
      expect(sampleArcLength(table, 0.495).x).toBeCloseTo(9.9, 10)
      expect(sampleArcLength(table, 0.5)).toEqual({ x: 100, y: 0, angle: 0 })
      expect(sampleArcLength(table, 0.505).x).toBeCloseTo(100.1, 10)
      expect(sampleArcLength(table, 1)).toEqual({ x: 110, y: 0, angle: 0 })
    }
  })

  it('samples quadratic and smooth continuation commands', () => {
    const table = tableFor('M0 0 Q5 0 10 0 T20 0')!
    expect(table.length).toBe(20)
    const pose = sampleArcLength(table, 0.75)
    expect(pose.x).toBeCloseTo(15, 10)
    expect(pose).toMatchObject({ y: 0, angle: 0 })
  })

  it('keeps forward tangents around a zero-length segment and a closepath', () => {
    const table = tableFor('M0 0 L0 0 V10 Z')!
    expect(table.length).toBe(20)
    expect(sampleArcLength(table, 0.25)).toEqual({ x: 0, y: 5, angle: 90 })
    expect(sampleArcLength(table, 0.75)).toEqual({ x: 0, y: 5, angle: -90 })
  })

  it.each(['', 'M0 0 L2 2 X', 'M0 0 Z 1', 'M0 0 L10', 'M8 5', 'M0 0 L0 0', 'M0 0 L1e309 0'])(
    'warns once and leaves no travel table for %j',
    (path) => {
      expect(tableFor(path)).toBeUndefined()
      expect(warn).toHaveBeenCalledTimes(1)
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('motion-path: SVG path'))
    },
  )

  it('coarsens a long path to 1,024 samples and still reaches its endpoint', () => {
    const table = tableFor('M0 0 H100000')!
    expect(table.samples).toHaveLength(1024)
    expect(sampleArcLength(table, 0.5).x).toBeCloseTo(50000)
    expect(sampleArcLength(table, 1)).toEqual({ x: 100000, y: 0, angle: 0 })
  })

  it('compiles the sampler as a worklet with no geometry dependency in its closure', () => {
    const worklet = sampleArcLength as typeof sampleArcLength & {
      __workletHash: number
      __closure?: readonly unknown[]
    }
    expect(typeof worklet.__workletHash).toBe('number')
    const captures = worklet.__closure ?? []
    expect(captures.filter((value) => typeof value !== 'function' || !value.name.startsWith('cov_'))).toEqual([])
  })
})

it('seeks the asymmetric 100 by 10 elliptical arc by distance', () => {
  const table = preparePathGeometry('M100 0 A100 10 0 0 1 0 10', { warn: jest.fn() })!
  // Independent integration of sqrt((100 sin(t))² + (10 cos(t))²) over [0, π/2].
  expect(table.length).toBeCloseTo(101.599, 2)
  expect(sampleArcLength(table, 0.5).x).toBeCloseTo(50.77, 1)
})
