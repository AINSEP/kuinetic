// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { clampStep, nextStep, prevStep, reconcileActiveIndex } from '../src/shared/carousel/indexing.js'
import {
  cssMs,
  fadeOpacity,
  passageMarks,
  SLIDESHOW_DEFAULTS,
  slideOffsetPercent,
  slideshowTimingStyle,
  WARP_DEFAULTS,
} from '../src/shared/carousel/transition.js'
import * as web from '../src/effects/step-index.js'

describe('carousel step wrap', () => {
  it('wraps forwards and backwards', () => {
    expect(nextStep(0, 4)).toBe(1)
    expect(nextStep(3, 4)).toBe(0)
    expect(prevStep(2, 4)).toBe(1)
    expect(prevStep(0, 4)).toBe(3)
  })

  it('stays on 0 for empty and single decks', () => {
    expect(nextStep(0, 0)).toBe(0)
    expect(prevStep(0, 0)).toBe(0)
    expect(clampStep(3, 0)).toBe(0)
    expect(nextStep(0, 1)).toBe(0)
    expect(prevStep(0, 1)).toBe(0)
    expect(clampStep(7, 1)).toBe(0)
  })

  it('wraps out-of-range indices instead of clamping', () => {
    expect(clampStep(5, 4)).toBe(1)
    expect(clampStep(-1, 4)).toBe(3)
    expect(clampStep(2, 4)).toBe(2)
  })

  it('is the same function the web step index re-exports', () => {
    expect(web.nextStep).toBe(nextStep)
    expect(web.prevStep).toBe(prevStep)
    expect(web.clampStep).toBe(clampStep)
  })
})

describe('reconcileActiveIndex', () => {
  it('keeps the index when nothing changed', () => {
    expect(reconcileActiveIndex(['a', 'b', 'c'], ['a', 'b', 'c'], 1)).toBe(1)
  })

  it('follows the active item when items are reordered', () => {
    expect(reconcileActiveIndex(['a', 'b', 'c'], ['c', 'b', 'a'], 0)).toBe(2)
    expect(reconcileActiveIndex(['a', 'b', 'c'], ['b', 'c', 'a'], 1)).toBe(0)
  })

  it('follows the active item when others are added or removed before it', () => {
    expect(reconcileActiveIndex(['a', 'b'], ['x', 'a', 'b'], 1)).toBe(2)
    expect(reconcileActiveIndex(['a', 'b', 'c'], ['b', 'c'], 2)).toBe(1)
  })

  it('stays on the same slot when the active item is removed', () => {
    expect(reconcileActiveIndex(['a', 'b', 'c'], ['a', 'c'], 1)).toBe(1)
  })

  it('clamps to the last item when the active item was last and removed', () => {
    expect(reconcileActiveIndex(['a', 'b', 'c'], ['a', 'b'], 2)).toBe(1)
  })

  it('resolves to 0 for an empty new deck', () => {
    expect(reconcileActiveIndex(['a', 'b'], [], 1)).toBe(0)
  })

  it('resolves an empty old deck or a stale index to a valid slot', () => {
    expect(reconcileActiveIndex([], ['a', 'b'], 0)).toBe(0)
    expect(reconcileActiveIndex(['a'], ['x', 'y'], 5)).toBe(1)
    expect(reconcileActiveIndex(['a', 'b'], ['x', 'y'], -3)).toBe(0)
  })

  it('handles a single-item deck', () => {
    expect(reconcileActiveIndex(['a'], ['a'], 0)).toBe(0)
    expect(reconcileActiveIndex(['a'], ['b'], 0)).toBe(0)
  })

  it('follows the first occurrence of a repeated key', () => {
    expect(reconcileActiveIndex(['a', 'a'], ['x', 'a', 'a'], 1)).toBe(1)
  })
})

describe('passageMarks', () => {
  it('marks nothing on the initial render', () => {
    expect(passageMarks(null, 0, 3)).toBeNull()
  })

  it('marks nothing when a refresh does not move', () => {
    expect(passageMarks(1, 1, 3)).toBeNull()
  })

  it('marks the arriving and leaving slides on a subsequent transition', () => {
    expect(passageMarks(0, 2, 4)).toEqual(['leaving', null, 'arriving', null])
  })

  it('marks the wrap from the last slide to the first', () => {
    expect(passageMarks(2, 0, 3)).toEqual(['arriving', null, 'leaving'])
  })

  it('handles an empty deck', () => {
    expect(passageMarks(0, 1, 0)).toEqual([])
  })
})

describe('slide and fade state', () => {
  it('carries the stylesheet defaults', () => {
    expect(SLIDESHOW_DEFAULTS).toEqual({ durationMs: 500, enterDelayMs: 0, easing: 'ease' })
    expect(WARP_DEFAULTS).toEqual({ durationMs: 1200, easing: 'cubic-bezier(0.7, 0, 0.2, 1)' })
    expect(cssMs(SLIDESHOW_DEFAULTS.durationMs)).toBe('500ms')
  })

  it('offsets the slide track by whole slides, never -0', () => {
    expect(Object.is(slideOffsetPercent(0), 0)).toBe(true)
    expect(slideOffsetPercent(2)).toBe(-200)
  })

  it('shows only the active slide when fading', () => {
    expect(fadeOpacity(true)).toBe(1)
    expect(fadeOpacity(false)).toBe(0)
  })

  it('writes only the timing the author gave', () => {
    expect(slideshowTimingStyle({})).toEqual([])
    expect(slideshowTimingStyle({ durationMs: 800 })).toEqual([['--kui-slideshow-duration', '800ms']])
    expect(slideshowTimingStyle({ easing: 'linear' })).toEqual([['--kui-slideshow-ease', 'linear']])
    expect(slideshowTimingStyle({ durationMs: 300, easing: 'linear' })).toEqual([
      ['--kui-slideshow-duration', '300ms'],
      ['--kui-slideshow-ease', 'linear'],
    ])
  })
})
