// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { compile } from '../src/core/compile.js'
import { describeEffect } from '../src/core/describe.js'
import { parse } from '../src/core/parse.js'
import { validate } from '../src/core/params.js'
import { createStyleLedger } from '../src/core/owned-styles.js'
import { readEffectParams } from '../src/core/js-params.js'
import type { PrepareContext } from '../src/core/effect-context.js'
import { SPATIAL_STACK_PRIMITIVE } from '../src/effects/carousel/stack.js'
import { catalogRegistry } from './support/registry.js'
import { FACE_ATTR, WRAP_ATTR } from '../src/effects/carousel/deck.js'

const markup = [
  'carousel-stack leave:swipe leave-x:260px leave-rotate:18deg rest-rotate:5deg pile:flat travel:auto',
  'carousel-stack leave:swipe leave-x:240px leave-rotate:10deg pile:flat rise:6px travel:auto',
]

function pointer(host: HTMLElement, type: string, dx: number) {
  const event = new Event(type, { bubbles: true })
  Object.assign(event, { clientX: dx, clientY: 0, pointerId: 1, button: 0 })
  host.dispatchEvent(event)
}

function mount(values: Record<string, string> = {}) {
  document.body.innerHTML = `<div data-kui-fx="carousel-stack">${'<a href="#">Card</a>'.repeat(6)}</div>`
  const host = document.body.firstElementChild as HTMLElement
  const cards = [...host.querySelectorAll('a')]
  const wrapped: Element[] = []
  const warn = vi.fn()
  const ctx = {
    doc: document,
    win: {
      setTimeout: (cb: () => void, ms: number) => setTimeout(cb, ms),
      clearTimeout: (handle: number) => clearTimeout(handle),
      requestAnimationFrame: (cb: FrameRequestCallback) => requestAnimationFrame(cb),
      cancelAnimationFrame: (handle: number) => cancelAnimationFrame(handle),
      getComputedStyle: (node: Element) => {
        if (node.hasAttribute(WRAP_ATTR)) wrapped.push(node)
        return window.getComputedStyle(node)
      },
    } as unknown as Window,
    reducedMotion: false,
    style: createStyleLedger(host),
    warn,
  } as unknown as PrepareContext
  const instance = SPATIAL_STACK_PRIMITIVE.prepare!(host, readEffectParams(values, SPATIAL_STACK_PRIMITIVE.parameters, ctx.warn), ctx)
  instance.activate()
  return { host, cards, wrapped, warn, destroy() { instance.destroy(); ctx.style.restore() } }
}

beforeEach(() => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'requestAnimationFrame', 'cancelAnimationFrame', 'performance'] }))
afterEach(() => { vi.useRealTimers(); document.body.replaceChildren() })

it('compiles exact lab markup without warnings and leaves plain stacks without new output', () => {
  const registry = catalogRegistry()
  for (const value of markup) expect(compile(parse(value), registry, 'time').warnings).toEqual([])
  const { host, cards, destroy } = mount()
  pointer(host, 'pointerdown', 0)
  pointer(host, 'pointermove', -120)
  expect(cards[0]!.getAttribute(FACE_ATTR)).toBe('back')
  expect(host.hasAttribute('data-kui-stack-leave')).toBe(false)
  expect(host.hasAttribute('data-kui-stack-pile')).toBe(false)
  expect(host.style.getPropertyValue('--kui-stack-swipe-sign')).toBe('')
  destroy()
})

it.each([-1, 1])('advances one place for direction %s, keeps the leaving card through half a place, and restores', direction => {
  const { host, cards, destroy } = mount({ leave: 'swipe', travel: '200' })
  expect(cards[5]!.hasAttribute('inert')).toBe(true)
  pointer(host, 'pointerdown', 0)
  pointer(host, 'pointermove', direction * 120)
  expect(host.style.getPropertyValue('--kui-stack-swipe-sign')).toBe(String(direction))
  expect(cards[0]!.getAttribute(FACE_ATTR)).toBe('front')
  expect(cards[0]!.hasAttribute('inert')).toBe(false)
  expect(Number(host.style.getPropertyValue('--kui-step-position'))).toBeCloseTo(0.6)
  pointer(host, 'pointerup', direction * 120)
  expect(host.getAttribute('data-kui-step')).toBe('1')
  expect(cards[0]!.getAttribute(FACE_ATTR)).toBe('back')
  expect(cards[0]!.hasAttribute('inert')).toBe(true)
  destroy()
  expect(host.hasAttribute('data-kui-stack-leave')).toBe(false)
  expect(cards.every(card => !card.hasAttribute(FACE_ATTR) && !card.hasAttribute('inert'))).toBe(true)
  expect(host.style.getPropertyValue('--kui-stack-swipe-sign')).toBe('')
})

it('returns a short swipe, keeps a long swipe visible until release, and recycles hidden cards without a transition', () => {
  const { host, cards, wrapped, destroy } = mount({ leave: 'swipe' })
  pointer(host, 'pointerdown', 0)
  pointer(host, 'pointermove', 20)
  pointer(host, 'pointerup', 20)
  expect(host.getAttribute('data-kui-step')).toBe('0')
  for (let step = 0; step < 6; step++) {
    pointer(host, 'pointerdown', 0)
    pointer(host, 'pointermove', 1000)
    expect(cards[step]!.getAttribute(FACE_ATTR)).toBe('front')
    expect(cards[step]!.hasAttribute('inert')).toBe(false)
    expect(Number(host.style.getPropertyValue('--kui-step-position'))).toBeCloseTo((step + 1) % 6 - 0.001, 4)
    pointer(host, 'pointerup', 1000)
    expect(host.getAttribute('data-kui-step')).toBe(String((step + 1) % 6))
    for (let index = 0; index < cards.length; index++) {
      const card = cards[index]!
      const stable = (Number(card.style.getPropertyValue('--kui-offset')) + Number(host.getAttribute('data-kui-step')) + 6) % 6
      expect(stable).toBe(index)
    }
  }
  expect(wrapped).toContain(cards[0])
  expect(cards.some(card => card.hasAttribute(WRAP_ATTR))).toBe(false)
  destroy()
})

it('a swiped card fades by default, an explicit zero keeps it opaque', () => {
  const css = readFileSync('src/css/carousel.css', 'utf8')
  expect(css).toMatch(/\[data-kui-stack-leave='swipe'\][\s\S]*?--kui-stack-leave-fade: 1;/)
  expect(SPATIAL_STACK_PRIMITIVE.parameters['leave-fade']!.default).toBe('1')
  expect(compile(parse('carousel-stack leave:swipe leave-fade:0'), catalogRegistry(), 'time').vars['--kui-stack-leave-fade']).toBe('0')
})

it('keeps fade optional and resting tilt tied to card index rather than current stack place', () => {
  const css = readFileSync('src/css/carousel.css', 'utf8')
  expect(css).toContain('1 - var(--kui-stack-leave-fade, 2) * var(--kui-stack-gone)')
  expect(css).toContain('mod(var(--kui-offset, 0) + var(--kui-step, 0), max(1, var(--kui-item-count, 1)))')
  expect(css).toContain('var(--kui-stack-rest-rotate, 0deg)')
  expect(css).toContain('var(--kui-stack-leave-x, calc(-1 * var(--kui-stack-shift, 48px)))')
  const registry = catalogRegistry()
  expect(compile(parse('carousel-stack leave:swipe leave-fade:1'), registry, 'time').vars['--kui-stack-leave-fade']).toBe('1')
  const plain = compile(parse('carousel-stack'), registry, 'time')
  expect(Object.keys(plain.vars).some(key => key.includes('leave') || key.includes('rest-rotate'))).toBe(false)
})

it.each([
  { values: { leave: 'swipe', travel: 'auto', 'leave-x': '-260px' }, pixels: 260, fallback: false },
  { values: { leave: 'swipe', travel: 'auto' }, pixels: 300, fallback: false },
  { values: { leave: 'swipe', travel: 'auto', 'leave-x': 'calc(240px + 10px)' }, pixels: 220, fallback: true },
  { values: { leave: 'swipe', travel: 'auto', 'leave-x': '0.5px' }, pixels: 220, fallback: true },
  { values: { travel: 'auto' }, pixels: 220, fallback: true },
  { values: { leave: 'swipe', 'leave-x': '300px' }, pixels: 220, fallback: false },
])('uses $pixels pixels per card for $values', ({ values, pixels, fallback }) => {
  const { host, warn, destroy } = mount(values as Record<string, string>)
  pointer(host, 'pointerdown', 0)
  const direction = values.leave === 'swipe' ? 1 : -1
  pointer(host, 'pointermove', direction * (pixels / 4 - 1))
  expect(Number(host.style.getPropertyValue('--kui-step-position'))).toBeCloseTo(0.25, 2)
  pointer(host, 'pointerup', direction * (pixels / 4 - 1))
  if (values.leave === 'swipe') {
    expect(host.getAttribute('data-kui-step')).toBe('0')
    pointer(host, 'pointerdown', 0)
    pointer(host, 'pointermove', pixels / 4 + 1)
    pointer(host, 'pointerup', pixels / 4 + 1)
    expect(host.getAttribute('data-kui-step')).toBe('1')
  }
  if (fallback) expect(warn).toHaveBeenCalledWith(expect.stringContaining('using 220'))
  else expect(warn).not.toHaveBeenCalled()
  destroy()
})

it('owns the flat marker and leaves explicit geometry overrides inline', () => {
  const { host, destroy } = mount({ pile: 'flat' })
  expect(host.getAttribute('data-kui-stack-pile')).toBe('flat')
  expect(compile(parse(markup[1]!), catalogRegistry(), 'time').vars).toMatchObject({
    '--kui-stack-rise': '6px',
    '--kui-travel': 'auto',
  })
  destroy()
  expect(host.hasAttribute('data-kui-stack-pile')).toBe(false)
})

it('validates and describes the stack-only number-or-auto travel parameter', () => {
  const spec = SPATIAL_STACK_PRIMITIVE.parameters.travel!
  expect(validate('auto', spec)).toEqual({ ok: true, value: 'auto' })
  expect(validate('160', spec)).toEqual({ ok: true, value: '160' })
  for (const input of ['automatic', '0', '1px', 'calc(200 + 20)']) expect(validate(input, spec).ok).toBe(false)
  const registry = catalogRegistry()
  const travel = describeEffect(registry, 'carousel-stack')!.params.find(param => param.name === 'travel')
  expect(travel).toMatchObject({ type: 'number|keyword', default: '220', minimum: 1, spellings: ['220', 'auto'] })
  expect(compile(parse('carousel-3d travel:auto'), registry, 'time').warnings.join()).toContain('parameter "travel"')
})
