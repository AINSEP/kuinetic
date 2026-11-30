// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createStyleLedger } from '../src/core/owned-styles.js'
import { readEffectParams } from '../src/core/js-params.js'
import type { PrepareContext } from '../src/core/effect-context.js'
import type { EffectInstance } from '../src/core/types.js'
import {
  CAROUSEL_PRESETS,
  SPATIAL_RING_PRIMITIVE,
  degreesOf,
  faceAt,
  normaliseDegrees,
  snapPosition,
} from '../src/effects/carousel/index.js'
import { catalogRegistry } from './support/registry.js'

/**
 * The spatial carousel: geometry, published tokens, and teardown.
 *
 * Split from the pointer half (`carousel-3d-drag.test.ts`) on size rather than on topic — together
 * they are past the 400-line cap `eslint.config.js` enforces — and the seam is the one that costs
 * least: nothing here dispatches a pointer event, and nothing there reads a token.
 *
 * These call `prepare` directly rather than driving a real `Animator`, because every question below
 * is about what the primitive publishes onto its own elements, and the animator adds a parse, a
 * compile and a gate between the attribute and that answer without changing it. The registry
 * assertions further down use the shared read-only `catalogRegistry()` — the carousel is part of the
 * default catalog, so registering it onto a second registry here would throw `already registered`
 * rather than isolate anything.
 */

function fakeCtx(el: Element, warn: (message: string) => void = () => {}): PrepareContext {
  return {
    win: window,
    doc: window.document,
    reducedMotion: false,
    warn,
    style: createStyleLedger(el),
  } as unknown as PrepareContext
}

/**
 * Prepare a ring over `html` and activate it.
 *
 * `prepare` is deferred (`deferPrepare`), so nothing runs until `activate()` — which is the whole
 * point of the wrapper and is easy to forget in a test, where the symptom is an element with no
 * tokens on it and no error to explain why.
 */
function mount(
  html: string,
  params: Record<string, string> = {},
  warn: (message: string) => void = () => {},
): { host: HTMLElement; instance: EffectInstance } {
  document.body.innerHTML = html
  const host = document.body.firstElementChild as HTMLElement
  const instance = SPATIAL_RING_PRIMITIVE.prepare!(
    host,
    readEffectParams(params, SPATIAL_RING_PRIMITIVE.parameters, warn),
    fakeCtx(host, warn),
  )
  instance.activate()
  return { host, instance }
}

const DECK = `
  <div>
    <div class="slide">one</div>
    <div class="slide">two</div>
    <div class="slide">three</div>
    <div class="slide">four</div>
  </div>
`

afterEach(() => {
  document.body.innerHTML = ''
})

/**
 * The ring maths, asserted without a DOM.
 *
 * Every one of these decides where a card is drawn, and all three are cheap to get subtly wrong in
 * a way that only shows up at one position on one ring size — which is precisely the class of bug a
 * browser check finds late and a pure test finds immediately.
 */
describe('ring geometry', () => {
  it('brings an angle onto the half-turn either side of the camera', () => {
    expect(normaliseDegrees(0)).toBe(0)
    expect(normaliseDegrees(190)).toBe(-170)
    expect(normaliseDegrees(-190)).toBe(170)
    // The case the whole function exists for: 350 degrees round is ten degrees short, not 350 away.
    expect(normaliseDegrees(350)).toBe(-10)
    expect(normaliseDegrees(720)).toBe(0)
  })

  it('calls a slot turned a quarter turn or more away from the camera a back face', () => {
    expect(faceAt(0)).toBe('front')
    expect(faceAt(-45)).toBe('front')
    expect(faceAt(89.9)).toBe('front')
    expect(faceAt(90)).toBe('back')
    expect(faceAt(180)).toBe('back')
    // Through the wrap: a card at 350 degrees is ten degrees from front, not behind the ring.
    expect(faceAt(350)).toBe('front')
  })

  it('splits a continuous position into a wrapped step and a remainder inside half a place', () => {
    expect(snapPosition(0, 4)).toEqual({ step: 0, drift: 0 })
    expect(snapPosition(2.2, 4)).toEqual({ step: 2, drift: expect.closeTo(0.2, 10) })
    // Past the half-way point the *step* moves, so the remainder stays small and the ring never has
    // to travel back across every card to wrap.
    expect(snapPosition(2.7, 4).step).toBe(3)
    expect(Math.abs(snapPosition(2.7, 4).drift)).toBeLessThanOrEqual(0.5)
    // Wrapped in both directions: a ring has no ends.
    expect(snapPosition(4, 4).step).toBe(0)
    expect(snapPosition(-1, 4).step).toBe(3)
    // A count of zero is a deck with nothing in it, not a division by zero.
    expect(snapPosition(3, 0)).toEqual({ step: 0, drift: 0 })
  })

  it('converts every angle unit params.ts accepts into degrees', () => {
    expect(degreesOf('18deg', 0)).toBe(18)
    expect(degreesOf('-18', 0)).toBe(-18)
    expect(degreesOf('0.05turn', 0)).toBeCloseTo(18, 10)
    expect(degreesOf('1rad', 0)).toBeCloseTo(57.2957795, 5)
    expect(degreesOf('100grad', 0)).toBeCloseTo(90, 10)
    // Behind `params.ts`, so an unfamiliar spelling means a fallback rather than a throw during
    // `prepare` — a ring on the default arc beats no ring at all.
    expect(degreesOf('sideways', 360)).toBe(360)
  })
})

describe('registration and parameters', () => {
  const registry = catalogRegistry()

  it.each(CAROUSEL_PRESETS.map((preset) => preset.name))('%s resolves to the ring primitive', (name) => {
    const resolved = registry.resolve(name)
    expect(resolved?.primitive.id).toBe('spatial-ring')
  })

  it('declares every reaching name as requiring its own subtree', () => {
    // Every rule in `carousel.css` past the host rule selects the slots, so a `target:` that
    // relocated `data-kui-fx` onto one of them would leave those selectors hunting for
    // grandchildren nobody authored. `css-requires-own-subtree.test.ts` re-derives this from the
    // stylesheet; asserting it here too keeps the fact next to the presets that carry it.
    expect(CAROUSEL_PRESETS.filter((preset) => preset.requiresOwnSubtree !== true)).toEqual([])
  })

  it('takes a real CSS angle for tilt, in any unit, and refuses a scalar', () => {
    const warn = vi.fn()
    const read = (tilt: string): string =>
      readEffectParams({ tilt }, SPATIAL_RING_PRIMITIVE.parameters, warn).text('tilt')
    expect(read('18deg')).toBe('18deg')
    expect(read('0.05turn')).toBe('0.05turn')
    // `params.ts` normalises the bare and `d`-suffixed spellings onto `deg` rather than rejecting
    // them, which is what keeps `tilt:18` from being a silent no-op.
    expect(read('18')).toBe('18deg')
    // The rejected case is the one this parameter exists to rule out: a normalised -1..1 scalar is
    // not an angle, and accepting it would have meant a hidden maximum nobody could see.
    expect(read('0.375%')).toBe('0deg')
    expect(warn).toHaveBeenCalled()
  })

  it('closes the facing word list', () => {
    const warn = vi.fn()
    const read = (facing: string): string =>
      readEffectParams({ facing }, SPATIAL_RING_PRIMITIVE.parameters, warn).text('facing')
    expect(read('camera')).toBe('camera')
    expect(read('radial')).toBe('radial')
    expect(read('billboard')).toBe('radial')
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('radial'))
  })

  it('leaves radius unset by default, so the stylesheet derives one', () => {
    // An empty default is how "the author said nothing" is told from "the author said 320px":
    // `readParams` fills every declared default in unconditionally, so any non-empty default would
    // be indistinguishable from an authored value and the derived-radius branch unreachable.
    expect(SPATIAL_RING_PRIMITIVE.parameters.radius?.default).toBe('')
  })

  it('shortens rather than disables under reduced motion', () => {
    /*
     * The difference is the whole widget, and it is the same note `step-progress` carries. Under
     * `disable` the animator never activates the instance, so the deferred setup never runs: no
     * index is published, no slot is marked, and the arrows do nothing. A visitor who asked for
     * less motion would get a dead deck rather than a calm one.
     */
    expect(SPATIAL_RING_PRIMITIVE.reducedMotion).toBe('shorten')
  })

  it('installs at load rather than on entering the viewport', () => {
    // A carousel that only wires its arrows once scrolled into view is broken, not lazy.
    expect(SPATIAL_RING_PRIMITIVE.defaultActivation).toBe('load')
  })
})

describe('published tokens', () => {
  it('publishes the live place as both an integer and a real number', () => {
    const { host, instance } = mount(DECK, { target: '.slide' })
    expect(host.getAttribute('data-kui-step')).toBe('0')
    expect(host.style.getPropertyValue('--kui-step')).toBe('0')
    expect(host.style.getPropertyValue('--kui-step-position')).toBe('0.0000')
    instance.destroy()
  })

  it('never writes --kui-progress, which means something else entirely', () => {
    /*
     * The regression this test exists for. `--kui-progress` is a 0-1 scroll fraction
     * (`effects/scroll-mechanics/primitives.ts`) that `core/declarations.ts`'s `pinnedDelays` reads
     * as the seek position of every pinned animation on the element:
     *
     *   animation-delay: calc(<delay> - var(--kui-progress, 0) * (<head>))
     *
     * Custom properties inherit, so a ring publishing a place index into that name would hand every
     * scrubbed descendant a delay several heads long and pin it past its own end — and a carousel
     * inside a pinned scroll section is the ordinary case, not a corner.
     */
    const { host, instance } = mount(DECK, { target: '.slide' })
    expect(host.style.getPropertyValue('--kui-progress')).toBe('')
    instance.destroy()
  })

  it('publishes the ring size beside each slot own place', () => {
    const { host, instance } = mount(DECK, { target: '.slide' })
    const slots = [...host.querySelectorAll<HTMLElement>('.slide')]
    // An offset is a place; a place needs a spacing; the spacing is `arc / count`. Publishing one
    // without the other leaves the stylesheet unable to turn a place into a position at all.
    expect(slots.map((slot) => slot.style.getPropertyValue('--kui-item-count'))).toEqual([
      '4',
      '4',
      '4',
      '4',
    ])
    expect(slots.map((slot) => slot.getAttribute('data-kui-step-offset'))).toEqual([
      '0',
      '1',
      '2',
      '-1',
    ])
    instance.destroy()
  })

  it('marks which slots have their face turned away from the camera', () => {
    const { host, instance } = mount(DECK, { target: '.slide' })
    // Four slots over a full ring is 90 degrees apart, and the two at +/- a quarter turn are
    // edge-on: `faceAt` calls those back, so only the live one and its opposite are left, and the
    // opposite is a half turn away.
    expect([...host.querySelectorAll('.slide')].map((slot) => slot.getAttribute('data-kui-ring-face')))
      .toEqual(['front', 'back', 'back', 'back'])
    instance.destroy()
  })

  it('back-facing ring cards are not focusable', () => {
    const { host, instance } = mount(
      `<div>
         <div class="slide" tabindex="0"><button>one</button></div>
         <div class="slide" tabindex="0"><a href="#two">two</a></div>
         <div class="slide" tabindex="0"><input aria-label="three"></div>
       </div>`,
      { target: '.slide' },
    )
    const slots = [...host.querySelectorAll('.slide')]
    // jsdom does not implement inert focus suppression; assert the native subtree boundary.
    expect(slots.map((slot) => slot.hasAttribute('inert'))).toEqual([false, true, true])
    expect(slots[1]!.querySelector('a')!.closest('[inert]')).toBe(slots[1])

    host.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))
    expect(slots.map((slot) => slot.getAttribute('data-kui-ring-face')))
      .toEqual(['back', 'front', 'back'])
    expect(slots.map((slot) => slot.hasAttribute('inert'))).toEqual([true, false, true])
    expect(slots[1]!.querySelector('a')!.closest('[inert]')).toBeNull()

    instance.destroy()
    for (const slot of slots) {
      expect(slot.hasAttribute('inert')).toBe(false)
      expect(slot.getAttribute('tabindex')).toBe('0')
    }
  })

  it("an author's inert on a slot survives the slot turning front", () => {
    const { host, instance } = mount(
      `<div>
         <div class="slide">one</div>
         <div class="slide" inert>two</div>
         <div class="slide">three</div>
       </div>`,
      { target: '.slide' },
    )
    const slot = host.querySelectorAll('.slide')[1]!
    expect(slot.getAttribute('data-kui-ring-face')).toBe('back')
    expect(slot.hasAttribute('inert')).toBe(true)

    host.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))
    expect(slot.getAttribute('data-kui-ring-face')).toBe('front')
    expect(slot.hasAttribute('inert')).toBe(true)

    instance.destroy()
    expect(slot.hasAttribute('inert')).toBe(true)
  })

  it('publishes facing as an attribute, because CSS cannot select on a custom property value', () => {
    const { host, instance } = mount(DECK, { target: '.slide', facing: 'camera' })
    expect(host.getAttribute('data-kui-ring-facing')).toBe('camera')
    instance.destroy()
  })

  it('measures a card only while the radius is derived', () => {
    const derived = mount(DECK, { target: '.slide' })
    // jsdom reports every `offsetWidth` as 0, so the property is legitimately absent here — what is
    // being asserted is the branch, not the number: an authored radius must not force a layout read
    // for a value nothing will consume.
    derived.instance.destroy()

    const { host, instance } = mount(DECK, { target: '.slide', radius: '320px' })
    expect(host.style.getPropertyValue('--kui-item-width')).toBe('')
    instance.destroy()
  })
})

describe('teardown', () => {
  it('gives every element back exactly what it had', () => {
    const { host, instance } = mount(DECK, { target: '.slide', facing: 'camera' })
    instance.destroy()

    expect(host.getAttribute('data-kui-step')).toBeNull()
    expect(host.getAttribute('data-kui-ring-facing')).toBeNull()
    expect(host.style.getPropertyValue('--kui-step-position')).toBe('')
    for (const slot of host.querySelectorAll('.slide')) {
      expect(slot.getAttribute('data-kui-ring-face')).toBeNull()
      expect(slot.getAttribute('data-kui-step-offset')).toBeNull()
      expect((slot as HTMLElement).style.getPropertyValue('--kui-item-count')).toBe('')
    }
  })

  it('restores an author attribute rather than removing it', () => {
    // The ledger discipline `core/owned-styles.ts` exists for: a `data-kui-step` the page set
    // itself must come back, not vanish, because this library was never its owner.
    document.body.innerHTML = `<div data-kui-step="9"><div class="slide">one</div></div>`
    const host = document.body.firstElementChild as HTMLElement
    const instance = SPATIAL_RING_PRIMITIVE.prepare!(
      host,
      readEffectParams({ target: '.slide' }, SPATIAL_RING_PRIMITIVE.parameters, () => {}),
      fakeCtx(host),
    )
    instance.activate()
    expect(host.getAttribute('data-kui-step')).toBe('0')
    instance.destroy()
    expect(host.getAttribute('data-kui-step')).toBe('9')
  })
})

describe('fixed screen-ring copies', () => {
  it('jumps to the nearest repeated position from a generated dot', () => {
    const { host, instance } = mount('<div><img><img><img></div>', {
      plane: 'screen', copies: '2', controls: 'auto',
    })
    try {
      const controls = host.nextElementSibling!
      controls.querySelector<HTMLButtonElement>('[data-kui-part="prev"]')!.click()
      expect(host.getAttribute('data-kui-step')).toBe('5')
      const dots = [...controls.querySelectorAll<HTMLButtonElement>('[data-kui-part="dot"]')]
      dots[1]!.click()
      expect(host.getAttribute('data-kui-step')).toBe('4')
      expect(dots[1]!.getAttribute('aria-current')).toBe('true')
    } finally {
      instance.destroy()
    }
  })

  it('records originals and not generated copies when switching from a repeated ring', () => {
    const { host, instance } = mount('<div data-kui="carousel-3d"><img src="a.jpg"><img src="b.jpg"></div>', {
      plane: 'screen', copies: '2',
    })
    const originals = [...host.querySelectorAll('img:not([data-kui-ring-copy])')]
    const copies = [...host.querySelectorAll('img[data-kui-ring-copy]')]
    Object.defineProperty(host, 'animate', { value: vi.fn() })
    const styles = vi.spyOn(window, 'getComputedStyle')
    try {
      host.setAttribute('data-kui', 'carousel-stack')
      instance.destroy()
      expect(copies).toHaveLength(2)
      for (const node of originals) expect(styles).toHaveBeenCalledWith(node)
      for (const node of copies) {
        expect(styles).not.toHaveBeenCalledWith(node)
        expect(node.isConnected).toBe(false)
      }
    } finally {
      styles.mockRestore()
    }
  })

  it('does not create copies or controls for an empty screen-plane ring', () => {
    const { host, instance } = mount('<div></div>', { plane: 'screen', copies: '2', controls: 'thumbs' })
    try {
      expect(host.children).toHaveLength(0)
      expect(host.style.getPropertyValue('--kui-item-count')).toBe('1')
      expect(host.nextElementSibling).toBeNull()
    } finally {
      instance.destroy()
    }
  })

  it('places 21 originals and 21 inert copies in the same order', () => {
    const sources = Array.from({ length: 21 }, (_, i) => `/scene-${i}.jpg`)
    const images0 = sources.map(src => `<img src="${src}" alt="Scene">`).join('')
    const { host, instance } = mount(`<div>${images0}</div>`, {
      plane: 'screen', copies: '2', target: 'img', controls: 'dots',
    })
    const images = [...host.querySelectorAll('img')]
    expect(images.map(image => image.getAttribute('src'))).toEqual([...sources, ...sources])
    expect(host.style.getPropertyValue('--kui-item-count')).toBe('42')
    expect(host.querySelectorAll('img[data-kui-step-offset]')).toHaveLength(42)
    expect(host.nextElementSibling!.querySelectorAll('[data-kui-part="dot"]')).toHaveLength(21)
    for (const copy of images.slice(21)) {
      expect(copy.hasAttribute('inert')).toBe(true)
      expect(copy.inert).toBe(true)
      expect(copy.alt).toBe('')
      expect(copy.getAttribute('aria-hidden')).toBe('true')
    }
    instance.destroy()
  })

  it('does not duplicate IDs or effects and removes copies on teardown', () => {
    const { host, instance } = mount('<div><img id="original" class="art" src="/art.jpg" width="150" style="object-fit:cover" data-kui="fade-in"></div>', {
      plane: 'screen', copies: '2',
    })
    const original = host.firstElementChild
    const copy = host.querySelector<HTMLImageElement>('[data-kui-ring-copy]')!
    expect(copy.className).toBe('art')
    expect(copy.width).toBe(150)
    expect(copy.style.objectFit).toBe('cover')
    expect(copy.hasAttribute('id')).toBe(false)
    expect(copy.hasAttribute('data-kui')).toBe(false)
    instance.destroy()
    expect(copy.isConnected).toBe(false)
    expect([...host.children]).toEqual([original])
  })

  it('leaves unsupported rings unchanged', () => {
    const cases: [string, Record<string, string>][] = [
      ['<img>', { plane: 'depth' }],
      ['<img>', { plane: 'screen', arc: '180deg' }],
      ['<figure><img></figure>', { plane: 'screen' }],
      ['<figure><img></figure>', { plane: 'screen', target: 'img' }],
    ]
    for (const [markup, params] of cases) {
      const warn = vi.fn()
      const { host, instance } = mount(`<div>${markup}</div>`, { ...params, copies: '2' }, warn)
      expect(host.children).toHaveLength(1)
      expect(host.querySelector('[data-kui-ring-copy]')).toBeNull()
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('keeping the original set'))
      instance.destroy()
    }
  })
})

/**
 * The flattening trap: a grouping property on the ring's own host (the element carrying
 * `preserve-3d`) forces it flat, and the ring collapses into overlapping cards with no error. An
 * ancestor cannot do that — the host establishes its own 3D context — so a ring inside a clipped
 * band, which the catalog recommends for a ring that bleeds off the page, must stay silent.
 * `test/browser/three-d-depth.test.mjs` proves both halves in a real renderer.
 */
describe('flattening', () => {
  it('names the property on the host that flattened the ring', () => {
    const warn = vi.fn()
    document.body.innerHTML = `<section><div style="overflow: clip"><div class="slide">one</div></div></section>`
    const host = document.body.querySelector('section > div') as HTMLElement
    const instance = SPATIAL_RING_PRIMITIVE.prepare!(
      host,
      readEffectParams({ target: '.slide' }, SPATIAL_RING_PRIMITIVE.parameters, warn),
      fakeCtx(host, warn),
    )
    instance.activate()
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('overflow: clip'))
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("ring's own <div>"))
    instance.destroy()
  })

  it.each(['overflow: clip', 'overflow: hidden', 'overflow-x: clip', 'opacity: 0.5', 'filter: blur(2px)'])(
    'says nothing about an ancestor with %s, which cannot flatten a ring',
    (declaration) => {
      const warn = vi.fn()
      document.body.innerHTML = `<section style="${declaration}"><div><div class="slide">one</div></div></section>`
      const host = document.body.querySelector('section > div') as HTMLElement
      const instance = SPATIAL_RING_PRIMITIVE.prepare!(
        host,
        readEffectParams({ target: '.slide' }, SPATIAL_RING_PRIMITIVE.parameters, warn),
        fakeCtx(host, warn),
      )
      instance.activate()
      expect(warn).not.toHaveBeenCalled()
      instance.destroy()
    },
  )

  it('says nothing about a clean tree', () => {
    const warn = vi.fn()
    const { instance } = mount(DECK, { target: '.slide' }, warn)
    // The whole value of the diagnostic is that it is rare. A warning on every ring — which is what
    // walking past `<body>` into a page-level `overflow-x: hidden` would produce — trains people to
    // ignore it, and then it is worth less than nothing.
    expect(warn).not.toHaveBeenCalled()
    instance.destroy()
  })
})
