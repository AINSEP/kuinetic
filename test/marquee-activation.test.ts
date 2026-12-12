// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ActivationBinder } from '../src/core/activation.js'
import { Animator } from '../src/core/animator.js'
import { ATTR } from '../src/core/attrs.js'
import { defaultCapabilities } from '../src/core/capabilities.js'
import { collectingReporter } from '../src/core/reporter.js'
import type { Activation } from '../src/core/types.js'
import { catalogRegistry } from './support/registry.js'

/**
 * A marquee has to start by itself.
 *
 * `ambient.ts` states the rule for continuous motion: such a primitive "declares
 * `reducedMotion: 'disable'` and starts on `load` rather than waiting on a scroll-triggered
 * `enter`", and every ambient primitive sets both. `text-marquee` set only the first half, so a
 * bare `data-kui="marquee 42s"` resolved to `enter`, which `style-plan.ts` gates as `deferred` and
 * stamps `animation-play-state: paused`.
 *
 * It compiled correctly and reported `data-kui-state="ready"` the whole time. Measured on a real
 * page with the marquee fully in view, it never ran — so this was not an observer that had simply
 * not fired yet. Every page carrying one had to know to write `on:load`.
 *
 * These assert the symptom rather than the metadata: a test that read
 * `primitive.defaultActivation === 'load'` would only restate the line that was missing, and would
 * still have passed if the gate downstream decided otherwise.
 */

const CAPS = defaultCapabilities({
  viewTimeline: true,
  scrollTimeline: true,
  animationRange: true,
  individualTransforms: true,
  scrollTimelineName: true,
  viewTransitions: true,
  intersectionObserver: true,
  motionPath: true,
})

/**
 * A binder that RECORDS a binding and waits, rather than firing it.
 *
 * This distinction is the whole test. An earlier version of this file passed
 * `createActivationBinder({ createObserver: undefined })`, and with no observer to wait on, that
 * binder activates immediately — so `enter` behaved exactly like `load` and the suite stayed green
 * with the bug reintroduced. It asserted nothing. Recording the binding instead is what makes a
 * deferred activation observably deferred.
 */
interface RecordingBinder extends ActivationBinder {
  bindings: Array<{ el: Element; activation: Activation }>
  fire(el: Element): void
}

function recordingBinder(): RecordingBinder {
  const bindings: RecordingBinder['bindings'] = []
  const callbacks = new Map<Element, () => void>()
  const binder: RecordingBinder = {
    bindings,
    bind(el, activation, request) {
      bindings.push({ el, activation })
      callbacks.set(el, () => request.activate())
      return () => callbacks.delete(el)
    },
    fire(el) {
      callbacks.get(el)?.()
    },
    destroy() {},
  }
  return binder
}

let binder: RecordingBinder
let animator: Animator

function build(html: string, beforeStart?: (track: HTMLElement) => void): void {
  document.body.innerHTML = html
  beforeStart?.(el())
  binder = recordingBinder()
  animator = new Animator({
    root: document.body,
    registry: catalogRegistry(),
    capabilities: CAPS,
    reporter: collectingReporter(),
    binder,
  })
  animator.start()
}

const el = (): HTMLElement => document.body.querySelector('[data-kui]') as HTMLElement

beforeEach(() => {
  document.body.innerHTML = ''
})

afterEach(() => {
  animator.destroy()
  vi.unstubAllGlobals()
})

describe('marquee activation', () => {
  it('runs a bare marquee without waiting to be told', () => {
    build('<div data-kui="marquee 42s"><span>a</span><span>a</span></div>')
    expect(el().style.getPropertyValue('animation-play-state')).toBe('running')
    expect(el().getAttribute(ATTR.state)).toBe('running')
    // Nothing is waiting on a viewport crossing. This is the assertion the bug actually violated.
    expect(binder.bindings).toHaveLength(0)
  })

  it('still runs when an author writes on:load, which is now redundant rather than required', () => {
    build('<div data-kui="marquee 42s on:load"><span>a</span><span>a</span></div>')
    expect(el().style.getPropertyValue('animation-play-state')).toBe('running')
  })

  it('leaves the scroll-linked variant to its timeline instead of starting it on a clock', () => {
    // `marquee-scroll-linked` takes its position from `animation-timeline: scroll()`, so the
    // activation default must not matter to it. Named here so that changing the default again
    // cannot quietly convert a scroll-driven marquee into a time-driven one.
    build(
      '<div data-kui="marquee-scroll-linked timeline:scroll"><span>a</span><span>a</span></div>',
    )
    expect(el().getAttribute(ATTR.normalized)).toContain('marquee-scroll-linked')
  })
})

describe('marquee speed', () => {
  const duration = (): string => el().style.getPropertyValue('--kui-text-marquee-duration')
  const easing = (): string => el().style.getPropertyValue('--kui-text-marquee-ease')

  it('measures half the track, recalculates on resize and restores authored timing', () => {
    let width = 0
    let resized!: () => void
    const observe = vi.fn()
    const disconnect = vi.fn()
    vi.stubGlobal('ResizeObserver', class {
      constructor(notify: () => void) { resized = notify }
      observe = observe
      disconnect = disconnect
    })
    build('<div data-kui="marquee speed:80" style="--kui-text-marquee-ease:ease-in"><span>A</span><span>A</span></div>',
      (node) => Object.defineProperty(node, 'offsetWidth', { get: () => width }))
    expect(el().style.animationDuration).toContain('var(--kui-text-marquee-duration')
    expect(duration()).toBe('')
    expect(easing()).toBe('linear')
    expect(observe).toHaveBeenCalledWith(el())

    width = 480
    resized()
    expect(duration()).toBe('3s')
    width = 0
    resized()
    expect(duration()).toBe('3s')
    width = 640
    resized()
    expect(duration()).toBe('4s')

    animator.destroy()
    expect(disconnect).toHaveBeenCalledOnce()
    expect(duration()).toBe('')
    expect(easing()).toBe('ease-in')
  })

  it('keeps a keyed duration even when the track is measurable', () => {
    build('<div data-kui="marquee duration:12s speed:80"></div>',
      (node) => Object.defineProperty(node, 'offsetWidth', { value: 480 }))
    expect(duration()).toBe('12s')
    expect(easing()).toBe('')
  })

  it.each([
    ['ease:ease-in-out', 'ease-in-out', 'var(--kui-text-marquee-ease'],
    ['ease-in-out', '', 'ease-in-out'],
  ])('measures duration without overriding %s', (token, expectedEase, timingFunction) => {
    build(`<div data-kui="marquee speed:80 ${token}"></div>`,
      (node) => Object.defineProperty(node, 'offsetWidth', { value: 480 }))
    expect(duration()).toBe('3s')
    expect(easing()).toBe(expectedEase)
    expect(el().style.animationTimingFunction).toContain(timingFunction)
  })

  it.each([
    'marquee speed:0',
    'marquee speed:80 12s',
    'marquee-scroll-linked speed:80 timeline:scroll',
  ])('keeps ordinary timing for %s', (effect) => {
    build(`<div data-kui="${effect}"><span>A</span><span>A</span></div>`)
    expect(duration()).toBe('')
    expect(easing()).toBe('')
  })
})
