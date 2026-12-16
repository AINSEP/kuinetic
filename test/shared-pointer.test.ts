// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { Registry } from '../src/core/registry.js'
import { registerGestures } from '../src/effects/gestures/index.js'
import { registerInteraction } from '../src/effects/catalog/interaction.js'
import { cursorDotTarget, distanceSampler, hostLocalPoint, sampleDistanceMove } from '../src/shared/pointer/cursor.js'
import {
  CURSOR_FOLLOW_DESCRIPTOR,
  CURSOR_TRAIL_DESCRIPTOR,
  POINTER_PRESET_DESCRIPTORS,
  TILT_3D_DESCRIPTOR,
  TILT_PARALLAX_DESCRIPTOR,
} from '../src/shared/pointer/descriptors.js'
import { magneticTarget } from '../src/shared/pointer/magnetic.js'
import { focusTiltAngles, layerOffset, parallaxOffset, tiltAngles } from '../src/shared/pointer/tilt.js'

const rect = { left: 100, top: 100, width: 100, height: 100 }
const size = { width: 200, height: 100 }

describe('magneticTarget', () => {
  it('rests at zero on the centre and outside the radius', () => {
    expect(magneticTarget({ x: 150, y: 150 }, rect, 120, 0.35)).toEqual({ x: 0, y: 0 })
    expect(magneticTarget({ x: 300, y: 150 }, rect, 120, 0.35)).toEqual({ x: 0, y: 0 })
  })
  it('treats the radius as exclusive', () => {
    expect(magneticTarget({ x: 270, y: 150 }, rect, 120, 0.35)).toEqual({ x: 0, y: 0 })
  })
  it('pulls by strength inside the radius', () => {
    expect(magneticTarget({ x: 190, y: 130 }, rect, 120, 0.35)).toEqual({ x: 14, y: -7 })
    expect(magneticTarget({ x: 190, y: 130 }, rect, 120, 0.6)).toEqual({ x: 24, y: -12 })
  })
})

describe('tilt and parallax', () => {
  it('tilts by nothing at the centre and the full angle at the corners', () => {
    expect(tiltAngles({ x: 100, y: 50 }, size, 14)).toEqual({ rotateY: 0, rotateX: -0 })
    expect(tiltAngles({ x: 0, y: 0 }, size, 14)).toEqual({ rotateY: -14, rotateX: 14 })
    expect(tiltAngles({ x: 200, y: 100 }, size, 14)).toEqual({ rotateY: 14, rotateX: -14 })
  })
  it('does not clamp a pointer outside the element', () => {
    expect(tiltAngles({ x: 400, y: -50 }, size, 14)).toEqual({ rotateY: 42, rotateX: 28 })
  })
  it('reads a zero-size element or a zero angle as flat', () => {
    expect(tiltAngles({ x: 5, y: 5 }, { width: 0, height: 0 }, 14)).toEqual({ rotateY: 0, rotateX: -0 })
    expect(tiltAngles({ x: 200, y: 0 }, size, 0)).toEqual({ rotateY: 0, rotateX: 0 })
  })
  it('settles a focused element half way', () => {
    expect(focusTiltAngles(14)).toEqual({ rotateX: -7, rotateY: 7 })
  })
  it('offsets parallax by strength from the centre', () => {
    expect(parallaxOffset({ x: 100, y: 50 }, size, 24)).toEqual({ x: 0, y: 0 })
    expect(parallaxOffset({ x: 200, y: 100 }, size, 24)).toEqual({ x: 24, y: 24 })
    expect(parallaxOffset({ x: 5, y: 5 }, { width: 0, height: 0 }, 24)).toEqual({ x: 0, y: 0 })
  })
  it('scales the offset per layer depth', () => {
    const offset = parallaxOffset({ x: 150, y: 25 }, size, 24)
    expect(offset).toEqual({ x: 12, y: -12 })
    expect(layerOffset(offset, 0)).toEqual({ x: 0, y: -0 })
    expect(layerOffset(offset, 0.5)).toEqual({ x: 6, y: -6 })
    expect(layerOffset(offset, 2)).toEqual({ x: 24, y: -24 })
    expect(layerOffset(offset, -1)).toEqual({ x: -12, y: 12 })
  })
})

describe('cursor offsets', () => {
  it('maps a viewport point into the scrolled, bordered host', () => {
    const host = { scrollLeft: 20, scrollTop: 7, clientLeft: 2, clientTop: 1 }
    expect(hostLocalPoint({ x: 130, y: 90 }, { left: 100, top: 50, width: 10, height: 10 }, host)).toEqual({ x: 48, y: 46 })
  })
  it('targets the pointer, or the rect centre only when snapping to a rect', () => {
    expect(cursorDotTarget({ x: 5, y: 6 }, rect, false)).toEqual({ x: 5, y: 6 })
    expect(cursorDotTarget({ x: 5, y: 6 }, undefined, true)).toEqual({ x: 5, y: 6 })
    expect(cursorDotTarget({ x: 5, y: 6 }, rect, true)).toEqual({ x: 150, y: 150 })
  })
})

describe('distanceSampler', () => {
  function run(spacing: number, moves: [number, number][]) {
    const out: number[][] = []
    const sampler = distanceSampler(spacing, (point) => out.push([point.x, point.y]))
    for (const [x, y] of moves) sampler.move({ x, y })
    return out
  }
  it('emits the landing point first, then one point per spacing crossed', () => {
    expect(run(10, [[0, 0], [25, 0]])).toEqual([[0, 0], [10, 0], [20, 0]])
  })
  it('carries the remainder across small moves', () => {
    expect(run(10, [[0, 0], [4, 0], [8, 0], [12, 0]])).toEqual([[0, 0], [10, 0]])
  })
  it('caps a single move at four points', () => {
    expect(run(10, [[0, 0], [100, 0]])).toEqual([[0, 0], [10, 0], [20, 0], [30, 0], [40, 0]])
  })
  it('emits nothing for a move that goes nowhere', () => {
    expect(run(10, [[0, 0], [0, 0]])).toEqual([[0, 0]])
  })
  it('follows a diagonal path', () => {
    expect(run(5, [[0, 0], [6, 8]])).toEqual([[0, 0], [3, 4], [6, 8]])
  })
  it('advances the same spacing with explicit state for a host that cannot retain a closure', () => {
    const emit = (point: { x: number; y: number }) => points.push(point)
    const points: { x: number; y: number }[] = []
    const sample = { spacing: 10, emit }
    expect(sampleDistanceMove(undefined, { x: 2, y: 3 }, 0, sample)).toBe(0)
    expect(sampleDistanceMove({ x: 2, y: 3 }, { x: 8, y: 3 }, 0, sample)).toBe(6)
    expect(sampleDistanceMove({ x: 8, y: 3 }, { x: 14, y: 3 }, 6, sample)).toBe(2)
    expect(points).toEqual([{ x: 2, y: 3 }, { x: 12, y: 3 }])
  })
  it('starts over after a reset', () => {
    const out: number[][] = []
    const sampler = distanceSampler(10, (point) => out.push([point.x, point.y]))
    sampler.move({ x: 0, y: 0 })
    sampler.reset()
    sampler.move({ x: 50, y: 50 })
    sampler.move({ x: 60, y: 50 })
    expect(out).toEqual([[0, 0], [50, 50], [60, 50]])
  })
})

describe('descriptors and registry parity', () => {
  const registry = registerInteraction(registerGestures(new Registry()))
  const properties = (id: string) =>
    Object.fromEntries(Object.entries(registry.getPrimitive(id)!.parameters).map(([name, spec]) => [name, spec.cssProperty]))

  it('lists the eight pointer names in catalog order', () => {
    expect(POINTER_PRESET_DESCRIPTORS.map((preset) => preset.name)).toEqual([
      'cursor-trail',
      'tilt-3d',
      'tilt-parallax',
      'cursor-follow',
      'cursor-lag',
      'cursor-label',
      'cursor-spotlight',
      'cursor-invert',
    ])
  })
  it('describes the pointer primitives', () => {
    expect(CURSOR_TRAIL_DESCRIPTOR.channels).toEqual(['position', 'isolation', 'subtree'])
    expect(Object.keys(CURSOR_TRAIL_DESCRIPTOR.parameters)).toEqual(['images', 'spacing'])
    expect(TILT_3D_DESCRIPTOR.channels).toEqual(['skew', 'transition'])
    expect(Object.keys(TILT_3D_DESCRIPTOR.parameters)).toEqual(['maxAngle', 'perspective'])
    expect(TILT_PARALLAX_DESCRIPTOR.channels).toEqual(['translate'])
    expect(Object.keys(CURSOR_FOLLOW_DESCRIPTOR.parameters)).toEqual([
      'stiffness', 'damping', 'mass', 'label', 'over', 'match', 'snap', 'dot-class',
    ])
    expect(CURSOR_FOLLOW_DESCRIPTOR.timelines).toEqual(['time', 'pointer'])
    expect(CURSOR_FOLLOW_DESCRIPTOR.activations).toEqual(['load', 'manual'])
    expect(CURSOR_FOLLOW_DESCRIPTOR.perfClass).toBe('continuous')
    expect(CURSOR_FOLLOW_DESCRIPTOR.reducedMotion).toBe('disable')
  })
  it('registers the descriptors\' own custom properties, unnamespaced for JS primitives', () => {
    expect(properties('tilt-3d')).toEqual({ maxAngle: '--kui-max-angle', perspective: '--kui-perspective' })
    expect(properties('tilt-parallax')).toEqual({ strength: '--kui-strength' })
    expect(properties('cursor-trail')).toEqual({ images: '', spacing: '' })
    expect(properties('cursor-follow')).toEqual({
      stiffness: '--kui-stiffness',
      damping: '--kui-damping',
      mass: '--kui-mass',
      label: '--kui-label',
      over: '--kui-cursor-over',
      match: '--kui-cursor-match',
      snap: '--kui-cursor-snap',
      'dot-class': '--kui-cursor-class',
    })
    expect(properties('magnetic')).toEqual({
      stiffness: '--kui-stiffness',
      damping: '--kui-damping',
      mass: '--kui-mass',
      radius: '--kui-radius',
      strength: '--kui-strength',
    })
  })
})
