// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { build, el, scheduler, reporter, stubRect } from './support/scroll-mechanics-harness.js'
import type { Animator } from '../src/core/animator.js'
import { TEXT_PATH_PRIMITIVE } from '../src/effects/svg/text-path.js'
import { createParams } from '../src/core/js-params.js'
import { createStyleLedger } from '../src/core/owned-styles.js'
import type { PrepareContext } from '../src/core/effect-context.js'

let animator: Animator | undefined
let begin: ReturnType<typeof vi.fn>
const bbox = vi.fn(() => ({ x: -20, y: 30, width: 420, height: 90 }))
const length = vi.fn(() => 450)
const advance = vi.fn(() => 100)
const curve = "text-path curve:'M0 120 Q200 -30 400 120'"
const nativeCreate = document.createElementNS.bind(document)
function mount(effect: string): SVGTextPathElement {
  animator = build(`<svg viewBox="0 0 600 200"><path id="curve" d="M0 100 Q300 0 600 100"/><text><textPath href="#curve" startOffset="7%" data-kui="${effect}">Café along a curve</textPath></text></svg>`)
  stubRect(document.querySelector('svg')!, 0, 200)
  animator.start()
  return el() as unknown as SVGTextPathElement
}
beforeEach(() => {
  begin = vi.fn()
  bbox.mockClear()
  length.mockClear()
  advance.mockClear()
  vi.spyOn(document, 'createElementNS').mockImplementation((namespace, name) => {
    const node = nativeCreate(namespace, name)
    if (name === 'animate') Object.assign(node, { beginElementAt: begin })
    if (name === 'path') Object.assign(node, { getBBox: bbox, getTotalLength: length })
    if (name === 'text') Object.assign(node, { getComputedTextLength: advance })
    return node
  })
})
afterEach(() => {
  animator?.destroy()
  animator = undefined
  vi.restoreAllMocks()
  document.body.replaceChildren()
})

it('drives reversed scroll offsets on the native textPath and restores the author offset', () => {
  const node = mount('text-path from:100% to:0% timeline:scroll distance:800px')
  scheduler.emit(0)
  expect(node.getAttribute('startOffset')).toBe('100%')
  scheduler.emit(400)
  expect(node.getAttribute('startOffset')).toBe('50%')
  scheduler.emit(800)
  expect(node.getAttribute('startOffset')).toBe('0%')
  expect(node.querySelector('animate')).toBeNull()
  expect(reporter.messages).toEqual([])
  animator!.destroy()
  animator = undefined
  expect(node.getAttribute('startOffset')).toBe('7%')
  expect(scheduler.subscriberCount()).toBe(0)
})

it('owns a native timer with positional duration/delay/ease and a finish endpoint', () => {
  const node = mount('text-path from:0% to:100% 2s 300ms ease-in-out')
  const animation = node.querySelector('animate')!
  expect(animation.getAttribute('dur')).toBe('2000ms')
  expect(animation.getAttribute('repeatCount')).toBe('1')
  expect(animation.getAttribute('values')!.split(';')).toHaveLength(33)
  expect(begin).toHaveBeenCalledWith(.3)
  expect(scheduler.subscriberCount()).toBe(0)
  animation.dispatchEvent(new Event('endEvent'))
  expect(node.getAttribute('startOffset')).toBe('100%')
  expect(node.querySelector('animate')).toBeNull()
  expect(reporter.messages).toEqual([])
})

it('loops only when requested and removes the owned animation on teardown', () => {
  const node = mount('text-path from:0% to:100% 8s loop:true')
  expect(node.querySelector('animate')!.getAttribute('repeatCount')).toBe('indefinite')
  animator!.destroy()
  animator = undefined
  expect(node.querySelector('animate')).toBeNull()
  expect(node.getAttribute('startOffset')).toBe('7%')
  expect(reporter.messages).toEqual([])
})

it.each([false, true])('nested scopes hold shared SVG clock (initially paused: %s)', externallyPaused => {
  animator = build(`
    <button id="outer"></button><button id="inner"></button>
    <svg data-kui="pause-scope paused:true pause:#outer">
      <text><textPath id="first" data-kui="text-path loop:true">First</textPath></text>
      <g data-kui="pause-scope pause:#inner"><text>
        <textPath id="second" data-kui="text-path loop:true">Second</textPath>
      </text></g>
    </svg>
  `)
  let paused = externallyPaused
  const pauseAnimations = vi.fn(() => { paused = true })
  const unpauseAnimations = vi.fn(() => { paused = false })
  Object.assign(document.querySelector('svg')!, { pauseAnimations, unpauseAnimations, animationsPaused: () => paused })
  animator.start()
  const outer = document.querySelector<HTMLButtonElement>('#outer')!
  const inner = document.querySelector<HTMLButtonElement>('#inner')!
  const second = document.querySelector('#second')!
  const timer = second.querySelector('animate')
  expect(timer).not.toBeNull()
  expect(paused).toBe(true)
  expect(pauseAnimations).toHaveBeenCalledTimes(externallyPaused ? 0 : 1)

  inner.click()
  outer.click()
  expect(paused).toBe(true)
  expect(unpauseAnimations).not.toHaveBeenCalled()
  expect(second.querySelector('animate')).toBe(timer)
  inner.click()
  expect(paused).toBe(externallyPaused)
  expect(unpauseAnimations).toHaveBeenCalledTimes(externallyPaused ? 0 : 1)
  expect(begin).toHaveBeenCalledTimes(2)

  inner.click()
  animator.reset(second)
  expect(paused).toBe(externallyPaused)
  expect(unpauseAnimations).toHaveBeenCalledTimes(externallyPaused ? 0 : 2)
})

it('starts on a running SVG clock and follows subsequent pause-scope changes', () => {
  animator = build(`
    <button id="pause"></button>
    <svg data-kui="pause-scope pause:#pause">
      <text><textPath data-kui="text-path loop:true">Running</textPath></text>
    </svg>
  `)
  const pauseAnimations = vi.fn()
  const unpauseAnimations = vi.fn()
  Object.assign(document.querySelector('svg')!, { pauseAnimations, unpauseAnimations, animationsPaused: () => false })
  animator.start()
  const node = document.querySelector('textPath')!
  const timer = node.querySelector('animate')
  const toggle = document.querySelector<HTMLButtonElement>('#pause')!
  expect(timer).not.toBeNull()
  expect(begin).toHaveBeenCalledOnce()
  expect(pauseAnimations).not.toHaveBeenCalled()

  toggle.click()
  expect(pauseAnimations).toHaveBeenCalledOnce()
  toggle.click()
  expect(unpauseAnimations).toHaveBeenCalledOnce()
  expect(node.querySelector('animate')).toBe(timer)
  expect(begin).toHaveBeenCalledOnce()
})

it.each(['text-path from:0% to:100% timeline:scroll', 'text-path from:0% to:100% 8s loop:true'])('compiles the exact lab declaration without warnings: %s', source => {
  mount(source)
  expect(reporter.messages).toEqual([])
})

it.each(['text-path from:0% to:20px', 'text-path from:var(--start) to:100%', 'text-path from:0% to:var(--end)'])('rejects offsets that cannot interpolate: %s', effect => {
  mount(effect)
  expect(reporter.messages.join()).toContain('same unit')
})

it('reports unsupported native timers and restores after a native failure', () => {
  vi.mocked(document.createElementNS).mockImplementation(nativeCreate)
  const node = mount('text-path')
  expect(reporter.messages.join()).toContain('native SVG animation')
  expect(node.getAttribute('startOffset')).toBe('100%')
})

it('uses a raw final offset under reduced motion and restores an absent attribute', () => {
  const node = nativeCreate('http://www.w3.org/2000/svg', 'textPath')
  const ctx = { reducedMotion: true, doc: document, win: window, warn: vi.fn(), style: createStyleLedger(node) } as unknown as PrepareContext
  const instance = TEXT_PATH_PRIMITIVE.prepare!(node, createParams({ from: '0%', to: '100%' }), ctx)
  instance.activate()
  expect(node.getAttribute('startOffset')).toBe('100%')
  instance.destroy()
  expect(node.hasAttribute('startOffset')).toBe(false)
})

it('reports a wrong host without changing its content', () => {
  animator = build('<div data-kui="text-path">Keep me</div>')
  animator.start()
  expect(reporter.messages.join()).toContain('SVG textPath')
  expect(el().textContent).toBe('Keep me')
})

it.each([
  ['SVG text', `<svg><text data-kui="${curve}">Keep me</text></svg>`],
  ['nested markup', `<p data-kui="${curve}">Keep <em>me</em></p>`],
  ['blank text', `<p data-kui="${curve}">   </p>`],
])('rejects %s as a generated curve host and preserves its children', (_name, html) => {
  animator = build(html)
  const host = el()
  const original = host.innerHTML
  animator.start()
  expect(reporter.messages.join()).toContain('needs a plain HTML text leaf')
  expect(host.innerHTML).toBe(original)
  animator.reset(host)
  expect(host.innerHTML).toBe(original)
})

it('finishes zero-duration travel without adding a native animation', () => {
  const node = mount('text-path 0ms')
  expect(node.getAttribute('startOffset')).toBe('100%')
  expect(node.querySelector('animate')).toBeNull()
  expect(reporter.messages).toEqual([])
})

it('finishes a timed instance through the normal lifecycle', () => {
  const node = mount('text-path 2s')
  animator!.stateOf(node)!.instances[0]!.finish()
  expect(node.getAttribute('startOffset')).toBe('100%')
  expect(node.querySelector('animate')).toBeNull()
})

it('rolls back a native start failure before the animator reports it once', () => {
  begin.mockImplementation(() => { throw new Error('native start failed') })
  const node = mount('text-path')
  expect(node.querySelector('animate')).toBeNull()
  expect(node.getAttribute('startOffset')).toBe('7%')
  expect(reporter.messages.filter(message => message.includes('native start failed'))).toHaveLength(1)
})

it('generates independent SVG paths and exposes each label once', () => {
  animator = build(`<p data-kui="${curve}">First label</p><p data-kui="${curve}">Second label</p>`)
  animator.start()
  const ids = new Set<string>()
  for (const [index, host] of Array.from(document.querySelectorAll('p')).entries()) {
    const svg = host.querySelector('svg')!
    const path = svg.querySelector('defs > path')!
    expect(path.getAttribute('d')).toBe('M0 120 Q200 -30 400 120')
    expect(svg.querySelector('textPath')!.getAttribute('href')).toBe(`#${path.id}`)
    expect(document.getElementById(path.id)).toBe(path)
    expect(svg.getAttribute('aria-hidden')).toBe('true')
    expect(host.firstElementChild!.className).toBe('kui-sr-only')
    expect(host.firstElementChild!.textContent).toBe(['First label', 'Second label'][index])
    expect(host.childNodes).toHaveLength(2)
    ids.add(path.id)
  }
  expect(ids.size).toBe(2)
  expect(reporter.messages).toEqual([])
})

it('uses stubbed metrics to cover the curve and travel one label per loop', () => {
  animator = build(`<p data-kui="${curve} 10s loop:true">A label</p>`)
  animator.start()
  const svg = el().querySelector('svg')!
  const textPath = svg.querySelector('textPath')!
  const animation = textPath.querySelector('animate')!
  expect(svg.getAttribute('viewBox')).toBe('-20 0 420 120')
  expect(svg.getAttribute('preserveAspectRatio')).toBe('xMinYMin meet')
  expect(textPath.textContent).toBe('A label · '.repeat(6))
  expect(textPath.getAttribute('startOffset')).toBe('-100px')
  const values = animation.getAttribute('values')!.split(';')
  expect(values.at(0)).toBe('-100px')
  expect(values.at(-1)).toBe('0px')
  expect(animation.getAttribute('dur')).toBe('10000ms')
  expect(animation.getAttribute('repeatCount')).toBe('indefinite')
  expect(bbox).toHaveBeenCalledTimes(1)
  expect(length).toHaveBeenCalledTimes(1)
  expect(advance).toHaveBeenCalledTimes(1)
})

it('leaves a curved label intact when one repeat unit exceeds the text limit', () => {
  // The appended " · " makes this unit one code unit larger than the limit.
  const label = 'x'.repeat(16_382)
  animator = build(`<p data-kui="${curve}">${label}</p>`)
  const host = el()
  const original = host.firstChild
  animator.start()
  expect(host.childNodes).toHaveLength(1)
  expect(host.firstChild).toBe(original)
  expect(host.textContent).toBe(label)
  expect(bbox).not.toHaveBeenCalled()
  expect(begin).not.toHaveBeenCalled()
})

it('restores original text on reset or failed measurement', () => {
  animator = build(`<p data-kui="${curve}">Keep<!-- authored --> me</p>`)
  const host = el()
  const children = Array.from(host.childNodes)
  animator.start()
  expect(host.querySelector('svg')).not.toBeNull()
  animator.reset(host)
  children.forEach((node, index) => expect(host.childNodes[index]).toBe(node))
  length.mockReturnValueOnce(10_000_000)
  animator.process(host)
  expect(host.querySelector('svg')).toBeNull()
  expect(host.textContent).toBe('Keep me')
  children.forEach((node, index) => expect(host.childNodes[index]).toBe(node))
  expect(reporter.messages.join()).toContain('could not measure')
})

it('uses a static endpoint under reduced motion', () => {
  const host = document.body.appendChild(document.createElement('p'))
  host.textContent = 'A label'
  const ctx = { reducedMotion: true, doc: document, win: window, warn: vi.fn(), style: createStyleLedger(host) } as unknown as PrepareContext
  const instance = TEXT_PATH_PRIMITIVE.prepare!(host, createParams({ curve: 'M0 120 Q200 -30 400 120', loop: 'true' }), ctx)
  instance.activate()
  const textPath = host.querySelector('textPath')!
  expect(textPath.getAttribute('startOffset')).toBe('0px')
  expect(textPath.querySelector('animate')).toBeNull()
  expect(begin).not.toHaveBeenCalled()
  instance.destroy()
  expect(host.textContent).toBe('A label')
})
