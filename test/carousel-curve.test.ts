// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { collectingReporter } from '../src/core/reporter.js'
import { createCurveAttachment } from '../src/effects/carousel/curve.js'
import { build } from './support/js-effect-harness.js'

afterEach(() => {
  vi.useRealTimers()
  document.body.replaceChildren()
})

function setSource(image: HTMLImageElement, source: string, width: number): void {
  Object.defineProperties(image, {
    currentSrc: { configurable: true, value: source },
    naturalWidth: { configurable: true, value: width },
  })
}

it('uses the resolved image, preserves its alt text and cleans up as slides are removed', () => {
  document.body.innerHTML = '<figure><img alt="Cliffs"></figure><figure><img alt="Hills"></figure><figure>Caption</figure>'
  const [first, second, text] = [...document.body.children] as HTMLElement[]
  const left = first!.querySelector('img')!
  const right = second!.querySelector('img')!
  setSource(left, 'https://example.com/cliffs.jpg', 640)
  const warn = vi.fn()
  const attachment = createCurveAttachment(warn)
  attachment.render([first!, second!, text!], 3)
  expect(warn).not.toHaveBeenCalled()
  const mesh = first!.querySelector<HTMLSpanElement>('[data-kui-curve-mesh]')!
  const pending = second!.querySelector<HTMLSpanElement>('[data-kui-curve-mesh]')!
  expect(mesh.getAttribute('aria-hidden')).toBe('true')
  expect(mesh.children).toHaveLength(12)
  expect(mesh.lastElementChild?.getAttribute('style')).toContain('--kui-curve-strip: 11')
  expect(left.alt).toBe('Cliffs')
  expect(mesh.style.getPropertyValue('--kui-curve-image')).toContain('cliffs.jpg')
  expect(pending.getAttribute('style')).toBeNull()
  expect(text!.querySelector('[data-kui-curve-mesh]')).toBeNull()

  setSource(right, 'https://example.com/hills.jpg', 0)
  right.dispatchEvent(new Event('load'))
  expect(pending.getAttribute('style')).toBeNull()
  setSource(right, 'https://example.com/hills@2x.jpg', 1280)
  right.dispatchEvent(new Event('load'))
  expect(pending.style.getPropertyValue('--kui-curve-image')).toContain('hills@2x.jpg')

  attachment.render([second!, text!], 2)
  expect(mesh.isConnected).toBe(false)
  expect(second!.lastElementChild).toBe(pending)
  setSource(left, 'https://example.com/removed.jpg', 320)
  left.dispatchEvent(new Event('load'))
  expect(mesh.style.getPropertyValue('--kui-curve-image')).toContain('cliffs.jpg')
  right.dispatchEvent(new Event('error'))
  expect(pending.getAttribute('style')).toBeNull()

  attachment.release()
  expect(pending.isConnected).toBe(false)
  right.dispatchEvent(new Event('load'))
  expect(pending.getAttribute('style')).toBeNull()
})

it('warns once for direct images and still curves wrapped images beside them', () => {
  vi.useFakeTimers()
  const reporter = collectingReporter()
  const animator = build(`<div data-kui="carousel-3d shape:curve autoplay:2s">
    <img alt="Cliffs"><img alt="Hills"><figure><img alt="Trees"><figcaption>Trees</figcaption></figure>
  </div>`, reporter)
  animator.start()
  vi.advanceTimersByTime(2000)
  expect(reporter.messages.filter(message => message.includes('Wrap each <img> in a <figure>'))).toHaveLength(1)
  expect(document.querySelector('figure > img + [data-kui-curve-mesh] + figcaption')?.textContent).toBe('Trees')
  animator.destroy()
})

it('registers the curve as a carousel-3d shape and advances it on the normal timed deck', () => {
  vi.useFakeTimers()
  const animator = build(`<div id="curve" data-kui="carousel-3d shape:curve autoplay:2s">
    <figure><img alt="Cliffs"></figure><figure><img alt="Hills"></figure><figure><img alt="Trees"></figure>
  </div>`)
  animator.start()
  const deck = document.getElementById('curve')!
  expect(deck.getAttribute('data-kui-ring-shape')).toBe('curve')
  expect(deck.querySelectorAll('[data-kui-curve-mesh]')).toHaveLength(3)
  expect(deck.getAttribute('data-kui-step')).toBe('0')
  vi.advanceTimersByTime(2000)
  expect(deck.getAttribute('data-kui-step')).toBe('1')
  expect(deck.querySelectorAll('[data-kui-curve-mesh]')).toHaveLength(3)
  animator.destroy()
  expect(deck.querySelectorAll('[data-kui-curve-mesh]')).toHaveLength(0)
})
