// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { Animator } from '../src/core/animator.js'
import { build, CAPS, el, idleScheduler } from './support/js-effect-harness.js'
import { catalogRegistry } from './support/registry.js'

const layer = (host = el()) => host.querySelector<HTMLElement>('[data-kui-feedback-layer]')!
const position = (node: HTMLElement) => [node.style.left, node.style.top]
const click = (host: HTMLElement, clientX: number, clientY: number, pointerType = 'mouse') =>
  host.dispatchEvent(Object.assign(new MouseEvent('click', { bubbles: true, detail: 1, clientX, clientY }), { pointerType }))

afterEach(() => vi.restoreAllMocks())

it('places the generated layer at mouse and touch clicks on a bordered host', () => {
  const animator = build('<button data-kui="ripple origin:pointer">Ripple</button>').start()
  const host = el()
  vi.spyOn(host, 'getBoundingClientRect').mockReturnValue({ left: 10, top: 20 } as DOMRect)
  Object.defineProperties(host, { clientLeft: { value: 3 }, clientTop: { value: 5 } })
  click(host, 40, 60)
  expect(position(layer())).toEqual(['27px', '35px'])
  click(host, 20, 30, 'touch')
  expect(position(layer())).toEqual(['7px', '5px'])
  expect(layer().inert).toBe(true)
  expect(layer().getAttribute('aria-hidden')).toBe('true')
  animator.destroy()
})

it('centers keyboard activation and explicit centered confetti', () => {
  const ripple = build('<button data-kui="ripple origin:pointer">Ripple</button>').start()
  click(el(), 40, 60)
  el().click()
  expect(position(layer())).toEqual(['50%', '50%'])
  click(el(), 10, 20)
  ripple.activate(el())
  expect(position(layer())).toEqual(['50%', '50%'])
  ripple.destroy()

  const confetti = build('<button data-kui="confetti-burst origin:center">Celebrate</button>').start()
  click(el(), 40, 60)
  expect(position(layer())).toEqual(['50%', '50%'])
  expect(layer().style.animationName).toBe('kui-confetti-burst')
  confetti.destroy()
})

it('restarts one layer on repeated clicks without animating the host', () => {
  const animator = build('<button data-kui="confetti-burst origin:pointer 750ms 20ms linear"></button>').start()
  const host = el()
  const decoration = layer()
  const cancel = vi.fn()
  Object.defineProperty(decoration, 'getAnimations', {
    value: () => [{ animationName: 'kui-confetti-burst', finished: new Promise(() => {}), cancel }],
  })
  const writes = vi.spyOn(decoration.style, 'setProperty')
  click(host, 20, 30)
  click(host, 40, 60)
  expect(cancel).toHaveBeenCalledOnce()
  expect(writes.mock.calls.filter(([name, value]) => name === 'animation-name' && value === 'none')).toHaveLength(2)
  expect(host.querySelectorAll('[data-kui-feedback-layer]')).toHaveLength(1)
  expect(layer()).toBe(decoration)
  expect(position(decoration)).toEqual(['40px', '60px'])
  expect(decoration.style.animationDuration).toBe('750ms')
  expect(decoration.style.animationTimingFunction).toBe('linear')
  expect(host.style.animationName).toBe('')
  animator.destroy()
})

it('centers a plain synthetic click that has no pointer coordinates', () => {
  const animator = build('<button data-kui="ripple origin:pointer">Ripple</button>').start()
  try {
    const host = el()
    click(host, 20, 30)
    const measure = vi.spyOn(host, 'getBoundingClientRect')
    host.dispatchEvent(new Event('click', { bubbles: true }))
    expect(measure).not.toHaveBeenCalled()
    expect(position(layer())).toEqual(['50%', '50%'])
  } finally {
    animator.destroy()
  }
})

it.each([0, 2])('finishes and cancels the burst with %s generated particles', async (pieces) => {
  const animator = build(`<button data-kui="confetti-burst origin:center pieces:${pieces} on:manual"></button>`).start()
  try {
    const host = el()
    const decoration = layer()
    const nodes = [...decoration.querySelectorAll<HTMLElement>('[data-kui-confetti-piece]')]
    expect(nodes).toHaveLength(pieces)
    const handles = [decoration, ...nodes].map((node, index) => {
      const handle = {
        animationName: index === 0 ? 'kui-confetti-burst' : 'kui-confetti-piece',
        finished: new Promise<void>(() => {}),
        cancel: vi.fn(),
        finish: vi.fn(),
      }
      Object.defineProperty(node, 'getAnimations', { value: () => [handle] })
      return handle
    })
    const instance = animator.stateOf(host)!.instances[0]!

    instance.activate()
    expect(nodes.map((node) => node.style.display)).toEqual(Array(pieces).fill('block'))
    instance.finish()
    await expect(instance.finished).resolves.toBeUndefined()
    for (const { finish } of handles) expect(finish).toHaveBeenCalledOnce()
    expect(nodes.map((node) => node.style.display)).toEqual(Array(pieces).fill('none'))

    instance.activate()
    const completion = instance.finished
    for (const { cancel } of handles) cancel.mockClear()
    instance.cancel()
    await expect(completion).resolves.toBeUndefined()
    for (const { cancel } of handles) expect(cancel).toHaveBeenCalledOnce()
    expect(nodes.map((node) => node.style.display)).toEqual(Array(pieces).fill('none'))
  } finally {
    animator.destroy()
  }
})

it('keeps plain ripple, plain confetti, and existing pieces behavior unchanged', () => {
  const animator = build(`
    <button data-kui="ripple"></button>
    <button data-kui="confetti-burst"></button>
    <button data-kui="confetti-burst pieces:5"></button>
    <button data-kui="confetti-burst origin:center pieces:5"></button>
  `).start()
  const [ripple, burst, pieces, centered] = Array.from(document.querySelectorAll('button'))
  expect(ripple!.style.animationName).toContain('kui-ripple')
  expect(burst!.style.animationName).toContain('kui-confetti-burst')
  expect(pieces!.querySelectorAll(':scope > [data-kui-confetti-piece]')).toHaveLength(5)
  expect(layer(centered!).querySelectorAll(':scope > [data-kui-confetti-piece]')).toHaveLength(5)
  expect(document.querySelectorAll('[data-kui-feedback-layer]')).toHaveLength(1)
  animator.destroy()
})

it('cleans up the opt-in layer and listener without leaving reduced-motion residue', () => {
  const animator = build('<button data-kui="ripple origin:pointer"><span>Authored</span></button>').start()
  const host = el()
  const measure = vi.spyOn(host, 'getBoundingClientRect')
  click(host, 20, 30)
  expect(measure).toHaveBeenCalledOnce()
  animator.reset(host)
  click(host, 40, 60)
  expect(measure).toHaveBeenCalledOnce()
  expect(host.innerHTML).toBe('<span>Authored</span>')
  expect(host.hasAttribute('data-kui-feedback-origin')).toBe(false)
  animator.destroy()

  const reduced = new Animator({
    root: document.body,
    capabilities: { ...CAPS, reducedMotion: true },
    registry: catalogRegistry(),
    scheduler: idleScheduler,
  }).start()
  click(host, 20, 30)
  expect(layer()).toBeNull()
  expect(host.style.animationName).toBe('')
  expect(measure).toHaveBeenCalledOnce()
  reduced.destroy()
  expect(host.hasAttribute('data-kui-feedback-origin')).toBe(false)
  expect(host.hasAttribute('data-kui-rm')).toBe(false)
  expect(host.innerHTML).toBe('<span>Authored</span>')
})

it('installs c34’s ripple layer up front and moves the same node for corner and center clicks', () => {
  const animator = build('<div class="imgbox wide" id="c34" role="img" aria-label="Ripple origin" data-probe style="background:url(./assets/splash/splash-61.jpg) center/cover;position:relative;overflow:hidden" data-kui="ripple origin:pointer on:click"></div>').start()
  try {
    const host = el()
    vi.spyOn(host, 'getBoundingClientRect').mockReturnValue({ left: 10, top: 20 } as DOMRect)
    const node = host.querySelector<HTMLElement>(':scope > [data-kui-feedback-layer="ripple"]')!
    expect(node).not.toBeNull()
    click(host, 12, 24)
    expect(position(node)).toEqual(['2px', '4px'])
    click(host, 60, 70)
    expect(position(node)).toEqual(['50px', '50px'])
    expect(layer(host)).toBe(node)
  } finally {
    animator.destroy()
  }
})
