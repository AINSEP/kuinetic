import { describe, expect, it } from 'vitest'
import {
  asTransform, cameraOf, columnCentres, compose, IDENTITY, lengths, lens, lineBounds, matrixOf,
  pixelOf, placeOf, samePlace, scaleOf, scaling, translation,
} from '../src/shared/carousel/geometry.js'
import type { LineInput } from '../src/shared/carousel/geometry.js'
import {
  clamp, degreesOf, keywordOf, MODEL_AXES, resolveModelSettings,
} from '../src/shared/geometry/three-d/model.js'

describe('column interpolation', () => {
  const centres = [0, 100, 250]

  it('interpolates places to pixels at the ends, the middle and past the edges', () => {
    expect([-1, 0, 0.5, 1, 1.5, 2, 3].map(place => pixelOf(centres, place)))
      .toEqual([0, 0, 50, 100, 175, 250, 250])
  })

  it('inverts pixels to places and clamps onto the column', () => {
    expect([-10, 0, 50, 100, 175, 250, 400].map(pixel => placeOf(centres, pixel)))
      .toEqual([0, 0, 0.5, 1, 1.5, 2, 2])
  })

  it('answers 0 when there is no span, and never divides by a zero span', () => {
    expect(pixelOf([], 1)).toBe(0)
    expect(pixelOf([5], 1)).toBe(0)
    expect(placeOf([5], 1)).toBe(0)
    expect(placeOf([0, 0], 3)).toBe(1)
  })

  it('lays centres down a column from heights and gap', () => {
    expect(columnCentres([100, 60, 40], 10)).toEqual([0, 90, 150])
    expect(columnCentres([], 10)).toEqual([])
  })
})

describe('line bounds', () => {
  const base: LineInput = { stride: 100, cycle: 1000, width: 300, height: 200, perspective: 1600, rise: -36, depth: 70 }

  it('bounds a looping line, forward depth', () => {
    expect(lineBounds(base)).toEqual({
      riseRatio: -0.36, depthRatio: 0.7, low: -400, high: 400, fade: 100, height: 308, end: 400, loops: true,
    })
  })

  it('mirrors for a negative depth', () => {
    expect(lineBounds({ ...base, depth: -70 })).toEqual({
      riseRatio: -0.36, depthRatio: -0.7, low: -400, high: 400, fade: 100, height: 308, end: 400, loops: true,
    })
  })

  it('pulls the near side in when perspective is short', () => {
    const bounds = lineBounds({ ...base, perspective: 100 })
    expect(bounds.low).toBe(-71.42857142857143)
    expect(bounds.fade).toBe(71.42857142857143)
    expect(bounds.high).toBe(400)
  })

  it('gives a line too short to loop bounds no card reaches', () => {
    expect(lineBounds({ ...base, cycle: 400 })).toEqual({
      riseRatio: -0.36, depthRatio: 0.7, low: -1000000, high: 1000000, fade: 100, height: 308, end: 100, loops: false,
    })
  })

  it('floors a zero stride at one pixel and handles zero depth', () => {
    expect(lineBounds({ ...base, stride: 0, cycle: 10 })).toEqual({
      riseRatio: -36, depthRatio: 70, low: -4, high: 4, fade: 1, height: 11000, end: 4, loops: true,
    })
    expect(lineBounds({ ...base, depth: 0 }).low).toBe(-400)
  })
})

describe('glide matrices', () => {
  it('reads computed transforms in all three spellings', () => {
    expect(matrixOf('none')).toEqual([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1])
    expect(IDENTITY).toEqual(matrixOf('none'))
    expect(matrixOf('matrix(1, 2, 3, 4, 5, 6)')).toEqual([1, 2, 0, 0, 3, 4, 0, 0, 0, 0, 1, 0, 5, 6, 0, 1])
    expect(matrixOf('matrix3d(1,0,0,0,0,1,0,0,0,0,1,0,9,8,7,1)')).toEqual([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 9, 8, 7, 1])
  })

  it('reads lengths and scale with missing parts as defaults', () => {
    expect(lengths('10px 20px 30px')).toEqual([10, 20, 30])
    expect(lengths('10px')).toEqual([10, 0, 0])
    expect(lengths('')).toEqual([0, 0, 0])
    expect(scaleOf('none')).toEqual([1, 1])
    expect(scaleOf('2')).toEqual([2, 2])
    expect(scaleOf('2 3')).toEqual([2, 3])
    expect(scaleOf('0')).toEqual([1, 1])
  })

  it('composes, translates, scales and spells matrices', () => {
    expect(compose(translation(1, 2, 3), scaling(2, 3))).toEqual([2, 0, 0, 0, 0, 3, 0, 0, 0, 0, 1, 0, 1, 2, 3, 1])
    expect(compose()).toEqual(IDENTITY)
    expect(lens(500)[11]).toBe(-0.002)
    expect(asTransform(translation(1, 2))).toBe('matrix3d(1,0,0,0,0,1,0,0,0,0,1,0,1,2,0,1)')
  })

  it('builds the camera and its undoing', () => {
    const input = { left: 10, top: 20, pivotX: 50, pivotY: 40, originX: 60, originY: 30, scaleX: 2, scaleY: 0.5, distance: 800 }
    const camera = cameraOf(input)
    expect(camera.forward).toEqual([2, 0, 0, 0, 0, 0.5, 0, 0, -0.1, -0.06875, 1, -0.00125, -60, 30, 0, 1])
    expect(camera.inverse).toEqual([0.5, 0, 0, 0, 0, 2, 0, 0, 0.08750000000000001, 0.0625, 1, 0.00125, 30, -60, 0, 1])
  })

  it('is the identity with no scale and no perspective', () => {
    const camera = cameraOf({ left: 10, top: 20, pivotX: 50, pivotY: 40, originX: 60, originY: 30, scaleX: 1, scaleY: 1, distance: 0 })
    expect(camera.forward).toEqual(IDENTITY)
    expect(camera.inverse).toEqual(IDENTITY)
  })

  it('treats sub-pixel and rounding differences as the same place', () => {
    const at = translation(5, 5, 5)
    expect(samePlace(at, translation(5.4, 5, 5))).toBe(true)
    expect(samePlace(at, translation(5, 5, 5.6))).toBe(false)
    expect(samePlace(scaling(1, 1), scaling(1.0005, 1))).toBe(true)
    expect(samePlace(scaling(1, 1), scaling(1.01, 1))).toBe(false)
  })
})

describe('model options', () => {
  it('parses angles in every unit and falls back otherwise', () => {
    expect(['90', '90deg', '0.25turn', '-1turn', '1rad', '100grad', ' 45DEG '].map(v => degreesOf(v, 7)))
      .toEqual([90, 90, 90, -360, 57.29577951308232, 90, 45])
    expect(['abc', '1e3', '1.2.3deg', '45px', ''].map(v => degreesOf(v, 7))).toEqual([7, 7, 7, 7, 7])
    expect(Object.is(degreesOf('-0', 7), -0)).toBe(true)
  })

  it('clamps and picks keywords', () => {
    expect([clamp(5, 0, 3), clamp(-5, 0, 3), clamp(2, 0, 3)]).toEqual([3, 0, 2])
    expect([keywordOf('x', MODEL_AXES, 'y'), keywordOf('q', MODEL_AXES, 'y')]).toEqual(['x', 'y'])
  })

  it('resolves defaults', () => {
    expect(resolveModelSettings({ src: '', spin: '0deg', axis: 'y', tilt: '0deg', light: 'studio' }))
      .toEqual({ src: '', spinDeg: 0, axis: 'y', tiltDeg: 0, light: 'studio' })
  })

  it('resolves overrides', () => {
    expect(resolveModelSettings({ src: '/a.glb', spin: '0.5turn', axis: 'z', tilt: '20deg', light: 'rim' }))
      .toEqual({ src: '/a.glb', spinDeg: 180, axis: 'z', tiltDeg: 20, light: 'rim' })
  })

  it('clamps tilt and falls back on invalid values', () => {
    expect(resolveModelSettings({ src: 's', spin: '1rad', axis: 'x', tilt: '120deg', light: 'flat' }))
      .toEqual({ src: 's', spinDeg: 57.29577951308232, axis: 'x', tiltDeg: 80, light: 'flat' })
    expect(resolveModelSettings({ src: 's', spin: '', axis: 'w', tilt: '-3turn', light: 'neon' }))
      .toEqual({ src: 's', spinDeg: 0, axis: 'y', tiltDeg: -80, light: 'studio' })
    expect(resolveModelSettings({ src: 's', spin: 'x', axis: '', tilt: 'x', light: 'key' }))
      .toEqual({ src: 's', spinDeg: 0, axis: 'y', tiltDeg: 0, light: 'key' })
  })
})
