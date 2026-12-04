import { describe, expect, it } from 'vitest'
import { computeFrequencyBands, snapFftSize } from '../src/shared/simulation/audio.js'
import { createFluidDrop, stepFluidDrop } from '../src/shared/simulation/fluid.js'
import { spawnParticlesGrid, stepParticle, type Particle } from '../src/shared/simulation/particles.js'

const particle = (x: number, y: number, originX = x, originY = y): Particle => ({
  x, y, originX, originY, vx: 0, vy: 0, radius: 2, color: '#fff',
})

describe('stepParticle', () => {
  it('pushes away from a pointer inside the repel radius, then springs and damps', () => {
    const p = particle(50, 50)
    stepParticle(p, 52, 52, 20)
    expect(p).toEqual({
      x: 47.328730162779195, y: 47.328730162779195, originX: 50, originY: 50,
      vx: -2.671269837220809, vy: -2.671269837220809, radius: 2, color: '#fff',
    })
  })

  it('ignores a distant pointer and only springs back toward the origin', () => {
    const p = particle(80, 80, 50, 50)
    stepParticle(p, -999, -999, 20)
    expect(p.x).toBe(78.68)
    expect(p.y).toBe(78.68)
    expect(p.vx).toBe(-1.32)
    expect(p.vy).toBe(-1.32)
  })

  it('skips repulsion when the pointer is exactly on the particle or on the radius edge', () => {
    const onTop = particle(50, 50)
    stepParticle(onTop, 50, 50, 20)
    expect([onTop.x, onTop.y, onTop.vx, onTop.vy]).toEqual([50, 50, 0, 0])
    const edge = particle(50, 50)
    stepParticle(edge, 70, 50, 20)
    expect([edge.x, edge.y, edge.vx, edge.vy]).toEqual([50, 50, 0, 0])
  })

  it('keeps existing velocity, damped by 0.88, when nothing else acts', () => {
    const p = particle(50, 50)
    p.vx = 1
    p.vy = -1
    stepParticle(p, 0, 0, 0)
    expect([p.x, p.y, p.vx, p.vy]).toEqual([50.88, 49.12, 0.88, -0.88])
  })
})

describe('spawnParticlesGrid', () => {
  it('lays a wide canvas out in columns and cycles radii 1.5, 2.5, 3.5', () => {
    const ps = spawnParticlesGrid(6, '#abc', 300, 100)
    expect(ps).toHaveLength(6)
    expect(ps.map((p) => [p.x, p.y])).toEqual([
      [37.5, 25], [112.5, 25], [187.5, 25], [262.5, 25], [37.5, 75], [112.5, 75],
    ])
    expect(ps.map((p) => p.radius)).toEqual([1.5, 2.5, 3.5, 1.5, 2.5, 3.5])
    expect(ps.every((p) => p.x === p.originX && p.y === p.originY && p.vx === 0 && p.vy === 0)).toBe(true)
    expect(ps.every((p) => p.color === '#abc')).toBe(true)
  })

  it('fills a square canvas in a square grid', () => {
    const ps = spawnParticlesGrid(4, '#abc', 100, 100)
    expect(ps.map((p) => [p.x, p.y])).toEqual([[25, 25], [75, 25], [25, 75], [75, 75]])
  })

  it('returns nothing for a zero count and survives a zero-size canvas', () => {
    expect(spawnParticlesGrid(0, '#abc', 300, 100)).toEqual([])
    expect(spawnParticlesGrid(1, '#abc', 0, 0)).toEqual([
      { x: 0, y: 0, originX: 0, originY: 0, vx: 0, vy: 0, radius: 1.5, color: '#abc' },
    ])
  })
})

describe('fluid drops', () => {
  it('createFluidDrop starts at alpha 0.8 with the given style', () => {
    expect(createFluidDrop(1, 2, 3, 4, { size: 5, color: '#f00', viscosity: 0.7 })).toEqual({
      x: 1, y: 2, vx: 3, vy: 4, size: 5, alpha: 0.8, color: '#f00', viscosity: 0.7,
    })
  })

  it('stepFluidDrop moves, applies friction, decays alpha and reports expiry', () => {
    const drop = { x: 10, y: 20, vx: 5, vy: 5, size: 20, alpha: 0.8, color: '#fff' }
    expect(stepFluidDrop(drop, 0.9)).toBe(false)
    expect(drop).toEqual({ x: 15, y: 25, vx: 4.5, vy: 4.5, size: 20, alpha: 0.752, color: '#fff' })
    drop.alpha = 0.01
    expect(stepFluidDrop(drop, 0.9)).toBe(true)
    expect(drop).toEqual({ x: 19.5, y: 29.5, vx: 4.05, vy: 4.05, size: 20, alpha: 0.0094, color: '#fff' })
  })

  it('expires strictly below 0.02 and moves negative velocity', () => {
    const edge = { x: 0, y: 0, vx: 0, vy: 0, size: 1, alpha: 0.0213, color: 'c' }
    expect(stepFluidDrop(edge, 1)).toBe(false)
    expect(edge.alpha).toBe(0.020021999999999998)
    const neg = { x: 0, y: 0, vx: -2, vy: 0, size: 1, alpha: 0.8, color: 'c' }
    expect(stepFluidDrop(neg, 0.5)).toBe(false)
    expect([neg.x, neg.vx]).toEqual([-2, -1])
  })
})

describe('computeFrequencyBands', () => {
  it('splits a synthetic spectrum into band averages and overall level', () => {
    const data = new Uint8Array(128)
    data[0] = 255
    data[1] = 255
    data[5] = 128
    data[30] = 64
    expect(computeFrequencyBands(data, 44100)).toEqual({
      bass: 1,
      mid: 0.06530264279624894,
      treble: 0.003585434173669468,
      level: 0.02150735294117647,
    })
  })

  it('reads zero for empty and silent data and one for a saturated spectrum', () => {
    expect(computeFrequencyBands(new Uint8Array(0), 44100)).toEqual({ bass: 0, mid: 0, treble: 0, level: 0 })
    expect(computeFrequencyBands(new Uint8Array(64), 48000)).toEqual({ bass: 0, mid: 0, treble: 0, level: 0 })
    expect(computeFrequencyBands(new Uint8Array(64).fill(255), 48000)).toEqual({
      bass: 1, mid: 1, treble: 1, level: 1,
    })
  })

  it('counts a band with no bins under it as 0, and keeps level', () => {
    const hi = new Uint8Array(32)
    hi[31] = 255
    expect(computeFrequencyBands(hi, 48000)).toEqual({ bass: 0, mid: 0, treble: 0, level: 0.03125 })
  })

  it('honours the sample rate in the band edges', () => {
    const ramp = Uint8Array.from({ length: 16 }, (_, i) => i * 16)
    expect(computeFrequencyBands(ramp, 32000)).toEqual({
      bass: 0, mid: 0.09411764705882353, treble: 0.596078431372549, level: 0.47058823529411764,
    })
  })
})

describe('snapFftSize', () => {
  it('snaps to the nearest legal power of two and clamps at the bounds', () => {
    const inputs = [0, -5, 31, 32, 47, 48, 49, 300, 700, 1500, 2048, 5000, NaN, Infinity]
    expect(inputs.map(snapFftSize)).toEqual([32, 32, 32, 32, 32, 32, 64, 256, 512, 1024, 2048, 2048, 32, 32])
  })
})
