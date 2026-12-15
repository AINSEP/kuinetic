// @vitest-environment jsdom
import { expect, it, vi } from 'vitest'
import { Animator } from '../src/core/animator.js'
import { CAPS } from './support/animator-harness.js'
import { catalogRegistry } from './support/registry.js'
import { build, el, reporter, scheduler, stubRect } from './support/scroll-mechanics-harness.js'

it('warns only when a pin consumer requests a latch without publishing progress itself', () => {
  const animator = build(`
    <section data-kui="pin-section">
      <div data-kui="fade-up timeline:pin latch:true"></div>
      <div data-kui="fade-up timeline:pin"></div>
    </section>
    <section data-kui="pin-section latch:true, fade-up timeline:pin"></section>`)
  animator.start()
  try {
    expect(reporter.messages.filter(message => message.includes('latch:true'))).toEqual([
      expect.stringMatching(/timeline:pin.*latch:true.*pin-section/),
    ])
  } finally {
    animator.destroy()
    document.body.replaceChildren()
  }
})

it('tracks backwards before the endpoint, then latches until reinstalled', () => {
  const animator = build('<div data-kui="scroll-progress distance:400px latch:true"></div>')
  const meter = el()
  const progress = (): number => Number(meter.style.getPropertyValue('--kui-progress'))
  stubRect(meter, 0)
  animator.start()
  try {
    scheduler.emit(0)
    scheduler.emit(200)
    expect(progress()).toBe(0.5)
    scheduler.emit(100)
    expect(progress()).toBe(0.25)
    scheduler.emit(400)
    expect(progress()).toBe(1)
    scheduler.emit(100)
    expect(progress()).toBe(1)

    animator.reset(meter)
    animator.process(meter)
    scheduler.emit(0)
    scheduler.emit(100)
    expect(progress()).toBe(0.25)
  } finally {
    animator.destroy()
    document.body.replaceChildren()
  }
})

it('latches the page-length source of scroll-progress too', () => {
  const animator = build('<div data-kui="scroll-progress page:true latch:true"></div>')
  const scroller = document.scrollingElement ?? document.documentElement
  const oldHeight = Object.getOwnPropertyDescriptor(scroller, 'scrollHeight')
  Object.defineProperty(scroller, 'scrollHeight', { configurable: true, value: 1800 })
  const read = (): number => Number(el().style.getPropertyValue('--kui-progress'))
  animator.start()
  try {
    scheduler.emit(500)
    expect(read()).toBe(0.5)
    scheduler.emit(1000)
    scheduler.emit(300)
    expect(read()).toBe(1)
  } finally {
    animator.destroy()
    if (oldHeight) Object.defineProperty(scroller, 'scrollHeight', oldHeight)
    else Reflect.deleteProperty(scroller, 'scrollHeight')
    document.body.replaceChildren()
  }
})

it('latches a native scroll timeline and leaves a time-driven animation running normally', async () => {
  document.body.innerHTML = `
    <div id="scroll" data-kui="scroll-fade timeline:scroll latch:true"></div>
    <div id="clock" data-kui="fade-up on:load latch:true"></div>`
  const cases = [
    { element: el('#scroll'), name: 'kui-scroll-fade', pause: vi.fn() },
    { element: el('#clock'), name: 'kui-in-up', pause: vi.fn() },
  ]
  for (const { element, name, pause } of cases) {
    element.getAnimations = () => [{
      animationName: name, finished: Promise.resolve(), pause,
    }] as unknown as Animation[]
  }
  const animator = new Animator({ root: document.body, registry: catalogRegistry(), capabilities: CAPS })
  animator.start()
  try {
    await Promise.resolve()
    expect(cases[0]!.pause).toHaveBeenCalledOnce()
    expect(cases[1]!.pause).not.toHaveBeenCalled()
  } finally {
    animator.destroy()
    document.body.replaceChildren()
  }
})
