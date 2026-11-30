// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createStyleLedger } from '../src/core/owned-styles.js'
import { readEffectParams } from '../src/core/js-params.js'
import type { PrepareContext } from '../src/core/effect-context.js'
import type { EffectInstance, EffectParams } from '../src/core/types.js'
import { SPATIAL_RING_PRIMITIVE, degreesOf } from '../src/effects/carousel/index.js'
import { countSteps } from '../src/effects/forms/primitives.js'

/**
 * The spatial carousel's *index* half: the controls that move it, the default slot set, the
 * measurement that feeds the derived radius, and the flattened-host diagnostic.
 *
 * Third file on this primitive, after `carousel-3d.test.ts` (geometry and published tokens) and
 * `carousel-3d-drag.test.ts` (the pointer). The seam is the same one those two were split on: this
 * file presses things and reads `data-kui-step`, and neither of the others does.
 *
 * Every subject here was reachable and completely untested. `next:`/`prev:`/`jump:` had no test at
 * all — `bindControl` returned before pushing a single group in every existing suite, so the whole
 * control surface of a carousel was unexercised. So was the *default* slot set: every other test
 * passes `target:`, so `el.children` — the documented behaviour of a ring authored without one,
 * which is the shape the demo pages use — was never the thing under test.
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

function mount(
  html: string,
  params: Record<string, string> = {},
  warn: (message: string) => void = () => {},
  ctx?: PrepareContext,
): { host: HTMLElement; instance: EffectInstance } {
  document.body.innerHTML = html
  const host = document.body.firstElementChild as HTMLElement
  const instance = SPATIAL_RING_PRIMITIVE.prepare!(
    host,
    readEffectParams(params, SPATIAL_RING_PRIMITIVE.parameters, warn),
    ctx ?? fakeCtx(host, warn),
  )
  instance.activate()
  return { host, instance }
}

const press = (node: Element): void => {
  node.dispatchEvent(new Event('click', { bubbles: true }))
}

afterEach(() => {
  document.body.innerHTML = ''
})

const DECK_WITH_CONTROLS = `
  <div>
    <div class="slide">one</div>
    <div class="slide">two</div>
    <div class="slide">three</div>
    <button class="prev"><span class="icon">‹</span></button>
    <button class="next"><span class="icon">›</span></button>
  </div>
`

describe('the ring’s controls', () => {
  it('uses nested slide images as labelled thumbnails and falls back to a numbered dot', () => {
    const { host, instance } = mount('<div><figure><img src="a.jpg" alt="Alpine lake"></figure><figure>Text only</figure></div>', {
      controls: 'thumbs',
    })
    try {
      const [thumb, dot] = host.nextElementSibling!.querySelectorAll('button')
      expect(thumb!.getAttribute('aria-label')).toBe('Go to slide 1: Alpine lake')
      expect(thumb!.querySelector('img')!.src).toContain('a.jpg')
      expect(dot!.getAttribute('data-kui-part')).toBe('dot')
      expect(dot!.textContent).toBe('2')
      press(dot!)
      expect(dot!.getAttribute('aria-current')).toBe('true')
    } finally {
      instance.destroy()
    }
  })

  it('restores the original draggable attribute when overlapping targets share an image', () => {
    const { host, instance } = mount('<div><figure><img draggable="true"></figure></div>', { target: 'figure, img' })
    const image = host.querySelector('img')!
    try {
      expect(image.getAttribute('draggable')).toBe('false')
    } finally {
      instance.destroy()
    }
    expect(image.getAttribute('draggable')).toBe('true')
  })

  it('leaves authored arrows as the only controls when both generated arrows are overridden', () => {
    const { host, instance } = mount(DECK_WITH_CONTROLS, {
      target: '.slide', controls: 'arrows', next: '.next', prev: '.prev',
    })
    try {
      expect(document.querySelector('[data-kui-deck-controls]')).toBeNull()
      press(host.querySelector('.next')!)
      expect(host.getAttribute('data-kui-step')).toBe('1')
    } finally {
      instance.destroy()
    }
  })

  it('moves the spatial deck in both directions with generated arrows', () => {
    const { host, instance } = mount('<div><img><img><img></div>', { controls: 'arrows' })
    try {
      const controls = host.nextElementSibling!
      press(controls.querySelector('[data-kui-part="prev"]')!)
      expect(host.getAttribute('data-kui-step')).toBe('2')
      press(controls.querySelector('[data-kui-part="next"]')!)
      expect(host.getAttribute('data-kui-step')).toBe('0')
    } finally {
      instance.destroy()
    }
  })

  it('generates only requested controls without counting them as slides', () => {
    const { host, instance } = mount('<div><img src="a.jpg"><img src="b.jpg"><img src="c.jpg"></div>', {
      target: 'img', scope: 'page', controls: 'thumbs',
    })
    const controls = host.nextElementSibling!
    const thumbs = [...controls.querySelectorAll('button')]
    expect(controls.getAttribute('data-kui-deck-controls')).toBe('thumbs')
    expect(thumbs.map(node => node.getAttribute('data-kui-part'))).toEqual(['thumb', 'thumb', 'thumb'])
    expect(thumbs[0]!.getAttribute('aria-current')).toBe('true')
    press(thumbs[2]!.querySelector('img')!)
    expect(host.getAttribute('data-kui-step')).toBe('2')
    expect(host.style.getPropertyValue('--kui-item-count')).toBe('3')
    expect(thumbs[2]!.getAttribute('aria-current')).toBe('true')
    expect(thumbs[0]!.hasAttribute('aria-current')).toBe(false)
    expect(controls.querySelector('[data-kui-step-offset]')).toBeNull()
    instance.destroy()
    expect(controls.isConnected).toBe(false)
    press(thumbs[0]!)
    expect(host.hasAttribute('data-kui-step')).toBe(false)
  })

  it('advances, wraps, and goes back, publishing the step on the host both ways', () => {
    const { host, instance } = mount(DECK_WITH_CONTROLS, {
      target: '.slide',
      next: '.next',
      prev: '.prev',
    })
    const next = host.querySelector('.next')!
    const prev = host.querySelector('.prev')!

    expect(host.getAttribute('data-kui-step')).toBe('0')
    press(next)
    expect(host.getAttribute('data-kui-step')).toBe('1')
    press(next)
    expect(host.getAttribute('data-kui-step')).toBe('2')
    // A ring wraps — that is the whole difference between it and a row.
    press(next)
    expect(host.getAttribute('data-kui-step')).toBe('0')
    press(prev)
    expect(host.getAttribute('data-kui-step')).toBe('2')

    instance.destroy()
  })

  /**
   * The press lands on the icon inside the button, which is what a press on a real control does.
   * Delegation has to walk up to the matched control rather than compare the pressed node against
   * it — the per-node listeners this replaced got that for free by sitting on the button.
   */
  it('counts a press that landed on a child of the control', () => {
    const { host, instance } = mount(DECK_WITH_CONTROLS, { target: '.slide', next: '.next' })

    press(host.querySelector('.next .icon')!)
    expect(host.getAttribute('data-kui-step')).toBe('1')

    instance.destroy()
  })

  it('ignores a press that merely bubbles through on its way out of the deck', () => {
    const { host, instance } = mount(DECK_WITH_CONTROLS, { target: '.slide', next: '.next' })

    press(host.querySelector('.slide')!)
    expect(host.getAttribute('data-kui-step')).toBe('0')

    instance.destroy()
  })

  /**
   * `jump:` is the one control that carries a number: the index of the pressed control within its
   * own matched set, not the index of a slide. Asserted at a position that is neither the first nor
   * a neighbour of the live one, because an off-by-one or a "step forward" reading both survive a
   * jump to index 1.
   */
  it('jumps straight to the pressed control’s own position in its set', () => {
    const { host, instance } = mount(
      `<div>
         <div class="slide">one</div>
         <div class="slide">two</div>
         <div class="slide">three</div>
         <div class="slide">four</div>
         <nav><button class="dot">1</button><button class="dot">2</button>
              <button class="dot">3</button><button class="dot">4</button></nav>
       </div>`,
      { target: '.slide', jump: '.dot' },
    )

    press(host.querySelectorAll('.dot')[3]!)
    expect(host.getAttribute('data-kui-step')).toBe('3')
    press(host.querySelectorAll('.dot')[1]!)
    expect(host.getAttribute('data-kui-step')).toBe('1')

    instance.destroy()
  })

  /**
   * A control selector that matches nothing is the commonest authoring mistake here and is
   * completely silent otherwise — the ring installs, looks fine, and the arrows do nothing.
   * Warned at setup rather than discovered on the first press.
   */
  it('names a control selector that matched nothing, rather than binding a dead arrow', () => {
    const warn = vi.fn()
    const { instance } = mount(DECK_WITH_CONTROLS, { target: '.slide', next: '.nope' }, warn)

    expect(warn).toHaveBeenCalledWith('carousel next ".nope" matched nothing')

    instance.destroy()
  })

  it('stops listening once torn down, so a press after destroy moves nothing', () => {
    const { host, instance } = mount(DECK_WITH_CONTROLS, { target: '.slide', next: '.next' })
    press(host.querySelector('.next')!)
    expect(host.getAttribute('data-kui-step')).toBe('1')

    instance.destroy()
    press(host.querySelector('.next')!)
    // Back to the authored markup, and staying there.
    expect(host.hasAttribute('data-kui-step')).toBe(false)
  })
})

describe('the ring’s slots when no target: was authored', () => {
  it('uses bare images as cards and restores draggable on teardown', () => {
    const { host, instance } = mount('<div><img><img draggable="true"><figure><img draggable="false"></figure></div>')
    const images = [...host.querySelectorAll('img')]
    expect(images.map(node => node.getAttribute('draggable'))).toEqual(['false', 'false', 'false'])
    expect(Array.from(host.children, node => node.getAttribute('data-kui-step-offset'))).toEqual(['0', '1', '-1'])
    expect(images[0]!.parentElement).toBe(host)
    instance.destroy()
    expect(images.map(node => node.getAttribute('draggable'))).toEqual([null, 'true', 'false'])
  })

  /**
   * The documented default — "Unset means this element's own children" — and the shape every demo
   * page uses. Every other suite on this primitive passes `target:`, so the fallback branch had
   * never run: a regression there would have made an unadorned `data-kui="carousel-3d"` place
   * nothing at all while every test stayed green.
   */
  it('puts the host’s own children on the ring', () => {
    const { host, instance } = mount(
      `<div><div>one</div><div>two</div><div>three</div></div>`,
      { next: '' },
    )

    const slots = [...host.children]
    expect(slots.map((slot) => slot.getAttribute('data-kui-step-offset'))).toEqual(['0', '1', '-1'])
    expect(slots.map((slot) => slot.getAttribute('data-kui-ring-face'))).toEqual([
      'front',
      'back',
      'back',
    ])

    instance.destroy()
    for (const slot of slots) expect(slot.hasAttribute('data-kui-step-offset')).toBe(false)
  })

  /**
   * A ring whose `target:` matches nothing still has to install: it publishes step 0, spreads over
   * the whole arc rather than dividing by a count of zero, and measures nothing. A `NaN` spacing
   * here would reach `carousel.css` as an invalid `rotateY()` and take the whole deck's geometry
   * with it.
   */
  it('installs over an empty ring without dividing the arc by nothing', () => {
    const { host, instance } = mount(`<div><p>no slots here</p></div>`, { target: '.slide' })

    expect(host.getAttribute('data-kui-step')).toBe('0')
    expect(host.style.getPropertyValue('--kui-step-position')).toBe('0.0000')
    // Nothing measured, because there was no first slot to measure.
    expect(host.style.getPropertyValue('--kui-item-width')).toBe('')

    // The division itself is unobservable through the ring, by construction: `arcDeg / count` is
    // only ever multiplied into a slot's angle, and an empty ring has no slot to receive one. The
    // controls do not see it either — `nextStep`/`prevStep` guard `total > 0` on their own. What
    // *is* observable is the floor the render leans on instead of a guard (`carousel/index.ts`,
    // "No `count > 0` guard"): `countSteps` answers 1 for no slots, and that is the contract.
    expect(countSteps({ num: () => 0 } as unknown as EffectParams, () => [])).toBe(1)

    instance.destroy()
  })
})

describe('the measured slot width behind an unset radius:', () => {
  /** jsdom reports `offsetWidth: 0` for everything, so the width has to be stubbed to exist. */
  const withWidth = (node: Element, width: number): void => {
    Object.defineProperty(node, 'offsetWidth', { value: width, configurable: true })
  }

  it('publishes the first slot’s width so carousel.css can derive the circumradius', () => {
    document.body.innerHTML = `<div><div class="slide">one</div><div class="slide">two</div></div>`
    const host = document.body.firstElementChild as HTMLElement
    withWidth(host.children[0]!, 320)
    withWidth(host.children[1]!, 999)

    const instance = SPATIAL_RING_PRIMITIVE.prepare!(
      host,
      readEffectParams({ target: '.slide' }, SPATIAL_RING_PRIMITIVE.parameters, () => {}),
      fakeCtx(host),
    )
    instance.activate()

    // The *first* slot, not the widest: a ring of differently-sized cards has no single side
    // length, and the number is only ever an input to a default an explicit `radius:` overrides.
    expect(host.style.getPropertyValue('--kui-item-width')).toBe('320px')

    instance.destroy()
    expect(host.style.getPropertyValue('--kui-item-width')).toBe('')
  })

  it('publishes nothing for a slot that has not been laid out yet', () => {
    const { host, instance } = mount(
      `<div><div class="slide">one</div></div>`,
      { target: '.slide' },
    )

    // Width 0 is jsdom's answer and a real browser's answer for a `display: none` deck. Writing
    // `--kui-item-width: 0px` would collapse the derived radius to zero and stack every card.
    expect(host.style.getPropertyValue('--kui-item-width')).toBe('')

    instance.destroy()
  })

  it('does not measure at all when the author set radius: themselves', () => {
    document.body.innerHTML = `<div><div class="slide">one</div></div>`
    const host = document.body.firstElementChild as HTMLElement
    withWidth(host.children[0]!, 320)

    const instance = SPATIAL_RING_PRIMITIVE.prepare!(
      host,
      readEffectParams({ target: '.slide', radius: '400px' }, SPATIAL_RING_PRIMITIVE.parameters, () => {}),
      fakeCtx(host),
    )
    instance.activate()

    // Nothing reads the property when a radius was authored, and measuring forces a layout flush.
    expect(host.style.getPropertyValue('--kui-item-width')).toBe('')

    instance.destroy()
  })
})

describe('the flattened-host check', () => {
  /**
   * Every flattening property, driven through a fake `getComputedStyle` — the only way to reach
   * several of them at all: jsdom's `getComputedStyle` reports nothing for `backdrop-filter`,
   * `mix-blend-mode` or `mask-image`, so a fixture can never make those predicates run. The fake
   * answers only for the host, so each case also proves the host is the element read.
   */
  it.each([
    ['overflow', 'hidden'],
    ['overflow', 'clip'],
    ['overflow', 'clip visible'],
    ['clip-path', 'inset(0 0 0 0)'],
    ['opacity', '0.5'],
    ['filter', 'blur(4px)'],
    ['backdrop-filter', 'blur(4px)'],
    ['isolation', 'isolate'],
    ['mix-blend-mode', 'multiply'],
    ['mask-image', 'linear-gradient(black, black)'],
  ])('names %s: %s on the host as the thing that flattened the ring', (property, value) => {
    const warn = vi.fn()
    document.body.innerHTML = `<section><div><div class="slide">one</div></div></section>`
    const host = document.body.querySelector('section > div') as HTMLElement
    const win = {
      getComputedStyle: (node: Element) => ({
        getPropertyValue: (name: string) => (node === host && name === property ? value : ''),
      }),
    }

    const instance = SPATIAL_RING_PRIMITIVE.prepare!(
      host,
      readEffectParams({ target: '.slide', grab: 'false' }, SPATIAL_RING_PRIMITIVE.parameters, warn),
      { ...fakeCtx(host, warn), win: win as unknown as Window } as PrepareContext,
    )
    instance.activate()

    expect(warn).toHaveBeenCalledWith(expect.stringContaining(`${property}: ${value}`))
    instance.destroy()
  })

  it.each([
    ['overflow', 'hidden'],
    ['opacity', '0.5'],
    ['filter', 'blur(4px)'],
    ['isolation', 'isolate'],
  ])('says nothing when only an ancestor has %s: %s', (property, value) => {
    const warn = vi.fn()
    document.body.innerHTML = `<section><div><div class="slide">one</div></div></section>`
    const host = document.body.querySelector('section > div') as HTMLElement
    const win = {
      getComputedStyle: (node: Element) => ({
        getPropertyValue: (name: string) => (node !== host && name === property ? value : ''),
      }),
    }

    const instance = SPATIAL_RING_PRIMITIVE.prepare!(
      host,
      readEffectParams({ target: '.slide', grab: 'false' }, SPATIAL_RING_PRIMITIVE.parameters, warn),
      { ...fakeCtx(host, warn), win: win as unknown as Window } as PrepareContext,
    )
    instance.activate()

    expect(warn).not.toHaveBeenCalled()
    instance.destroy()
  })

  it.each([
    ['overflow', 'visible'],
    ['opacity', '1'],
    ['filter', 'none'],
    ['clip-path', 'none'],
    ['backdrop-filter', 'none'],
    ['isolation', 'auto'],
    ['mix-blend-mode', 'normal'],
    ['mask-image', 'none'],
    // Paint containment is a grouping property in the spec but does not flatten in Chrome, and it
    // is not in the table: this pins that it stays out.
    ['contain', 'paint'],
  ])('says nothing about a host whose %s is the harmless %s', (property, value) => {
    const warn = vi.fn()
    document.body.innerHTML = `<section><div><div class="slide">one</div></div></section>`
    const host = document.body.querySelector('section > div') as HTMLElement
    const win = {
      getComputedStyle: () => ({
        getPropertyValue: (name: string) => (name === property ? value : ''),
      }),
    }

    const instance = SPATIAL_RING_PRIMITIVE.prepare!(
      host,
      readEffectParams({ target: '.slide', grab: 'false' }, SPATIAL_RING_PRIMITIVE.parameters, warn),
      { ...fakeCtx(host, warn), win: win as unknown as Window } as PrepareContext,
    )
    instance.activate()

    expect(warn).not.toHaveBeenCalled()
    instance.destroy()
  })

  /**
   * A diagnostic must never be the thing that throws. A primitive can be prepared against a realm
   * with no layout at all — `test/three-d.test.ts` prepares with no element — so the
   * `getComputedStyle` call is optional-chained, and this is what says the ring still installs when
   * it resolves to nothing.
   */
  it('installs silently in a realm with no getComputedStyle at all', () => {
    const warn = vi.fn()
    document.body.innerHTML = `<section><div style="overflow: hidden"><div class="slide">one</div></div></section>`
    const host = document.body.querySelector('section > div') as HTMLElement
    const instance = SPATIAL_RING_PRIMITIVE.prepare!(
      host,
      readEffectParams({ target: '.slide', grab: 'false' }, SPATIAL_RING_PRIMITIVE.parameters, warn),
      { ...fakeCtx(host, warn), win: {} as Window } as PrepareContext,
    )
    instance.activate()

    // The host really is guilty — it is only the *reading* of it that is unavailable — so a
    // silent install here is the contract, not a coincidence of a clean fixture.
    expect(warn).not.toHaveBeenCalled()
    expect(host.getAttribute('data-kui-step')).toBe('0')

    instance.destroy()
  })
})

describe('degreesOf on a value that parses but is not a number', () => {
  /**
   * The regex accepts `-?[\d.]+`, which matches plenty of strings `Number()` then turns into `NaN`
   * — a stray second decimal point is the realistic one. A `NaN` here does not throw; it propagates
   * silently into every slot's angle and lands in `carousel.css` as an invalid transform, so every
   * card stacks in one place with no error anywhere.
   */
  it('falls back rather than letting a NaN reach the geometry', () => {
    expect(degreesOf('1.2.3deg', 360)).toBe(360)
    expect(degreesOf('.', 360)).toBe(360)
    expect(degreesOf('..', 45)).toBe(45)
  })
})
