// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { Animator } from '../src/core/animator.js'
import { collectingReporter } from '../src/core/reporter.js'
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

it.each([0, 2])('finishes and cancels the burst with %s generated particles', (pieces) => {
  const animator = build(`<button data-kui="confetti-burst origin:center pieces:${pieces} on:manual"></button>`).start()
  try {
    const host = el()
    expect(layer().querySelectorAll('[data-kui-confetti-piece]')).toHaveLength(pieces)
    const instance = animator.stateOf(host)!.instances[0]!

    instance.activate()
    expect(() => instance.finish()).not.toThrow()
    expect(instance.finished).toBeInstanceOf(Promise)

    instance.activate()
    expect(() => instance.cancel()).not.toThrow()
    expect(instance.finished).toBeInstanceOf(Promise)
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

const skeleton = `
  <div>
    <div id="placeholder" class="skeleton"></div>
    <div id="authored-hidden" class="skeleton" hidden="until-found"></div>
    <div><span id="nested" class="skeleton"></span></div>
    <p class="skeleton" hidden data-kui="skeleton-to-content placeholder:.skeleton on:click via:#load">Loaded</p>
    <button id="load">Load</button>
  </div>
  <div id="unrelated" class="skeleton"></div>
`

it('skeleton swaps and restores its siblings', async () => {
  const animator = build(skeleton).start()
  try {
    const content = el()
    const trigger = document.querySelector<HTMLButtonElement>('#load')!
    const placeholder = document.querySelector<HTMLElement>('#placeholder')!
    const authoredHidden = document.querySelector<HTMLElement>('#authored-hidden')!
    // `hidden` is `boolean | 'until-found'` in the DOM types.
    const hiddenAtFadeStart: HTMLElement['hidden'][] = []
    Object.defineProperty(content, 'getAnimations', {
      value: () => {
        hiddenAtFadeStart.push(content.hidden)
        return []
      },
    })

    expect(content.hidden).toBe(true)
    expect(placeholder.hidden).toBe(false)
    const finished = new Promise<void>((resolve) => {
      content.addEventListener('kui:finish', () => resolve(), { once: true })
    })
    trigger.click()
    expect(hiddenAtFadeStart).toEqual([false])
    expect(content.hidden).toBe(false)
    expect(placeholder.hidden).toBe(true)
    expect(document.querySelector('#nested')!.hasAttribute('hidden')).toBe(false)
    expect(document.querySelector('#unrelated')!.hasAttribute('hidden')).toBe(false)
    await finished

    trigger.click()
    expect(hiddenAtFadeStart).toEqual([false, false])
    expect(content.hidden).toBe(false)
    expect(placeholder.hidden).toBe(true)
    animator.reset(content)
    expect(content.hidden).toBe(true)
    expect(placeholder.hidden).toBe(false)
    expect(authoredHidden.getAttribute('hidden')).toBe('until-found')
  } finally {
    animator.destroy()
  }
})

it('completes the skeleton swap under reduced motion and restores the markup on destroy', () => {
  document.body.innerHTML = skeleton
  const animator = new Animator({
    root: document.body,
    capabilities: { ...CAPS, reducedMotion: true },
    registry: catalogRegistry(),
    scheduler: idleScheduler,
  }).start()
  const content = el()
  const placeholder = document.querySelector<HTMLElement>('#placeholder')!
  try {
    expect(content.hidden).toBe(false)
    expect(placeholder.hidden).toBe(true)
  } finally {
    animator.destroy()
  }
  expect(content.hidden).toBe(true)
  expect(placeholder.hidden).toBe(false)
})

it('warns about an invalid skeleton placeholder selector without changing visibility', () => {
  const reporter = collectingReporter()
  const animator = build(skeleton.replace('placeholder:.skeleton', 'placeholder:['), reporter).start()
  try {
    expect(reporter.messages).toContain('skeleton-to-content placeholder:"[" is not a valid selector')
    document.querySelector<HTMLButtonElement>('#load')!.click()
    expect(el().hidden).toBe(true)
    expect(document.querySelector('#placeholder')!.hasAttribute('hidden')).toBe(false)
  } finally {
    animator.destroy()
  }
})

it('leaves the skeleton swap inactive when validation empties the placeholder selector', () => {
  const reporter = collectingReporter()
  const animator = build(skeleton, reporter)
  const content = el()
  content.setAttribute('data-kui', 'skeleton-to-content placeholder:" " on:click via:#load')
  content.setAttribute('hidden', 'until-found')
  try {
    animator.start()
    document.querySelector<HTMLButtonElement>('#load')!.click()
    expect(content.getAttribute('hidden')).toBe('until-found')
    expect(document.querySelector('#placeholder')!.hasAttribute('hidden')).toBe(false)
    expect(reporter.messages).toEqual([expect.stringContaining('parameter "placeholder": empty value')])
  } finally {
    animator.destroy()
  }
})

it.each([false, true])('preserves content visibility without matching siblings (detached: %s)', detached => {
  const reporter = collectingReporter()
  const animator = build('<div><span class="skeleton"></span></div>', reporter).start()
  const content = document.createElement('p')
  content.className = 'skeleton'
  content.hidden = true
  content.setAttribute('data-kui', 'skeleton-to-content placeholder:.skeleton on:manual')
  if (!detached) document.body.append(content)
  try {
    animator.scan(content)
    expect(animator.stateOf(content)).toBeDefined()
    animator.activate(content)
    expect(content.hidden).toBe(true)
    expect(document.querySelector('span.skeleton')!.hasAttribute('hidden')).toBe(false)
    expect(reporter.messages).toEqual([])
  } finally {
    animator.destroy()
  }
})
