import { describe, expect, it } from 'vitest'
import {
  highestReachedIndex,
  nearestSnapIndex,
  nextSnapIndex,
  offsetTopPixels,
  snapOffset,
} from '../src/shared/scroll/navigation.js'
import {
  frameIndexAt,
  frameSrc,
  mediaTimeAt,
  shouldSeek,
  srcFrameCount,
  targetFrameCount,
} from '../src/shared/scroll/scrub.js'

describe('shared scroll scrub', () => {
  it('counts frames with a floor of one', () => {
    expect([0, 0.4, 1, 1.5, 2.5].map(srcFrameCount)).toEqual([1, 1, 1, 2, 3])
    expect([0, 1, 4].map(targetFrameCount)).toEqual([1, 1, 4])
  })

  it('selects frames at 0, 1, beyond and fractional progress', () => {
    const at = (frames: number) => [0, 0.2, 0.39, 0.5, 1, 1.7, 0.999].map((p) => frameIndexAt(p, frames))
    expect(at(5)).toEqual([0, 1, 1, 2, 4, 4, 4])
    expect(at(12)).toEqual([0, 2, 4, 6, 11, 11, 11])
  })

  it('keeps a single frame on index 0', () => {
    expect([0, 0.2, 0.39, 0.5, 1, 1.7, 0.999].map((p) => frameIndexAt(p, 1))).toEqual([0, 0, 0, 0, 0, 0, 0])
  })

  it('interpolates media time and guards bad durations and progress', () => {
    expect(mediaTimeAt(10, 0.25)).toBe(2.5)
    expect(mediaTimeAt(10, 2)).toBe(10)
    expect(mediaTimeAt(10, -1)).toBe(0)
    expect(mediaTimeAt(NaN, 0.5)).toBe(0)
    expect(mediaTimeAt(Infinity, 0.5)).toBe(0)
    expect(mediaTimeAt(10, NaN)).toBe(0)
  })

  it('seeks only with a real duration and a changed time', () => {
    expect(shouldSeek(10, 2.5, 0)).toBe(true)
    expect(shouldSeek(10, 2.5, 2.5)).toBe(false)
    expect(shouldSeek(0, 0, 1)).toBe(false)
    expect(shouldSeek(NaN, 0, 1)).toBe(false)
    expect(shouldSeek(Infinity, 5, 1)).toBe(false)
  })

  it('pads the frame number to the frame count width', () => {
    expect(frameSrc('/f/{i}.jpg', 3, 12)).toBe('/f/03.jpg')
    expect(frameSrc('/f/{i}.jpg', 3, 5)).toBe('/f/3.jpg')
    expect(frameSrc('/f/{i}.jpg', 7, 120)).toBe('/f/007.jpg')
    expect(frameSrc('/f/x.jpg', 1, 3)).toBe('/f/x.jpg')
  })
})

describe('shared scroll navigation', () => {
  it('resolves offset-top against the viewport', () => {
    expect(offsetTopPixels('50vh', 1000, 800)).toBe(400)
    expect(offsetTopPixels('50vw', 1000, 800)).toBe(500)
    expect(offsetTopPixels('100px', 1000, 800)).toBe(100)
    expect(offsetTopPixels('2rem', 1, 1)).toBe(32)
    expect(offsetTopPixels('invalid', 1, 1)).toBe(0)
  })

  it('finds the highest reached index with ties, unsorted tops and a header offset', () => {
    const tops = [0, 100, 200]
    expect(highestReachedIndex(tops, 0, 0)).toBe(0)
    expect(highestReachedIndex(tops, 100, 0)).toBe(1)
    expect(highestReachedIndex(tops, 150, 50)).toBe(2)
    expect(highestReachedIndex(tops, -1, 0)).toBe(-1)
    expect(highestReachedIndex(tops, 50, -60)).toBe(-1)
    expect(highestReachedIndex([100, 100, 100], 100, 0)).toBe(2)
    expect(highestReachedIndex([300, 0, 200], 250, 0)).toBe(2)
    expect(highestReachedIndex([300, 0, 200], 0, 0)).toBe(1)
    expect(highestReachedIndex([], 5, 0)).toBe(-1)
  })

  it('aligns snap offsets and clamps to the scrollable range', () => {
    const m = { start: 300, size: 100, client: 200, scrollSize: 1000 }
    expect(snapOffset(m, 'start')).toBe(300)
    expect(snapOffset(m, 'center')).toBe(250)
    expect(snapOffset(m, 'end')).toBe(200)
    expect(snapOffset({ ...m, start: 0 }, 'center')).toBe(0)
    expect(snapOffset({ ...m, start: 900 }, 'start')).toBe(800)
    expect(snapOffset({ ...m, start: 900 }, 'end')).toBe(800)
    expect(snapOffset({ ...m, scrollSize: 100 }, 'start')).toBe(0)
  })

  it('picks the nearest target, later on ties, and wraps the next index', () => {
    expect(nearestSnapIndex([0, 200, 400], 190)).toBe(1)
    expect(nearestSnapIndex([0, 200, 400], 100)).toBe(1)
    expect(nearestSnapIndex([0, 800, 800], 900)).toBe(2)
    expect(nearestSnapIndex([], 5)).toBe(0)
    expect(nextSnapIndex(2, 1, 3)).toBe(0)
    expect(nextSnapIndex(0, -1, 3)).toBe(2)
    expect(nextSnapIndex(1, 1, 3)).toBe(2)
    expect(nextSnapIndex(1, -1, 3)).toBe(0)
  })
})
