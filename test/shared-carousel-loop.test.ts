import { describe, expect, it } from 'vitest'
import {
  coverageRequired,
  loopCovers,
  pixelAt,
  recycleShift,
  rowGeometry,
  rowPositionAt,
  rowTarget,
  travelLimit,
  travelStart,
} from '../src/shared/carousel/loop.js'
import type { RecycleInput } from '../src/shared/carousel/loop.js'
import {
  clampCoastSpeed,
  COAST_MAX_SPEED,
  COAST_MIN_SPEED,
  coastStep,
  dragAcross,
  dragDown,
  nearestPlace,
  projectRelease,
  releaseAdvance,
  snapPosition,
  snapTo,
  wrapPlace,
} from '../src/shared/carousel/place.js'
import * as webDrag from '../src/effects/carousel/drag.js'
import { snapPosition as webSnapPosition } from '../src/effects/carousel/deck.js'

// Three cards of mixed widths with a 10px gap: 100, 200, 100.
const WIDTHS = [100, 200, 100]
const MIXED = rowGeometry([0, 110, 320], WIDTHS, 1, () => 0)
const MIXED_RTL = rowGeometry([330, 120, 10], WIDTHS, -1, () => 0)

describe('row geometry from measured numbers', () => {
  it('derives centres, cycle, widest and the seam-inclusive stride for mixed widths', () => {
    expect(MIXED).toEqual({ lefts: [0, 110, 320], centres: [50, 210, 370], cycleLength: 430, widest: 200, stride: 160 })
  })

  it('mirrors an RTL row so places still grow along the inline axis', () => {
    expect(MIXED_RTL).toEqual({ lefts: [-430, -320, -110], centres: [-380, -220, -60], cycleLength: 430, widest: 200, stride: 160 })
  })

  it('asks for the gap only when it cannot be measured between two slides', () => {
    let asked = 0
    rowGeometry([0, 110, 320], WIDTHS, 1, () => { asked++; return 0 })
    expect(asked).toBe(0)
    const lone = rowGeometry([20], [80], 1, () => { asked++; return 16 })
    expect(asked).toBe(1)
    expect(lone).toEqual({ lefts: [20], centres: [60], cycleLength: 96, widest: 80, stride: 96 })
  })

  it('has no cycle for an empty row', () => {
    const empty = rowGeometry([], [], 1, () => 0)
    expect(empty.centres).toEqual([])
    expect(empty.cycleLength).toBe(0)
    expect(empty.widest).toBe(-Infinity)
  })
})

describe('row pixels and the seam', () => {
  it('interpolates between centres, and from the last card over the seam to the first', () => {
    expect([0, 0.5, 1, 1.5, 2, 2.5].map(place => pixelAt(MIXED, place))).toEqual([50, 130, 210, 290, 370, 425])
    expect(pixelAt(MIXED, 2.999)).toBeCloseTo(479.89, 6)
  })

  it('is zero for an empty or zero-length row', () => {
    expect(pixelAt({ centres: [], cycleLength: 0 }, 1)).toBe(0)
    expect(pixelAt({ centres: [5], cycleLength: 0 }, 0)).toBe(0)
  })

  it('carries whole turns with copies and takes the nearest turn without', () => {
    expect([0, 2.5, 3, -1, 4.5].map(place => rowTarget(place, MIXED, 0, true))).toEqual([50, 425, 480, -60, 720])
    expect(rowTarget(0, MIXED, 430, false)).toBe(480)
    expect(rowTarget(2.5, MIXED, 400, false)).toBe(425)
    expect(rowTarget(0, MIXED, -430, false)).toBe(-380)
    expect(rowTarget(1, { centres: [], cycleLength: 0 }, 0, true)).toBe(0)
  })

  it('walks the measured centres for a drag, so a wide card costs more travel per place', () => {
    expect(rowPositionAt(0, 0, 1, MIXED)).toBe(0)
    expect(rowPositionAt(0, -80, 1, MIXED)).toBe(0.5)
    expect(rowPositionAt(0, -160, 1, MIXED)).toBe(1)
    expect(rowPositionAt(0, -400, 1, MIXED)).toBeCloseTo(2.7272727, 6)
    expect(rowPositionAt(0, 100, 1, MIXED)).toBeCloseTo(-0.9090909, 6)
    expect(rowPositionAt(-1, 0, 1, MIXED)).toBe(-1)
  })

  it('crosses the seam in both directions and keeps whole turns', () => {
    expect(rowPositionAt(2, -100, 1, MIXED)).toBeCloseTo(2.9090909, 6)
    expect(rowPositionAt(2, -300, 1, MIXED)).toBe(4.1875)
    expect(rowPositionAt(5, -100, 1, MIXED)).toBeCloseTo(5.9090909, 6)
  })

  it('reads an RTL drag with the sign flipped', () => {
    expect(rowPositionAt(0, 80, -1, MIXED)).toBe(0.5)
    expect(rowPositionAt(0, 80, -1, MIXED_RTL)).toBe(0.5)
    expect(rowPositionAt(1, -50, -1, MIXED_RTL)).toBe(0.6875)
  })
})

describe('loop coverage and travel (resize and insufficient coverage)', () => {
  it('needs the viewport, a recycled card and one animated step inside the cycle', () => {
    expect(loopCovers(860, 200, 160, 300)).toBe(true)
    expect(loopCovers(660, 200, 160, 300)).toBe(true)
    expect(loopCovers(430, 200, 160, 300)).toBe(false)
  })

  it('a resize that widens the viewport can lose coverage that a narrow one had', () => {
    expect(loopCovers(660, 200, 160, 300)).toBe(true)
    expect(loopCovers(660, 200, 160, 301)).toBe(false)
  })

  it('asks a flat row for its longest jump and a line for twice the view', () => {
    const flat = { line: false, viewportWidth: 300, widest: 200, stride: 160, cycleLength: 430 }
    expect(coverageRequired(flat)).toBe(715)
    expect(coverageRequired({ ...flat, stride: 100 })).toBe(715)
    expect(coverageRequired({ ...flat, line: true })).toBe(1320)
  })

  it('limits an animated move to half a line cycle or what clears the viewport and a card', () => {
    expect(travelLimit(true, 860, 300, 200)).toBe(430)
    expect(travelLimit(false, 860, 300, 200)).toBe(360)
  })

  it('jumps the row to the edge of the limit first only when the move is too far', () => {
    expect(travelStart(1000, 0, 300)).toBe(700)
    expect(travelStart(-1000, 0, 300)).toBe(-700)
    expect(travelStart(100, 0, 300)).toBeUndefined()
    expect(travelStart(300, 0, 300)).toBeUndefined()
  })
})

describe('recycling never moves a visible card', () => {
  const base: RecycleInput = { centre: 50, cycle: 430, nextPixel: 0, shown: 0, reach: 150, looping: true, instant: false, previous: undefined }

  it('places a card that has no shift yet', () => {
    expect(recycleShift(base)).toBe(0)
    expect(recycleShift({ ...base, nextPixel: 430 })).toBe(0)
  })

  it('leaves a card whose shift has not changed', () => {
    expect(recycleShift({ ...base, nextPixel: 430, previous: 0 })).toBeUndefined()
    expect(recycleShift({ ...base, looping: false, previous: 0 })).toBeUndefined()
  })

  it('keeps a leaving card while it is still on screen, however far the midpoint has moved', () => {
    expect(recycleShift({ ...base, nextPixel: 600, shown: 200, previous: 0 })).toBeUndefined()
  })

  it('recycles a card once it is offscreen, or sits on a non-whole cycle', () => {
    expect(recycleShift({ ...base, nextPixel: 1000, shown: 1000, previous: 0 })).toBe(860)
    expect(recycleShift({ ...base, nextPixel: 1000, shown: 1000, previous: 430.5 })).toBe(860)
    expect(recycleShift({ ...base, nextPixel: 215, shown: 215, previous: -430 })).toBe(0)
  })

  it('puts every card back on the base cycle when the row stops looping', () => {
    expect(recycleShift({ ...base, looping: false, previous: 430 })).toBe(0)
  })

  it('lets an instant relayout use the arrival geometry even for a visible card', () => {
    expect(recycleShift({ ...base, nextPixel: 600, shown: 600, previous: 0, instant: true })).toBe(430)
  })
})

describe('places and releases', () => {
  it('projects a release and caps a flick at four places', () => {
    expect(projectRelease(2, -220, 220)).toBeCloseTo(2.28, 10)
    expect(projectRelease(0, 8000, 220)).toBe(-4)
    expect(projectRelease(0, -8000, 220)).toBe(4)
    expect(projectRelease(3.5, -900, 0)).toBe(3.5)
  })

  it('snaps without a negative zero and wraps onto the ring', () => {
    expect(Object.is(snapTo(-0.4), 0)).toBe(true)
    expect(snapTo(2.5)).toBe(3)
    expect([4, -1, 9].map(place => wrapPlace(place, 4))).toEqual([0, 3, 1])
    expect(wrapPlace(2, 0)).toBe(0)
  })

  it('takes the short way round to a place', () => {
    expect(nearestPlace(1, 5, 4)).toBe(5)
    expect(nearestPlace(3, 0, 4)).toBe(-1)
  })

  it('splits a position into the live step and its drift, matching the web export', () => {
    expect(snapPosition(-0.4, 4)).toEqual({ step: 0, drift: -0.4 })
    expect(snapPosition(4.5, 4)).toEqual({ step: 1, drift: -0.5 })
    expect(snapPosition(-1.2, 4).step).toBe(3)
    expect(snapPosition(1, 0)).toEqual({ step: 0, drift: 0 })
    expect(webSnapPosition).toBe(snapPosition)
    expect(webDrag.wrapPlace).toBe(wrapPlace)
    expect(webDrag.projectRelease).toBe(projectRelease)
  })

  it('converts drag distance to places, the sign picking which way the cards travel', () => {
    expect(dragAcross(2, -110, 1, 220)).toBe(2.5)
    expect(dragAcross(2, -110, -1, 220)).toBe(1.5)
    expect(dragDown(2, 110, 220)).toBe(2.5)
  })

  it('advances one place on a flip release once a quarter place was dragged', () => {
    expect(releaseAdvance(1.2, -30, 100)).toBe(2)
    expect(releaseAdvance(1.2, 25, 100)).toBe(2)
    expect(releaseAdvance(1.2, 24, 100)).toBe(1)
    expect(releaseAdvance(1.6, 10, 100)).toBe(2)
  })
})

describe('coast decay', () => {
  it('decays exponentially and travels the integral of the decay', () => {
    const step = coastStep(1000, 16)
    expect(step.speed).toBeCloseTo(923.1163, 3)
    expect(step.distance).toBeCloseTo(15.3767, 3)
  })

  it('clamps a stalled frame to 32ms and a negative one to zero', () => {
    expect(coastStep(1000, 1000)).toEqual(coastStep(1000, 32))
    expect(coastStep(1000, -5)).toEqual({ distance: 0, speed: 1000 })
  })

  it('comes to rest below the minimum speed after a finite distance', () => {
    let speed = 1000
    let distance = 0
    let frames = 0
    while (Math.abs(speed) >= COAST_MIN_SPEED) {
      const step = coastStep(speed, 16)
      distance += step.distance
      speed = step.speed
      frames++
    }
    expect(frames).toBe(61)
    expect(distance).toBeCloseTo(198.4806, 3)
  })

  it('caps a start speed either way', () => {
    expect(clampCoastSpeed(99999)).toBe(COAST_MAX_SPEED)
    expect(clampCoastSpeed(-99999)).toBe(-COAST_MAX_SPEED)
    expect(clampCoastSpeed(120)).toBe(120)
  })
})
