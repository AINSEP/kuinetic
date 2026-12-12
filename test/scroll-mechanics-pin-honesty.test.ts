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

describe('pin — gate:hold', () => {
  it('tracks the scroll range below the gate without writing sticky styles', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: false }))
    const animator = build('<div style="position: relative; top: 2px" data-kui="pin-until distance:400px above:lg gate:hold"></div>')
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

  it('accepts below: and leaves invalid gate keywords on the default behavior', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true }))
    const animator = build(`
      <div id="hold" data-kui="pin-section below:lg gate:hold"></div>
      <div id="invalid" data-kui="pin-until below:lg gate:unknown"></div>
      <div id="default" data-kui="pin-until below:lg gate:effect"></div>
    `)
    animator.start()
    scheduler.emit(100)

    expect(el('#hold').style.position).toBe('')
    expect(el('#hold').getAttribute('data-kui-pinned')).toBe('false')
    expect(el('#hold').nextElementSibling?.hasAttribute('data-kui-spacer')).toBe(true)
    expect(el('#invalid').hasAttribute('data-kui-pinned')).toBe(false)
    expect(el('#default').hasAttribute('data-kui-pinned')).toBe(false)
    expect(scheduler.subscriberCount()).toBe(1)
    animator.destroy()
  })

  it('rejects competing progress writers even on opposite gates', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: false }))
    const animator = build('<div data-kui="pin-until above:lg gate:hold, scroll-progress below:lg"></div>')
    animator.start()
    expect(scheduler.subscriberCount()).toBe(1)
    expect(el().getAttribute('data-kui-fx')).toBe('pin-until')
    animator.destroy()
  })
})
