// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createActivationBinder } from '../src/core/activation.js'
import { Animator } from '../src/core/animator.js'
import { defaultCapabilities } from '../src/core/capabilities.js'
import { catalogRegistry } from './support/registry.js'
import { fakeRoot, fakeScheduler } from './support/scroll-mechanics-harness.js'

const signProperty = '--kui-scroll-reveal-sign'
let animator: Animator

function mount(reducedMotion = false, activation = '') {
  document.body.innerHTML = `<article data-kui="reveal-direction-aware distance:48px 800ms ${activation}">Reveal</article>`
  const el = document.querySelector('article')!
  const scheduler = fakeScheduler()
  let top = 100
  let notify!: IntersectionObserverCallback
  const observer = { observe() {}, unobserve() {}, disconnect() {} } as unknown as IntersectionObserver

  animator = new Animator({
    root: document.body,
    registry: catalogRegistry(),
    capabilities: defaultCapabilities({ intersectionObserver: true, individualTransforms: true, reducedMotion }),
    binder: createActivationBinder({
      createObserver: (callback) => {
        notify = callback
        return observer
      },
    }),
    scheduler,
    rootResolver: () => ({ ...fakeRoot, metrics: () => ({ ...fakeRoot.metrics(), scrollTop: top }) }),
  }).start()

  return {
    el,
    scheduler,
    sign: () => el.style.getPropertyValue(signProperty),
    scrollTo(next: number, frame = true) {
      top = next
      if (frame) scheduler.emit(top)
    },
    enter(inside = true) {
      const rect = el.getBoundingClientRect()
      notify([{
        target: el,
        isIntersecting: inside,
        intersectionRatio: inside ? 1 : 0,
        boundingClientRect: rect,
        intersectionRect: rect,
        rootBounds: rect,
        time: 0,
      }], observer)
    },
  }
}

afterEach(() => {
  animator.destroy()
  document.body.replaceChildren()
})

describe('reveal-direction-aware', () => {
  it.each([
    ['stationary', 100, '1'],
    ['scrolling down', 140, '1'],
    ['scrolling up', 60, '-1'],
  ] as const)('latches the origin once on entry when %s', (_direction, top, expected) => {
    const { el, scheduler, sign, scrollTo, enter } = mount()
    expect(el.getAttribute('data-kui-state')).toBe('ready')
    expect(el.style.animationName).toBe('kui-reveal-direction-aware')
    expect(el.style.animationDuration).toBe('800ms')
    expect(el.style.getPropertyValue('--kui-distance')).toBe('48px')
    expect(scheduler.subscriberCount()).toBe(1)

    scrollTo(top)
    scrollTo(top) // An unchanged frame keeps the last movement.
    enter()
    expect(sign()).toBe(expected)
    expect(scheduler.subscriberCount()).toBe(0)

    scrollTo(200 - top)
    enter()
    expect(sign()).toBe(expected)
    animator.reset(el)
    expect(sign()).toBe('')
  })

  it('picks up a reversal before the scheduler delivers its next frame', () => {
    const { el, sign, scrollTo, enter } = mount()
    scrollTo(140)
    scrollTo(120, false)
    const writes = vi.spyOn(el.style, 'setProperty')
    enter()
    expect(sign()).toBe('-1')
    const properties = writes.mock.calls.map(([property]) => property)
    writes.mockRestore()
    expect(properties.indexOf(signProperty)).toBeLessThan(properties.indexOf('animation-name'))
  })

  it.each(['on:enter/leave', 'actions:play/reset/play/reset'])('samples each entry for %s', async (activation) => {
    const { el, scheduler, sign, scrollTo, enter } = mount(false, activation)
    scrollTo(140)
    enter()
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(sign()).toBe('1')
    expect(scheduler.subscriberCount()).toBe(1)

    scrollTo(200)
    enter(false)
    await new Promise((resolve) => setTimeout(resolve, 0))
    scrollTo(180) // Moving up, but still below the first entry's scroll position.
    expect(sign()).toBe('1')
    enter()
    expect(sign()).toBe('-1')
    animator.reset(el)
    expect(scheduler.subscriberCount()).toBe(0)
  })

  it('unsubscribes if the declaration is reset before entry', () => {
    const { el, scheduler, sign, enter } = mount()
    animator.reset(el)
    expect(scheduler.subscriberCount()).toBe(0)
    enter()
    expect(sign()).toBe('')
  })

  it('keeps reduced-motion content visible without subscribing', () => {
    const { el, scheduler, sign } = mount(true)
    expect(el.getAttribute('data-kui-state')).toBe('finished')
    expect(scheduler.subscriberCount()).toBe(0)
    expect(sign()).toBe('')
  })
})
