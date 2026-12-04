import { describe, expect, it } from 'vitest'
import {
  computeMousePos, type ElementGeometry, intersectBox, maskUniformsOf, resolveDrawBox,
} from '../src/shared/shader/geometry.js'
import {
  backdropUniform, duotoneUniform, fieldBranchValues, fieldSamplingValues, fieldTextureValues,
  maskUniformValues, NO_BACKDROP, NO_MASK_BOX, progressUniform,
  timeUniform,
} from '../src/shared/shader/uniforms.js'
import { MASK_MODES } from '../src/shared/shader/options.js'

const box = (left: number, top: number, right: number, bottom: number) => ({ left, top, right, bottom })
const radii: ElementGeometry['radii'] = [8, 6, 4, 2, 0, 0, 12, 10]
const geom = (
  border: ReturnType<typeof box>, paint: ReturnType<typeof box>, clip: ReturnType<typeof box>, alpha = 1,
): ElementGeometry => ({ border, paint, clip, radii, alpha })

describe('shared shader geometry', () => {
  it('intersects boxes', () => {
    expect(intersectBox(box(0, 0, 10, 10), box(5, -5, 20, 8))).toEqual(box(5, 0, 10, 8))
  })

  it('draws a fill box at dpr 1', () => {
    const b = box(10, 20, 110, 70)
    expect(resolveDrawBox(geom(b, b, b), 800, 600, 1)).toEqual({
      sx: 10, sy: 530, sw: 100, sh: 50,
      rect: { left: 10, top: 20, width: 100, height: 50 },
      uvOrigin: [0, 0], uvScale: [1, 1], alpha: 1,
      maskBox: [60, 555, 50, 25], maskRx: [8, 4, 0, 12], maskRy: [6, 2, 0, 10],
    })
  })

  it('crops the UV window for a cover paint box that overflows its clip', () => {
    const clip = box(0, 0, 200, 100)
    expect(resolveDrawBox(geom(clip, box(0, -50, 200, 150), clip, 0.5), 1200, 900, 1.5)).toEqual({
      sx: 0, sy: 750, sw: 300, sh: 150,
      rect: { left: 0, top: 0, width: 200, height: 100 },
      uvOrigin: [0, 0.25], uvScale: [1, 0.5], alpha: 0.5,
      maskBox: [150, 825, 150, 75], maskRx: [12, 6, 0, 18], maskRy: [9, 3, 0, 15],
    })
  })

  it('keeps the whole texture for a contain paint box inside its border', () => {
    const border = box(0, 0, 200, 100)
    expect(resolveDrawBox(geom(border, box(0, 25, 200, 75), border), 400, 300, 2)).toEqual({
      sx: 0, sy: 150, sw: 400, sh: 100,
      rect: { left: 0, top: 0, width: 200, height: 100 },
      uvOrigin: [0, 0], uvScale: [1, 1], alpha: 1,
      maskBox: [200, 200, 200, 100], maskRx: [16, 8, 0, 24], maskRy: [12, 4, 0, 20],
    })
  })

  it('rounds the scissor for an odd aspect at a fractional dpr', () => {
    const b = box(13.3, 7.7, 213.9, 91.1)
    expect(resolveDrawBox(geom(b, b, b), 1000, 800, 1.25)).toEqual({
      sx: 17, sy: 686, sw: 251, sh: 104,
      rect: { left: 13.3, top: 7.7, width: 200.6, height: 83.39999999999999 },
      uvOrigin: [0, 0], uvScale: [1, 1], alpha: 1,
      maskBox: [142, 738.25, 125.375, 52.12499999999999], maskRx: [10, 5, 0, 15], maskRy: [7.5, 2.5, 0, 12.5],
    })
  })

  it('samples only the visible part of an element hanging off the left edge', () => {
    const b = box(-40, 10, 160, 110)
    expect(resolveDrawBox(geom(b, b, b), 400, 300, 1)).toEqual({
      sx: 0, sy: 190, sw: 160, sh: 100,
      rect: { left: -40, top: 10, width: 200, height: 100 },
      uvOrigin: [0.2, 0], uvScale: [0.8, 1], alpha: 1,
      maskBox: [60, 240, 100, 50], maskRx: [8, 4, 0, 12], maskRy: [6, 2, 0, 10],
    })
  })

  it('refuses an empty paint box, an empty overlap and an empty scissor', () => {
    const b = box(10, 10, 10, 10)
    expect(resolveDrawBox(geom(b, b, b), 800, 600, 1)).toBeNull()
    const paint = box(0, 0, 100, 100)
    expect(resolveDrawBox(geom(paint, paint, box(200, 0, 300, 100)), 800, 600, 1)).toBeNull()
    expect(resolveDrawBox(geom(paint, box(0, 0, 100, 100), box(0, 0, 100, 100)), 0, 0, 1)).toBeNull()
  })

  it('refuses a scissor that rounds to nothing', () => {
    const tiny = box(799.9, 0, 800, 100)
    expect(resolveDrawBox(geom(tiny, tiny, tiny), 800, 600, 1)).toBeNull()
    const flat = box(0, 599.9, 100, 600)
    expect(resolveDrawBox(geom(flat, flat, flat), 800, 600, 1)).toBeNull()
  })

  it('measures mask uniforms in device pixels, y up from the canvas bottom', () => {
    const clip = box(0, 0, 200, 100)
    expect(maskUniformsOf(geom(clip, box(0, -50, 200, 150), clip), 900, 1.5)).toEqual({
      maskBox: [150, 825, 150, 75], maskRx: [12, 6, 0, 18], maskRy: [9, 3, 0, 15],
    })
  })
})

describe('shared shader mouse position', () => {
  const rect = { left: 100, top: 50, width: 200, height: 100 }

  it('normalises inside the element', () => {
    expect(computeMousePos({ x: 150, y: 75 }, rect)).toEqual({ x: 0.25, y: 0.25 })
    expect(computeMousePos({ x: 300, y: 150 }, rect, true)).toEqual({ x: 1, y: 1 })
  })

  it('clamps a pointer outside the element', () => {
    expect(computeMousePos({ x: 0, y: 0 }, rect)).toEqual({ x: 0, y: 0 })
    expect(computeMousePos({ x: 900, y: 900 }, rect)).toEqual({ x: 1, y: 1 })
  })

  it('answers the centre until a pointer has been seen', () => {
    expect(computeMousePos({ x: 0, y: 0 }, rect, false)).toEqual({ x: 0.5, y: 0.5 })
  })

  it('handles a zero-size element', () => {
    const zero = { left: 5, top: 5, width: 0, height: 0 }
    expect(computeMousePos({ x: 5, y: 5 }, zero)).toEqual({ x: NaN, y: NaN })
    expect(computeMousePos({ x: 9, y: 2 }, zero)).toEqual({ x: 1, y: 0 })
  })
})

describe('shared shader uniform values', () => {
  it('scales time by speed', () => {
    expect(timeUniform(undefined, 2)).toBeUndefined()
    expect(timeUniform(2, undefined)).toBe(2)
    expect(timeUniform(2.5, 0.5)).toBe(1.25)
    expect(timeUniform(0, 3)).toBe(0)
    expect(timeUniform(4, 0)).toBe(0)
  })

  it('defaults progress to -1', () => {
    expect([progressUniform(undefined), progressUniform(0), progressUniform(0.25), progressUniform(1)])
      .toEqual([-1, 0, 0.25, 1])
  })

  it('fills the mask defaults and passes authored masks through', () => {
    expect(maskUniformValues({})).toEqual({
      maskBox: [0, 0, 0, 0], maskRx: [0, 0, 0, 0], maskRy: [0, 0, 0, 0], maskAlpha: 1,
    })
    expect(maskUniformValues({
      maskBox: [1, 2, 3, 4], maskRx: [5, 6, 7, 8], maskRy: [9, 10, 11, 12], maskAlpha: 0.4,
    })).toEqual({
      maskBox: [1, 2, 3, 4], maskRx: [5, 6, 7, 8], maskRy: [9, 10, 11, 12], maskAlpha: 0.4,
    })
    expect(maskUniformValues({ maskAlpha: 0 }).maskAlpha).toBe(0)
    expect(NO_MASK_BOX).toEqual([0, 0, 0, 0])
    expect(NO_BACKDROP).toEqual([0, 0, 0, 0])
  })

  it('fills the field defaults', () => {
    expect(fieldSamplingValues({})).toEqual({ seed: 0, scale: 1, warp: 0, noise: 0 })
    expect(fieldTextureValues({})).toEqual({ grain: 0, hue: 0, detail: 3, bands: 0 })
    expect(fieldBranchValues({})).toEqual({ maskMode: 0, hover: 0, angle: 0, motion: 0 })
    expect(backdropUniform(undefined)).toEqual([0, 0, 0, 0])
  })

  it('keeps authored zeros instead of falling back', () => {
    expect(fieldSamplingValues({ seed: 0, scale: 0 })).toEqual({ seed: 0, scale: 0, warp: 0, noise: 0 })
    expect(fieldTextureValues({ detail: 0 })).toEqual({ grain: 0, hue: 0, detail: 0, bands: 0 })
  })

  it('passes authored field values through', () => {
    expect(fieldSamplingValues({ seed: 7, scale: 2, warp: 0.5, noise: 1 }))
      .toEqual({ seed: 7, scale: 2, warp: 0.5, noise: 1 })
    expect(fieldTextureValues({ grain: 0.1, hue: 30, detail: 5, bands: 4 }))
      .toEqual({ grain: 0.1, hue: 30, detail: 5, bands: 4 })
    expect(fieldBranchValues({ maskMode: 2, hover: 3, angle: 1.5, motion: 2 }))
      .toEqual({ maskMode: 2, hover: 3, angle: 1.5, motion: 2 })
    expect(backdropUniform([0.1, 0.2, 0.3, 0.4])).toEqual([0.1, 0.2, 0.3, 0.4])
  })

  it('maps each mask mode to its uniform', () => {
    expect(MASK_MODES).toEqual({ alpha: 1, luma: 2, 'luma-invert': 3 })
    expect(['alpha', 'luma', 'luma-invert'].map((m) => fieldBranchValues({ maskMode: MASK_MODES[m] }).maskMode))
      .toEqual([1, 2, 3])
  })

  it('flags duotone as 1 or 0', () => {
    expect([duotoneUniform(undefined), duotoneUniform(false), duotoneUniform(true)]).toEqual([0, 0, 1])
  })
})
