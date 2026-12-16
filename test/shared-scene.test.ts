import { describe, expect, it } from 'vitest'
import {
  buildStepTransforms,
  lerp,
  parseTransitionValue,
  parseWindow,
  stepLocalProgress,
} from '../src/shared/scene/scenes.js'
import {
  cameraLayerDepth,
  cameraScrollProgress,
  cameraTravel,
  computeLayerTransform,
  parseDepth,
  pointerTarget,
  stageTiltFor,
  stepTilt,
} from '../src/shared/scene/camera.js'

describe('scene step windows', () => {
  it('reads from and to independently, each defaulting to its own end', () => {
    expect(parseWindow('scene-step from:.2 to:0.8')).toEqual([0.2, 0.8])
    expect(parseWindow('')).toEqual([0, 1])
    expect(parseWindow('scene-step to:0.4')).toEqual([0, 0.4])
    expect(parseWindow('scene-step from:0.6 xfrom:0.1')).toEqual([0.6, 1])
    expect(parseWindow('scene-step from:0 to:1')).toEqual([0, 1])
  })

  it('falls back to the default, not a clamp, for unreadable or out-of-range ends', () => {
    expect(parseWindow('scene-step from:5 to:-1')).toEqual([0, 1])
    expect(parseWindow('scene-step from:banana to:')).toEqual([0, 1])
  })

  it('leaves an inverted window for the host to ignore', () => {
    expect(parseWindow('scene-step from:1 to:0')).toEqual([1, 0])
  })
})

describe('transition values', () => {
  it('parses unitless and unit-carrying ends', () => {
    expect(parseTransitionValue('0->1')).toEqual({ from: 0, to: 1, unit: '' })
    expect(parseTransitionValue('40px->0px')).toEqual({ from: 40, to: 0, unit: 'px' })
    expect(parseTransitionValue('0->100px')).toEqual({ from: 0, to: 100, unit: 'px' })
    expect(parseTransitionValue('50%->-50%')).toEqual({ from: 50, to: -50, unit: '%' })
    expect(parseTransitionValue('10EM->0')).toEqual({ from: 10, to: 0, unit: 'EM' })
    expect(parseTransitionValue('0->1x')).toEqual({ from: 0, to: 1, unit: 'x' })
    expect(parseTransitionValue(' 1 -> 2 ')).toEqual({ from: 1, to: 2, unit: '' })
    expect(parseTransitionValue('0->0')).toEqual({ from: 0, to: 0, unit: '' })
  })

  it('answers null for missing, arrowless or non-numeric text', () => {
    for (const bad of ['1', 'a->1', '1->b', '', null, undefined]) {
      expect(parseTransitionValue(bad)).toBeNull()
    }
  })

  it('interpolates linearly', () => {
    expect(lerp(10, 20, 0.5)).toBe(15)
    expect(lerp(0, 100, 0)).toBe(0)
    expect(lerp(5, 5, 0.3)).toBe(5)
    expect(lerp(0, -40, 0)).toBe(0)
  })
})

describe('step local progress', () => {
  it('is 0 at and before the window opens, 1 at and after it closes', () => {
    expect(stepLocalProgress([0.2, 0.6], 0)).toBe(0)
    expect(stepLocalProgress([0.2, 0.6], 0.2)).toBe(0)
    expect(stepLocalProgress([0.2, 0.6], 0.1)).toBe(0)
    expect(stepLocalProgress([0.2, 0.6], 0.6)).toBe(1)
    expect(stepLocalProgress([0.2, 0.6], 1)).toBe(1)
  })

  it('interpolates inside the window', () => {
    expect(stepLocalProgress([0.2, 0.6], 0.4)).toBe(0.5000000000000001)
    expect(stepLocalProgress([0, 1], 0.25)).toBe(0.25)
  })

  it('reads 0 for an empty or inverted window and for NaN progress', () => {
    expect(stepLocalProgress([0.5, 0.5], 0.7)).toBe(0)
    expect(stepLocalProgress([0.8, 0.2], 0.5)).toBe(0)
    expect(stepLocalProgress([0, 1], NaN)).toBe(0)
  })
})

describe('step transforms', () => {
  const cfg = {
    range: [0, 1] as [number, number],
    x: { from: 0, to: 100, unit: 'px' },
    y: { from: 40, to: 0, unit: 'px' },
    scale: { from: 0.8, to: 1, unit: '' },
  }

  it('lists x, y then scale at the local progress', () => {
    expect(buildStepTransforms(cfg, 0.5)).toBe('translateX(50px) translateY(20px) scale(0.9)')
    expect(buildStepTransforms(cfg, 0)).toBe('translateX(0px) translateY(40px) scale(0.8)')
    expect(buildStepTransforms(cfg, 1)).toBe('translateX(100px) translateY(0px) scale(1)')
  })

  it('skips absent and null channels, and ignores opacity', () => {
    expect(buildStepTransforms({ range: [0, 1] }, 0.5)).toBe('')
    expect(buildStepTransforms({ range: [0, 1], x: null, y: { from: 0, to: -20, unit: '%' } }, 0.25)).toBe(
      'translateY(-5%)',
    )
    expect(buildStepTransforms({ range: [0, 1], scale: { from: 1, to: 2, unit: '' } }, 0.5)).toBe('scale(1.5)')
    expect(buildStepTransforms({ range: [0, 1], opacity: { from: 0, to: 1, unit: '' } }, 0.5)).toBe('')
    expect(buildStepTransforms({ range: [0, 1], x: { from: 0, to: -10, unit: 'px' } }, 0)).toBe('translateX(0px)')
  })
})

describe('camera depth and layer transform', () => {
  it('keeps the numeric projection in lockstep with the authored depth and full-band push', () => {
    expect(cameraTravel(0.5, 0, 1000)).toBe(500)
    expect(cameraTravel(0.5, 0.5, 1000)).toBe(550)
    expect(cameraLayerDepth(-100, 550)).toBe(175)
    expect(computeLayerTransform(-100, 550)).toBe('translate3d(0, 0, 175px)')
  })

  it('parses a depth, 0 when missing or unreadable', () => {
    expect(parseDepth()).toBe(0)
    expect(parseDepth(null)).toBe(0)
    expect(parseDepth('')).toBe(0)
    expect(parseDepth('250px')).toBe(250)
    expect(parseDepth('-40px')).toBe(-40)
    expect(parseDepth('deep')).toBe(0)
    expect(parseDepth('12.5')).toBe(12.5)
  })

  it('offsets a layer by its depth plus half the camera travel', () => {
    expect(computeLayerTransform(100, 50)).toBe('translate3d(0, 0, 125px)')
    expect(computeLayerTransform(-200, 0)).toBe('translate3d(0, 0, -200px)')
    expect(computeLayerTransform(-100, 400)).toBe('translate3d(0, 0, 100px)')
  })

  it('adds the tilt when either axis is non-zero, never for zero', () => {
    expect(computeLayerTransform(100, 50, 4, -4)).toBe(
      'translate3d(0, 0, 125px) rotateX(4deg) rotateY(-4deg)',
    )
    expect(computeLayerTransform(0, 0, 0, 3)).toBe('translate3d(0, 0, 0px) rotateX(0deg) rotateY(3deg)')
    expect(computeLayerTransform(0, 0, 2, 0)).toBe('translate3d(0, 0, 0px) rotateX(2deg) rotateY(0deg)')
    expect(computeLayerTransform(0, 0, -0, -0)).toBe('translate3d(0, 0, 0px)')
  })
})

describe('camera scroll and pointer mapping', () => {
  it('runs 0 to 1 as the container crosses the viewport', () => {
    expect(cameraScrollProgress(800, 800, 400)).toBe(0)
    expect(cameraScrollProgress(800, 400, 400)).toBe(0.3333333333333333)
    expect(cameraScrollProgress(800, 0, 400)).toBe(0.6666666666666666)
    expect(cameraScrollProgress(800, -400, 400)).toBe(1)
    expect(cameraScrollProgress(800, -2000, 400)).toBe(1)
    expect(cameraScrollProgress(800, 2000, 400)).toBe(0)
  })

  it('reads 0 when there is no travel', () => {
    expect(cameraScrollProgress(0, 0, 0)).toBe(0)
    expect(cameraScrollProgress(-100, 0, 50)).toBe(0)
  })

  it('maps a pointer coordinate to -1..1 about the centre', () => {
    expect(pointerTarget(0, 1000)).toBe(-1)
    expect(pointerTarget(500, 1000)).toBe(0)
    expect(pointerTarget(1000, 1000)).toBe(1)
    expect(pointerTarget(750, 1000)).toBe(0.5)
    expect(pointerTarget(400, 800)).toBe(0)
    expect(pointerTarget(1500, 1000)).toBe(2)
  })

  it('tilts the stage opposite on x, keeping the signed zero of y * -8', () => {
    expect(stageTiltFor(0, 0)).toEqual({ rotateX: -0, rotateY: 0 })
    expect(stageTiltFor(1, 1)).toEqual({ rotateX: -8, rotateY: 8 })
    expect(stageTiltFor(-0.5, 0.25)).toEqual({ rotateX: -2, rotateY: -4 })
    expect(stageTiltFor(0.5, 0)).toEqual({ rotateX: -0, rotateY: 4 })
  })
})

describe('pointer spring', () => {
  it('moves 8% of the remaining distance per frame', () => {
    expect(stepTilt({ x: 0, y: 0, targetX: 1, targetY: -1 })).toEqual({ x: 0.08, y: -0.08, moving: true })
    expect(stepTilt({ x: 0.08, y: -0.08, targetX: 1, targetY: -1 })).toEqual({
      x: 0.15360000000000001,
      y: -0.15360000000000001,
      moving: true,
    })
    expect(stepTilt({ x: 0.25, y: -0.25, targetX: 0, targetY: 0 })).toEqual({ x: 0.23, y: -0.23, moving: true })
  })

  it('keeps moving at exactly 0.001 away, on either axis', () => {
    expect(stepTilt({ x: 0, y: 0, targetX: 0.001, targetY: 0 })).toEqual({ x: 0.00008, y: 0, moving: true })
    expect(stepTilt({ x: 0, y: 0, targetX: 0, targetY: 0.001 })).toEqual({ x: 0, y: 0.00008, moving: true })
  })

  it('snaps onto the target and stops once both axes are within 0.001', () => {
    expect(stepTilt({ x: 1, y: 1, targetX: 1, targetY: 1 })).toEqual({ x: 1, y: 1, moving: false })
    expect(stepTilt({ x: 0.9995, y: 0, targetX: 1, targetY: 0.0005 })).toEqual({ x: 1, y: 0.0005, moving: false })
    expect(stepTilt({ x: 0.5, y: 0.5, targetX: 0.5, targetY: 0.5 })).toEqual({ x: 0.5, y: 0.5, moving: false })
    expect(stepTilt({ x: -0, y: -0, targetX: 0, targetY: 0 })).toEqual({ x: 0, y: 0, moving: false })
  })

  it('treats NaN as still moving', () => {
    expect(stepTilt({ x: 0, y: 0, targetX: NaN, targetY: 0 })).toEqual({ x: NaN, y: 0, moving: true })
  })

  it('settles on the target after 84 frames from a full swing', () => {
    let state = { x: 0, y: 0, targetX: 1, targetY: -1 }
    let frames = 0
    for (;;) {
      const next = stepTilt(state)
      state = { ...state, x: next.x, y: next.y }
      frames++
      if (!next.moving) break
    }
    expect([frames, state.x, state.y]).toEqual([84, 1, -1])
  })
})
