// @vitest-environment jsdom
import { expect, it } from 'vitest'
import { build, el, scheduler, stubRect } from './support/scroll-mechanics-harness.js'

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
