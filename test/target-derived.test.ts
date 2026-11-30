// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { Animator } from '../src/core/animator.js'
import { ATTR } from '../src/core/attrs.js'
import type { Capabilities } from '../src/core/capabilities.js'
import { collectingReporter } from '../src/core/reporter.js'
import type { CollectingReporter } from '../src/core/reporter.js'
import { installTileStage } from '../src/effects/catalog/media-shared.js'
import { CAPS, fakeBinder } from './support/animator-harness.js'
import type { FakeBinder } from './support/animator-harness.js'
import { catalogRegistry } from './support/registry.js'

/**
 * Phase 2a (derived install) — `src/core/derived/install.ts`, exercised through a real `Animator`.
 *
 * Deliberately stub-agnostic per the plan: no grouped-keys assertions (3a/3b's `cascade:`/`spread:`/
 * `order:` grouping still has an inert `group-gate.ts`), no multi-group union assertions (2b's
 * `compileUnion` is real, but a union needs a match claimed by two groups of one host, which is an
 * integration-level scenario left to the reconcile pass), and no `data-kui-unmatched` attribute
 * assertions (5b's `markUnmatched` is real and wired, but the exact attribute contract is reconcile's
 * to pin down against 9b's suspect-selector list too). What's tested here is what 2a alone owns:
 * derived hosts install and carry their own state; document order; the D-D collision rule with its
 * aggregated warning; the "nothing claimable" failure path; and a clean release.
 */

let reporter: CollectingReporter
let binder: FakeBinder

function build(html: string, capabilities: Partial<Capabilities> = {}) {
  document.body.innerHTML = html
  reporter = collectingReporter()
  binder = fakeBinder()
  const animator = new Animator({
    root: document.body,
    registry: catalogRegistry(),
    capabilities: { ...CAPS, ...capabilities },
    reporter,
    binder,
  })
  animator.start()
  return animator
}

function el(selector = '[data-kui]'): HTMLElement {
  return document.body.querySelector(selector) as HTMLElement
}

function all(selector: string): HTMLElement[] {
  return [...document.body.querySelectorAll(selector)] as HTMLElement[]
}

beforeEach(() => {
  document.body.innerHTML = ''
})

describe('split:tiles — derived targets', () => {
  const photo = '<img src="photo.jpg" alt="A dancer" data-kui="tween 1400ms scale:0.5 split:tiles cols:8 rows:5 cascade:120ms order:center on:enter">'
  const grid = { hoists: { cols: '2' }, rows: '1' }

  it('does not mount tiles without a parent or a document view', () => {
    const reporter = collectingReporter()
    const detached = document.createElement('img')
    const inert = document.implementation.createHTMLDocument()
    const attached = inert.body.appendChild(inert.createElement('img'))
    expect(installTileStage(detached, grid, reporter)).toBeUndefined()
    expect(installTileStage(attached, grid, reporter)).toBeUndefined()
    expect(detached.nextSibling).toBeNull()
    expect(inert.body.childNodes).toHaveLength(1)
  })

  it('uses viewport rects across offset parents and paints the selected image source', () => {
    const image = document.body.appendChild(document.createElement('img'))
    image.style.background = 'red'
    image.src = 'fallback.jpg'
    Object.defineProperties(image, {
      complete: { value: false },
      offsetParent: { value: document.body },
      offsetWidth: { value: 240 },
      offsetHeight: { value: 100 },
      currentSrc: { value: 'https://example.test/selected.jpg' },
    })
    const stage = installTileStage(image, grid, collectingReporter())!
    const overlay = image.nextElementSibling as HTMLElement
    image.getBoundingClientRect = () => new DOMRect(40, 30, 240, 100)
    overlay.getBoundingClientRect = () => new DOMRect(10, 5, 0, 0)
    try {
      const ready = vi.fn()
      stage.onReady!(ready)
      image.dispatchEvent(new Event('load'))
      expect(overlay.style).toMatchObject({ left: '30px', top: '25px', width: '240px', height: '100px' })
      expect(window.getComputedStyle(overlay).backgroundColor).toBe(window.getComputedStyle(image).backgroundColor)
      expect(ready).toHaveBeenCalledOnce()
      const paint = overlay.firstElementChild!.firstElementChild as HTMLElement
      expect(paint.style.backgroundImage).toContain('selected.jpg')
      expect(paint.style.backgroundPosition).toBe('50% 50%')
    } finally {
      stage.restore!()
    }
  })

  it('waits for a usable URL and delivers cells to a late ready subscriber', () => {
    const image = document.body.appendChild(document.createElement('img'))
    Object.defineProperty(image, 'complete', { value: false })
    const stage = installTileStage(image, grid, collectingReporter())!
    const overlay = image.nextElementSibling as HTMLElement
    try {
      image.dispatchEvent(new Event('load'))
      expect(overlay.style.visibility).toBe('hidden')
      expect(image.style.opacity).toBe('')

      image.src = 'ready.jpg'
      image.dispatchEvent(new Event('load'))
      const ready = vi.fn()
      stage.onReady!(ready)
      expect(overlay.style.visibility).toBe('visible')
      expect(ready).toHaveBeenCalledOnce()
      expect(ready.mock.calls[0]![0]).toHaveLength(2)
      expect(ready.mock.calls[0]![0][0]).toBe(overlay.firstElementChild)
      expect(ready.mock.calls[0]![0][1]).toBe(overlay.lastElementChild)
    } finally {
      stage.restore!()
    }
  })

  it.each(['image', 'pair'])('ignores loads after the %s moves away from its mounted location', (moved) => {
    const image = document.body.appendChild(document.createElement('img'))
    image.src = 'photo.jpg'
    Object.defineProperty(image, 'complete', { value: false })
    const stage = installTileStage(image, grid, collectingReporter())!
    const overlay = image.nextElementSibling as HTMLElement
    const ready = vi.fn()
    stage.onReady!(ready)
    const elsewhere = document.createDocumentFragment()
    elsewhere.append(image)
    if (moved === 'pair') elsewhere.append(overlay)
    try {
      image.dispatchEvent(new Event('load'))
      expect(ready).not.toHaveBeenCalled()
      expect(image.style.opacity).toBe('')
      expect(overlay.style.visibility).toBe('hidden')
    } finally {
      stage.restore!()
    }
  })

  it('installs 40 cached tile targets synchronously and binds once on the original image', () => {
    const complete = vi.spyOn(HTMLImageElement.prototype, 'complete', 'get').mockReturnValue(true)
    const width = vi.spyOn(HTMLImageElement.prototype, 'naturalWidth', 'get').mockReturnValue(800)
    const animator = build(photo)
    try {
      const image = el('img')
      const overlay = image.nextElementSibling as HTMLElement
      const cells = animator.derivedOf(image)
      expect(overlay.getAttribute('aria-hidden')).toBe('true')
      expect(overlay.style.pointerEvents).toBe('none')
      expect(image.getAttribute('alt')).toBe('A dancer')
      expect(image.hasAttribute('aria-hidden')).toBe(false)
      expect(cells).toHaveLength(40)
      expect(cells.every((cell, i) => cell === overlay.children[i])).toBe(true)
      expect(binder.bindings).toHaveLength(1)
      expect(binder.bindings[0]!.el).toBe(image)
      expect(binder.bindings[0]!.activation).toBe('enter')
    } finally {
      animator.destroy()
      complete.mockRestore()
      width.mockRestore()
    }
  })

  it('uses the same eight columns for placement and center ranks', () => {
    const animator = build(photo)
    try {
      const image = el('img')
      const overlay = image.nextElementSibling as HTMLElement
      image.dispatchEvent(new Event('load'))
      const cells = animator.derivedOf(image) as HTMLElement[]
      expect(overlay.style.gridTemplateColumns).toBe('repeat(8, minmax(0, 1fr))')
      expect(overlay.style.gridTemplateRows).toBe('repeat(5, minmax(0, 1fr))')
      expect((cells[7]!.firstElementChild as HTMLElement).style).toMatchObject({ left: '-700%', top: '0%' })
      expect((cells[8]!.firstElementChild as HTMLElement).style).toMatchObject({ left: '0%', top: '-100%' })
      expect(cells[19]!.style.getPropertyValue('--kui-i')).toBe('0.5')
      expect(cells[20]!.style.getPropertyValue('--kui-i')).toBe('0.5')
      expect(Number(cells[0]!.style.getPropertyValue('--kui-i'))).toBeCloseTo(Math.hypot(3.5, 2))
      expect(overlay.style.getPropertyValue('--kui-stagger')).toBe('120ms')
    } finally {
      animator.destroy()
    }
  })

  it('preserves cover and object position across box changes', () => {
    const animator = build(photo.replace('<img ', '<img style="object-fit:cover;object-position:25% 75%;border-radius:22px;background-color:black" '))
    try {
      const image = el('img')
      const overlay = image.nextElementSibling as HTMLElement
      const paint = overlay.firstElementChild!.firstElementChild as HTMLElement
      let width = 800
      let height = 500
      Object.defineProperties(image, {
        offsetWidth: { get: () => width }, offsetHeight: { get: () => height },
        offsetLeft: { value: 12 }, offsetTop: { value: 20 },
      })
      Object.defineProperties(overlay, {
        offsetLeft: { get: () => parseFloat(overlay.style.left) },
        offsetTop: { get: () => parseFloat(overlay.style.top) },
      })
      image.dispatchEvent(new Event('load'))
      expect(overlay.style).toMatchObject({ width: '800px', height: '500px', left: '12px', top: '20px', borderRadius: '22px', backgroundColor: 'rgb(0, 0, 0)' })
      expect(paint.style).toMatchObject({ backgroundSize: 'cover', backgroundPosition: '25% 75%', width: '800%', height: '500%' })
      width = 480
      height = 300
      window.dispatchEvent(new Event('resize'))
      expect(overlay.style).toMatchObject({ width: '480px', height: '300px', left: '12px', top: '20px' })
      expect(paint.style).toMatchObject({ backgroundSize: 'cover', backgroundPosition: '25% 75%' })
    } finally {
      animator.destroy()
    }
  })

  it('recenters tile paints when the authored object position is removed', () => {
    const image = document.body.appendChild(document.createElement('img'))
    image.style.objectPosition = '25% 75%'
    image.style.background = 'red'
    const stage = installTileStage(image, grid, collectingReporter())!
    const overlay = image.nextElementSibling as HTMLElement
    const paints = [...overlay.querySelectorAll<HTMLElement>(':scope > div > div')]
    const positions = () => paints.map(paint => paint.style.backgroundPosition)
    try {
      expect(positions()).toEqual(['25% 75%', '25% 75%'])
      image.style.removeProperty('object-position')
      image.style.removeProperty('background')
      image.style.backgroundColor = 'blue'
      // jsdom retains the var() in the longhand and cannot serialize the shorthand.
      image.style.backgroundImage = 'var(--tile-backdrop, none)'
      window.dispatchEvent(new Event('resize'))
      expect(positions()).toEqual(['50% 50%', '50% 50%'])
      expect(overlay.style.backgroundColor).toBe(window.getComputedStyle(image).backgroundColor)
    } finally {
      stage.restore!()
    }
  })

  it('crops tiles by default and stretches them only with fit:stretch', () => {
    const animator = build(photo + photo.replace('<img ', '<img style="object-fit:cover" ').replace('split:tiles', 'split:tiles fit:stretch'))
    try {
      const paints = all(`[${ATTR.part}="split"] > :first-child > div`)
      expect(paints.map((paint) => paint.style.backgroundSize)).toEqual(['cover', '100% 100%'])
      expect(reporter.messages).toEqual([])
    } finally {
      animator.destroy()
    }
  })

  it('keeps the source visible until load and on error', () => {
    const animator = build(photo)
    try {
      const image = el('img')
      const overlay = image.nextElementSibling as HTMLElement
      expect(image.style.opacity).toBe('')
      expect(overlay.style.visibility).toBe('hidden')
      image.dispatchEvent(new Event('error'))
      expect(image.style.opacity).toBe('')
      expect(overlay.style.visibility).toBe('hidden')
      binder.fire(image)
      expect(binder.bindings).toHaveLength(0)
      expect(animator.derivedOf(image)).toHaveLength(0)
      image.dispatchEvent(new Event('load'))
      expect(image.style.opacity).toBe('0')
      expect(overlay.style.visibility).toBe('visible')
      const cells = animator.derivedOf(image)
      expect(cells).toHaveLength(40)
      expect(binder.bindings).toHaveLength(1)
      binder.fire(image)
      expect(animator.stateOf(cells[0]!)?.status).toBe('running')
      image.dispatchEvent(new Event('error'))
      expect(image.style.opacity).toBe('')
      expect(overlay.style.visibility).toBe('hidden')
      image.setAttribute('src', 'other.jpg')
      image.dispatchEvent(new Event('load'))
      expect(animator.derivedOf(image)[0]).toBe(cells[0])
      expect(binder.bindings).toHaveLength(1)
      expect((cells[0]!.firstElementChild as HTMLElement).style.backgroundImage).toContain('other.jpg')
    } finally {
      animator.destroy()
    }
  })

  it('skips non-images and invalid or oversize grids', () => {
    const invalid = ['cols:8', 'rows:5', 'cols:auto rows:5', 'cols:0 rows:5', 'cols:8 rows:-5', 'cols:8 rows:1.5', 'cols:17 rows:16']
    const animator = build('<div data-kui="tween scale:0.5 split:tiles cols:8 rows:5"></div>' +
      invalid.map((dims) => `<img data-kui="tween scale:0.5 split:tiles ${dims}">`).join(''))
    try {
      expect(all(`[${ATTR.part}="split"]`)).toHaveLength(0)
      expect(all('[data-kui]').every((host) => animator.derivedOf(host).length === 0)).toBe(true)
      expect(reporter.messages.filter((message) => message.includes('requires an <img> host'))).toHaveLength(1)
      expect(reporter.messages.filter((message) => message.includes('at most 256 tiles'))).toHaveLength(invalid.length)
    } finally {
      animator.destroy()
    }
  })

  it('reset restores the same image and removes the overlay and listeners', () => {
    const animator = build(photo.replace('<img ', '<img style="opacity:0.8" '))
    const image = el('img')
    const overlay = image.nextElementSibling as HTMLElement
    const removeImageListener = vi.spyOn(image, 'removeEventListener')
    const removeWindowListener = vi.spyOn(window, 'removeEventListener')
    try {
      image.dispatchEvent(new Event('load'))
      expect(image.style.opacity).toBe('0')
      animator.reset(image)
      expect(el('img')).toBe(image)
      expect(image.style.opacity).toBe('0.8')
      expect(overlay.isConnected).toBe(false)
      expect(removeImageListener).toHaveBeenCalledWith('load', expect.any(Function))
      expect(removeImageListener).toHaveBeenCalledWith('error', expect.any(Function))
      expect(removeWindowListener).toHaveBeenCalledWith('resize', expect.any(Function))
      expect(binder.unbound).toBe(1)
      image.dispatchEvent(new Event('load'))
      expect(image.style.opacity).toBe('0.8')
    } finally {
      removeImageListener.mockRestore()
      removeWindowListener.mockRestore()
      animator.destroy()
    }
  })

  it.each(['reset', 'recompile', 'removal'])('does not install pending tiles after %s', (change) => {
    const animator = build(photo)
    const image = el('img')
    try {
      if (change === 'reset') animator.reset(image)
      if (change === 'removal') image.remove()
      if (change === 'recompile') {
        image.setAttribute(ATTR.source, 'blur-in on:load')
        animator.process(image)
      }
      image.dispatchEvent(new Event('load'))
      expect(animator.derivedOf(image)).toHaveLength(0)
      expect(binder.bindings).toHaveLength(0)
    } finally {
      animator.destroy()
    }
  })
})

describe('installWithTargets — derived hosts', () => {
  it('installs every match as its own derived host, ready, in document order', () => {
    build('<div data-kui="fade-up target:li"><ul><li>a</li><li>b</li><li>c</li></ul></div>')
    const items = all('li')
    expect(items.map((li) => li.getAttribute(ATTR.state))).toEqual(['ready', 'ready', 'ready'])
    expect(items.map((li) => li.getAttribute(ATTR.normalized))).toEqual(['fade-up', 'fade-up', 'fade-up'])
  })

  it('stamps the host ready as a zero-instance aggregate when it has no own group', () => {
    build('<div data-kui="fade-up target:li"><ul><li>a</li></ul></div>')
    const host = el()
    expect(host.getAttribute(ATTR.state)).toBe('ready')
    expect(host.hasAttribute(ATTR.normalized)).toBe(false)
    expect(host.style.getPropertyValue('animation-name')).toBe('')
  })

  it('installs the host group alongside its derived matches when it has its own segment', () => {
    build('<div data-kui="blur-in, fade-up target:h2"><h2>Title</h2></div>')
    expect(el().getAttribute(ATTR.normalized)).toBe('blur-in')
    expect(el().getAttribute(ATTR.state)).toBe('ready')
    expect(el('h2').getAttribute(ATTR.normalized)).toBe('fade-up')
  })
})

describe('claimMatches — collision rules (D-D)', () => {
  it('never claims the host itself', () => {
    build('<div id="wrap" data-kui="fade-up target:#wrap scope:page"></div>')
    expect(el().getAttribute(ATTR.state)).toBe('failed')
    expect(reporter.messages.join()).toContain('is the target: host itself')
  })

  it('never claims an element that already carries its own data-kui', () => {
    build(
      '<div data-kui="fade-up target:.item"><p class="item" data-kui="blur-in">a</p><p class="item">b</p></div>',
    )
    const authored = el('p[data-kui]')
    const plain = el('p:not([data-kui])')
    expect(authored.getAttribute(ATTR.normalized)).toBe('blur-in')
    expect(plain.getAttribute(ATTR.normalized)).toBe('fade-up')
    expect(reporter.messages.join()).toContain('already carries its own data-kui')
  })

  it('lets the first host win when two hosts target the same element, with one aggregated warning', () => {
    document.body.innerHTML =
      '<div id="first" data-kui="fade-up target:.shared scope:page"></div>' +
      '<div id="second" data-kui="blur-in target:.shared scope:page"></div>' +
      '<p class="shared">a</p><p class="shared">b</p>'
    reporter = collectingReporter()
    binder = fakeBinder()
    const animator = new Animator({
      root: document.body,
      registry: catalogRegistry(),
      capabilities: CAPS,
      reporter,
      binder,
    })
    animator.start()
    const shared = all('.shared')
    expect(shared.every((match) => match.getAttribute(ATTR.normalized) === 'fade-up')).toBe(true)
    const claimedWarnings = reporter.messages.filter((message) =>
      message.includes('already claimed by another target: host'),
    )
    // One aggregated warning naming a count of 2, not one warning per rejected match.
    expect(claimedWarnings).toHaveLength(1)
    expect(claimedWarnings[0]).toContain('2 matches')
  })
})

describe('installWithTargets — the failure path', () => {
  it('marks the host failed when it has no own group and nothing is claimable', () => {
    build('<div data-kui="fade-up target:.nope"></div>')
    expect(el().getAttribute(ATTR.state)).toBe('failed')
  })

  it('keeps the host running off its own group even when every target: group is unclaimable', () => {
    build('<div data-kui="blur-in, fade-up target:.nope"></div>')
    expect(el().getAttribute(ATTR.state)).toBe('ready')
    expect(el().getAttribute(ATTR.normalized)).toBe('blur-in')
  })
})

describe('release — derived hosts', () => {
  it('restores host and every match to authored markup on reset', () => {
    const html = '<div data-kui="fade-up target:li"><ul><li>a</li><li>b</li></ul></div>'
    document.body.innerHTML = html
    reporter = collectingReporter()
    binder = fakeBinder()
    const animator = new Animator({
      root: document.body,
      registry: catalogRegistry(),
      capabilities: CAPS,
      reporter,
      binder,
    })
    animator.start()
    animator.reset(el())
    expect(document.body.querySelector('ul')!.outerHTML).toBe('<ul><li>a</li><li>b</li></ul>')
    expect(el().hasAttribute(ATTR.state)).toBe(false)
  })
})
