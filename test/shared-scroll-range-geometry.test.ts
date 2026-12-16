import { describe, expect, it } from 'vitest'
import { viewRangeOffset } from '../src/shared/scroll/range-geometry.js'

// Offsets are measured from the moment the subject's leading edge enters the scrollport, so
// `cover 0%` is 0 and `cover 100%` is viewport + subject. The named ranges follow the CSS
// view-timeline definitions (Scroll-driven Animations, "view progress timeline ranges").
describe('viewRangeOffset', () => {
  const viewport = 600
  const subject = 200

  it('maps each named range onto its CSS span for a subject shorter than the viewport', () => {
    expect(viewRangeOffset({ name: 'cover', percent: 0 }, viewport, subject)).toBe(0)
    expect(viewRangeOffset({ name: 'cover', percent: 50 }, viewport, subject)).toBe(400)
    expect(viewRangeOffset({ name: 'cover', percent: 100 }, viewport, subject)).toBe(800)
    expect(viewRangeOffset({ name: 'contain', percent: 0 }, viewport, subject)).toBe(200)
    expect(viewRangeOffset({ name: 'contain', percent: 100 }, viewport, subject)).toBe(600)
    expect(viewRangeOffset({ name: 'entry', percent: 50 }, viewport, subject)).toBe(100)
    expect(viewRangeOffset({ name: 'exit', percent: 0 }, viewport, subject)).toBe(600)
    expect(viewRangeOffset({ name: 'exit', percent: 100 }, viewport, subject)).toBe(800)
    expect(viewRangeOffset({ name: 'entry-crossing', percent: 100 }, viewport, subject)).toBe(200)
    expect(viewRangeOffset({ name: 'exit-crossing', percent: 0 }, viewport, subject)).toBe(600)
  })

  it('treats an unnamed edge as cover', () => {
    expect(viewRangeOffset({ percent: 25 }, viewport, subject)).toBe(200)
  })

  it('swaps the contain span when the subject is taller than the viewport', () => {
    // A 1000px subject in a 400px scrollport is "contained" from when its top reaches the
    // scrollport's top (400) until its bottom reaches the scrollport's bottom (1000).
    expect(viewRangeOffset({ name: 'contain', percent: 0 }, 400, 1000)).toBe(400)
    expect(viewRangeOffset({ name: 'contain', percent: 100 }, 400, 1000)).toBe(1000)
    expect(viewRangeOffset({ name: 'exit-crossing', percent: 100 }, 400, 1000)).toBe(1400)
  })
})
