import { describe, expect, it } from 'vitest'
import { FOCAL_POINT_NAMES, focalPosition, isVideoSource, paintsOverlay } from '../src/shared/media/background.js'
import { boilFilterId, boilIntervalMs, boilScale, nextBoilSeed } from '../src/shared/media/boil.js'
import { flightStart, scaledFrames } from '../src/shared/media/flight.js'
import {
  slatAngleDegrees,
  slatAxisLabel,
  slatBandClip,
  slatOrder,
  slatTravelVector,
} from '../src/shared/media/slats.js'
import type { SlatFrom } from '../src/shared/media/slats.js'

describe('shared slat geometry', () => {
  it('ranks five slats under every stagger origin', () => {
    const rank = (from: SlatFrom): number[] => [0, 1, 2, 3, 4].map((i) => slatOrder(i, 5, from))
    expect(rank('start')).toEqual([0, 1, 2, 3, 4])
    expect(rank('end')).toEqual([4, 3, 2, 1, 0])
    expect(rank('edges')).toEqual([0, 1, 2, 1, 0])
    expect(rank('random-ish')).toEqual([0, 3, 1, 4, 2])
    expect(rank('alternate')).toEqual([0, 2, 4, 3, 1])
  })

  it('zig-zags an even count and falls back to it for an unknown origin', () => {
    expect([0, 1, 2, 3, 4, 5].map((i) => slatOrder(i, 6, 'alternate'))).toEqual([0, 2, 4, 5, 3, 1])
    expect(slatOrder(1, 5, 'bogus' as SlatFrom)).toBe(2)
  })

  it('ranks a lone or empty run at 0', () => {
    expect(slatOrder(3, 1, 'start')).toBe(0)
    expect(slatOrder(3, 0, 'end')).toBe(0)
  })

  it('resolves angle units, normalises into [0, 180) and falls back to the axis', () => {
    expect(slatAngleDegrees('', 'vertical')).toBe(0)
    expect(slatAngleDegrees('  ', 'horizontal')).toBe(90)
    expect(slatAngleDegrees('45d', 'vertical')).toBe(45)
    expect(slatAngleDegrees('45deg', 'vertical')).toBe(45)
    expect(slatAngleDegrees('0.5turn', 'horizontal')).toBe(0)
    expect(slatAngleDegrees('1grad', 'vertical')).toBeCloseTo(0.9, 10)
    expect(slatAngleDegrees('3.14159265rad', 'vertical')).toBeCloseTo(180, 5)
    expect(slatAngleDegrees('200', 'vertical')).toBe(20)
    expect(slatAngleDegrees('-20', 'vertical')).toBe(160)
    expect(slatAngleDegrees('.5', 'vertical')).toBe(0.5)
    expect(slatAngleDegrees('abc', 'horizontal')).toBe(90)
    expect(slatAngleDegrees('45 deg', 'horizontal')).toBe(90)
    expect(slatAngleDegrees('9'.repeat(400), 'horizontal')).toBe(90)
  })

  it('points a slat along its band', () => {
    expect(slatTravelVector(0)).toEqual({ x: -0, y: 1 })
    const side = slatTravelVector(90)
    expect(side.x).toBe(-1)
    expect(side.y).toBeCloseTo(0, 10)
    const diagonal = slatTravelVector(45)
    expect(diagonal.x).toBeCloseTo(-Math.SQRT1_2, 10)
    expect(diagonal.y).toBeCloseTo(Math.SQRT1_2, 10)
  })

  it('clips bands in pixels with one pixel of overlap', () => {
    expect(slatBandClip(0, 2, 0, { width: 100, height: 50 }))
      .toBe('polygon(-1.00px 175.00px, -1.00px -125.00px, 51.00px -125.00px, 51.00px 175.00px)')
    expect(slatBandClip(1, 2, 90, { width: 100, height: 50 }))
      .toBe('polygon(-100.00px 24.00px, 200.00px 24.00px, 200.00px 51.00px, -100.00px 51.00px)')
    expect(slatBandClip(0, 1, 45, { width: 0, height: 0 }))
      .toBe('polygon(-0.71px -0.71px, -0.71px -0.71px, 0.71px 0.71px, 0.71px 0.71px)')
  })

  it('labels the cut angle', () => {
    expect(slatAxisLabel(0)).toBe('vertical')
    expect(slatAxisLabel(90)).toBe('horizontal')
    expect(slatAxisLabel(45)).toBe('diagonal')
  })
})

describe('shared background media decisions', () => {
  it('maps the nine named focal points and falls back to the centre', () => {
    expect(FOCAL_POINT_NAMES).toEqual([
      'center', 'top', 'bottom', 'left', 'right', 'top-left', 'top-right', 'bottom-left', 'bottom-right',
    ])
    expect(focalPosition('top')).toBe('50% 0%')
    expect(focalPosition('bottom-right')).toBe('100% 100%')
    expect(focalPosition('left')).toBe('0% 50%')
    expect(focalPosition('50% 20%')).toBe('50% 50%')
    expect(focalPosition('')).toBe('50% 50%')
    expect(focalPosition('Top')).toBe('50% 50%')
  })

  it('detects a video by its final extension, ignoring case, query and fragment', () => {
    for (const path of ['/a.mp4', '/a.WEBM', 'a.Mov', '/a.m4v', 'https://x.test/a.ogv', '/a.mp4?v=2', '/a.mp4#t=3', '/a.b.mp4']) {
      expect(isVideoSource(path), path).toBe(true)
    }
    for (const path of ['/a.jpg', '/a.ogg', '/a', '', '/v1.2/clip', '/dir.mp4/', '/.', '/a.', '/a.jpg?x=b.mp4', '/a.jpg#b.mp4', '.mp4x']) {
      expect(isVideoSource(path), path).toBe(false)
    }
    expect(isVideoSource('.mp4')).toBe(true)
  })

  it('paints a scrim only for a real colour at a positive opacity', () => {
    expect(paintsOverlay({ overlay: '#000', overlayOpacity: 0.5 })).toBe(true)
    expect(paintsOverlay({ overlay: 'transparent', overlayOpacity: 0.5 })).toBe(false)
    expect(paintsOverlay({ overlay: '#000', overlayOpacity: 0 })).toBe(false)
    expect(paintsOverlay({ overlay: '#000', overlayOpacity: -1 })).toBe(false)
  })
})

describe('shared image flight frames', () => {
  const box = (left: number, top: number, width: number, height: number) => ({ left, top, width, height })

  it('offsets and scales the destination onto the origin, ending at identity', () => {
    expect(scaledFrames(box(10, 20, 100, 50), box(0, 0, 50, 25))).toEqual([
      { translate: '10px 20px', scale: '2 2' },
      { translate: '0px 0px', scale: '1 1' },
    ])
  })

  it('keeps the arithmetic for degenerate sizes', () => {
    expect(scaledFrames(box(0, 0, 0, 0), box(0, 0, 0, 0))[0]).toEqual({ translate: '0px 0px', scale: 'NaN NaN' })
    expect(scaledFrames(box(0, 0, 10, 5), box(0, 0, 0, 0))[0]!.scale).toBe('Infinity Infinity')
    expect(scaledFrames(box(0, 0, -10, 5), box(5, -5, -5, 10))[0]).toEqual({ translate: '-5px 5px', scale: '2 0.5' })
  })
})

describe('shared line-boil cadence', () => {
  it('cycles the noise seed through six drawings', () => {
    const seeds = [1]
    for (let i = 0; i < 7; i++) seeds.push(nextBoilSeed(seeds.at(-1)!))
    expect(seeds).toEqual([1, 2, 3, 4, 5, 6, 1, 2])
  })

  it('derives the redraw period from fps', () => {
    expect(boilIntervalMs(10)).toBe(100)
    expect(boilIntervalMs(30)).toBeCloseTo(33.333, 3)
    expect(boilIntervalMs(1)).toBe(1000)
  })

  it('doubles the amount for the displacement scale', () => {
    expect(boilScale(3)).toBe(6)
    expect(boilScale(0)).toBe(0)
  })

  it('names one filter per setting', () => {
    expect(boilFilterId(3, 10)).toBe('kui-line-boil-3-10')
    expect(boilFilterId(2.5, 12)).toBe('kui-line-boil-2.5-12')
  })
})

it('shares the numeric flight pose, preserving negative and degenerate destination ratios', () => {
  expect(flightStart(
    { left: 10, top: 20, width: -10, height: 5 },
    { left: 5, top: -5, width: -5, height: 0 },
  )).toEqual({ dx: 5, dy: 25, sx: 2, sy: Infinity })
})
