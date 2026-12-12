// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { build, el, scheduler, stubRect } from './support/scroll-mechanics-harness.js'

/**
 * `data-kui-pinned` as an honest state contract, not just a progress readout.
 *
 * Split out of `scroll-mechanics.test.ts`, which every other `pin` case still lives in and is
 * untouched by this move, once this case pushed it over ESLint's per-file line cap — the same
 * reason `scroll-mechanics-readers.test.ts` got its own file.
 */

/** Pin measures its containing block, so that is what the stub must describe. */
const stubContainer = (top: number, height = 400): void => stubRect(document.body, top, height)

beforeEach(() => {
  document.body.innerHTML = ''
})

describe('pin — data-kui-pinned reflects CSS, not just progress', () => {
  it('does not claim pinned when CSS keeps the element out of position: sticky', () => {
    // Stand in for a CSS override with an inline overwrite.
    const animator = build('<div data-kui="pin-until distance:400px"></div>')
    stubContainer(-200)
    animator.start()
    el().style.position = 'static'
    scheduler.emit(200)
    expect(el().getAttribute('data-kui-pinned')).toBe('false')
  })
})


afterEach(() => vi.unstubAllGlobals())

describe('pin — responsive sticky positioning', () => {
  it('tracks the scroll range below sticky-above without writing sticky styles', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: false }))
    const animator = build('<div style="position: relative; top: 2px" data-kui="pin-until distance:400px sticky-above:lg"></div>')
    stubContainer(-100)
    animator.start()

    scheduler.emit(100)
    expect(el().style.getPropertyValue('--kui-progress')).toBe('0.2500')
    scheduler.emit(200)
    expect(el().style.getPropertyValue('--kui-progress')).toBe('0.5000')
    expect(el().getAttribute('data-kui-pinned')).toBe('false')
    expect(el().style.position).toBe('relative')
    expect(el().style.top).toBe('2px')

    animator.destroy()
    expect(scheduler.subscriberCount()).toBe(0)
    expect(el().style.getPropertyValue('--kui-progress')).toBe('')
  })

  it('keeps one progress subscription while sticky changes across the breakpoint', () => {
    const query = Object.assign(new EventTarget(), { matches: false })
    const matchMedia = vi.fn(() => query)
    vi.stubGlobal('matchMedia', matchMedia)
    const animator = build(
      '<div style="position: relative; top: 2px !important" data-kui="pin-until distance:400px offset-top:24px sticky-above:lg"></div>',
    )
    stubContainer(-100)
    animator.start()
    scheduler.emit(100)
    expect(el().style.getPropertyValue('--kui-progress')).toBe('0.2500')
    expect(matchMedia).toHaveBeenCalledWith('(min-width: 64rem)')

    query.matches = true
    query.dispatchEvent(new Event('change'))
    stubContainer(-200)
    scheduler.emit(200, 1)
    expect(el().style.position).toBe('sticky')
    expect(el().style.top).toBe('24px')
    expect(el().getAttribute('data-kui-pinned')).toBe('true')
    expect(el().style.getPropertyValue('--kui-progress')).toBe('0.5600')

    query.matches = false
    query.dispatchEvent(new Event('change'))
    stubContainer(-300)
    scheduler.emit(300, 2)
    expect(el().style.position).toBe('relative')
    expect(el().style.top).toBe('2px')
    expect(el().style.getPropertyPriority('top')).toBe('important')
    expect(el().getAttribute('data-kui-pinned')).toBe('false')
    expect(el().style.getPropertyValue('--kui-progress')).toBe('0.7500')
    expect(scheduler.subscriberCount()).toBe(1)

    animator.destroy()
    query.matches = true
    query.dispatchEvent(new Event('change'))
    expect(el().style.position).toBe('relative')
    expect(scheduler.subscriberCount()).toBe(0)
  })

  it('retains its spacer outside sticky-below while below: still gates the entire effect', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true }))
    const animator = build(`
      <div id="hold" data-kui="pin-section sticky-below:lg"></div>
      <div id="default" data-kui="pin-until below:lg"></div>
    `)
    animator.start()
    scheduler.emit(100)

    expect(el('#hold').style.position).toBe('')
    expect(el('#hold').getAttribute('data-kui-pinned')).toBe('false')
    expect(el('#hold').nextElementSibling?.hasAttribute('data-kui-spacer')).toBe(true)
    expect(el('#default').hasAttribute('data-kui-pinned')).toBe(false)
    expect(scheduler.subscriberCount()).toBe(1)
    animator.destroy()
  })

  it('rejects competing progress writers inside the sticky breakpoint', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: false }))
    const animator = build('<div data-kui="pin-until sticky-above:lg, scroll-progress below:lg"></div>')
    animator.start()
    expect(scheduler.subscriberCount()).toBe(1)
    expect(el().getAttribute('data-kui-fx')).toBe('pin-until')
    animator.destroy()
  })

  it('keeps a sticky-below hold through unchanged events and unbinds its query on reset', () => {
    const query = Object.assign(new EventTarget(), { matches: false })
    const removeListener = vi.spyOn(query, 'removeEventListener')
    vi.stubGlobal('matchMedia', () => query)
    const animator = build('<div style="position: relative" data-kui="pin-until distance:400px sticky-below:lg"></div>')
    stubContainer(-100)
    try {
      animator.start()
      query.dispatchEvent(new Event('change'))
      scheduler.emit(100)
      expect(el().style.position).toBe('sticky')
      expect(el().getAttribute('data-kui-pinned')).toBe('true')
      query.matches = true
      query.dispatchEvent(new Event('change'))
      scheduler.emit(100, 1)
      expect(el().style.position).toBe('relative')
      expect(el().getAttribute('data-kui-pinned')).toBe('false')
      animator.reset(el())
      expect(removeListener).toHaveBeenCalledWith('change', expect.any(Function))
      query.matches = false
      query.dispatchEvent(new Event('change'))
      expect(el().style.position).toBe('relative')
      expect(scheduler.subscriberCount()).toBe(0)
    } finally {
      animator.destroy()
    }
  })
})
