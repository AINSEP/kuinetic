// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Registry } from '../src/core/registry.js'
import { createParams } from '../src/core/js-params.js'
import { createStyleLedger } from '../src/core/owned-styles.js'
import type { PrepareContext } from '../src/core/effect-context.js'
import { SVG_PRESETS, SVG_PRIMITIVES, registerSvg } from '../src/effects/svg/index.js'
import { createMorph } from '../src/core/path-morph.js'
import { build } from './support/js-effect-harness.js'

const SQUARE = 'M0,0 L10,0 L10,10 L0,10 Z'
const DIAMOND = 'M5,0 L10,5 L5,10 L0,5 Z'
const UNSUPPORTED = 'M0,0 A5,5 0 0 1 10,10'

function registry(): Registry {
  return registerSvg(new Registry())
}

function fakeCtx(el: Element, overrides: Partial<PrepareContext> = {}): PrepareContext {
  return {
    win: window,
    doc: window.document,
    reducedMotion: false,
    warn: () => {},
    style: createStyleLedger(el),
    ...overrides,
  } as unknown as PrepareContext
}

/**
 * Same queue-and-tick shape as `catalog-interaction.test.ts`'s `stubFrames`, plus a matching
 * `performance.now` stub — `prepareMorph`'s `drive()` reads both globals directly (no injectable
 * seam, unlike `spring.ts`'s `now` dependency), so the fake clock has to back both or `t` comes out
 * negative from mixing a real `performance.now()` start time with fake per-tick frame times.
 */
function stubFrames(): { tick: (count: number) => void } {
  const frames: Array<(time: number) => void> = []
  let time = 0
  vi.stubGlobal('requestAnimationFrame', (cb: (time: number) => void) => {
    frames.push(cb)
    return frames.length
  })
  vi.stubGlobal('cancelAnimationFrame', () => {})
  vi.stubGlobal('performance', { now: () => time })
  return {
    tick(count: number) {
      for (let i = 0; i < count; i++) {
        const next = frames.shift()
        time += 16
        next?.(time)
      }
    },
  }
}

function svgPath(d: string): SVGPathElement {
  const el = document.createElementNS('http://www.w3.org/2000/svg', 'path')
  el.setAttribute('d', d)
  return el
}

describe('svg catalog registration', () => {
  it('registers every section E primitive, and every section E name resolves', () => {
    expect(SVG_PRIMITIVES.map((primitive) => primitive.id)).toEqual([
      'text-path',
      'path-morph',
      'path-draw',
      'shape-fill',
      'bar-grow',
      'logo-assemble',
      'icon-toggle',
    ])
    const reg = registry()
    for (const preset of SVG_PRESETS) expect(reg.has(preset.name)).toBe(true)
  })

  /**
   * The whole point of this section landing. Every one of these names was documented in
   * `docs/catalog.md` and registered nowhere, so an author copying `data-kui="checkmark-draw"` out
   * of the catalog got silence. Asserting resolution by name — not just "the array is non-empty" —
   * is what makes deleting one of them a test failure rather than a quiet regression to that state.
   */
  it('resolves all fifteen names section E documents', () => {
    const reg = registry()
    const documented = [
      'draw-stroke',
      'draw-signature',
      'draw-underline',
      'checkmark-draw',
      'cross-draw',
      'hamburger-to-x',
      'play-to-pause',
      'plus-to-minus',
      'heart-fill',
      'bookmark-fill',
      'icon-morph',
      'blob-morph',
      'logo-build',
      'chart-line-draw',
      'chart-bar-grow',
      'chart-area-fill',
      'gradient-stroke',
    ]
    expect(documented.filter((name) => !reg.has(name))).toEqual([])
  })

  it('every draw carries a length parameter, so the geometry can be written in data-kui', () => {
    const reg = registry()
    const draw = reg.resolve('checkmark-draw')!
    expect(draw.primitive.parameters.length?.cssProperty).toBe('--kui-path-length')
    // Not namespaced per primitive the way duration/delay/ease are — the stylesheet reads the
    // bare property, and so does numbers.css for the stroke draws that came before these.
    expect(draw.primitive.parameters.duration?.cssProperty).toBe('--kui-path-draw-duration')
  })

  /**
   * The icon toggles animate through a CSS transition keyed off `aria-expanded`/`aria-pressed`,
   * not through a compiled animation, so they must not claim a `keyframes` name — a preset that
   * did would make `css-invariants.test.ts` hunt for a block that does not exist. The inert
   * instance is the other half: registration exists only to stamp `data-kui-fx` and resolve the
   * timing parameters onto the control, which the parts then inherit.
   */
  it('icon toggles claim no keyframes and prepare to an inert instance', () => {
    const reg = registry()
    for (const name of ['hamburger-to-x', 'play-to-pause', 'plus-to-minus']) {
      const resolved = reg.resolve(name)!
      expect(resolved.preset.keyframes).toBeUndefined()
      expect(resolved.primitive.renderer).toBe('javascript')
      expect(resolved.primitive.reducedMotion).toBe('disable')

      const el = document.createElement('button')
      const instance = resolved.primitive.prepare!(el, createParams({}), fakeCtx(el))
      instance.activate()
      expect(el.attributes).toHaveLength(0) // nothing written by prepare — it is inert
      instance.destroy()
    }
  })

  it('gradient-stroke owns the stroke channel, so it cannot silently compose with a draw', () => {
    const reg = registry()
    expect(reg.resolve('gradient-stroke')!.primitive.channels).toContain('stroke')
    expect(reg.resolve('draw-stroke')!.primitive.channels).toContain('stroke')
  })
})

describe('shape-fill outlines', () => {
  it('installs one outline before activation without adding a playhead', () => {
    const animator = build(`<svg><path id="solid" d="${SQUARE}" transform="translate(2 3)" fill="red" data-kui="heart-fill outline:true on:manual"/></svg>`).start()
    try {
      const solid = document.getElementById('solid')!
      const outline = solid.previousElementSibling!
      expect(solid.parentElement!.querySelectorAll('[data-kui-part="outline"]')).toHaveLength(1)
      expect(outline.getAttribute('data-kui-part')).toBe('outline')
      expect(outline.namespaceURI).toBe(solid.namespaceURI)
      expect(outline.getAttribute('d')).toBe(SQUARE)
      expect(outline.getAttribute('transform')).toBe('translate(2 3)')
      expect(outline.getAttribute('aria-hidden')).toBe('true')
      expect(outline.getAttributeNames().sort()).toEqual(['aria-hidden', 'd', 'data-kui-part', 'transform'])
      expect(solid.getAttribute('data-kui-state')).toBe('ready')
      const instances = animator.stateOf(solid)!.instances
      expect(instances.filter(instance => instance.setupOnly)).toHaveLength(1)
      expect(instances.filter(instance => !instance.setupOnly)).toHaveLength(1)
      animator.activate(solid)
      animator.control(solid).reverse()
      expect(animator.stateOf(solid)!.direction).toBe('reverse')
      expect(solid.previousElementSibling).toBe(outline)
    } finally {
      animator.destroy()
    }
  })

  it('removes and recreates only the owned outline on replay', () => {
    const animator = build(`<svg><path id="authored" d="${DIAMOND}"/><path id="solid" d="${SQUARE}" data-kui="bookmark-fill outline:true on:manual"/></svg>`).start()
    const solid = document.getElementById('solid')!
    const authored = document.getElementById('authored')!
    const first = solid.previousElementSibling!
    try {
      animator.replay(solid)
      const second = solid.previousElementSibling!
      expect(second).not.toBe(first)
      expect(first.isConnected).toBe(false)
      expect(second.previousElementSibling).toBe(authored)
      expect(solid.parentElement!.querySelectorAll('[data-kui-part="outline"]')).toHaveLength(1)
      animator.reset(solid)
      expect(second.isConnected).toBe(false)
      expect(solid.previousElementSibling).toBe(authored)
    } finally {
      animator.destroy()
    }
  })

  it('leaves legacy pairs and non-path hosts unchanged', () => {
    const animator = build(`<svg><path id="legacy" d="${SQUARE}"/><path id="solid" d="${SQUARE}" data-kui="heart-fill"/><rect data-kui="chart-area-fill outline:true"/></svg><div data-kui="heart-fill outline:true"></div>`)
    const legacy = document.getElementById('legacy')!
    const before = legacy.outerHTML
    try {
      animator.start()
      expect(document.querySelectorAll('[data-kui-part="outline"]')).toHaveLength(0)
      expect(document.getElementById('solid')!.previousElementSibling).toBe(legacy)
      expect(legacy.outerHTML).toBe(before)
    } finally {
      animator.destroy()
    }
  })
})

describe('path-morph prepare', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('warns and no-ops instead of morphing when a path uses an unsupported command', () => {
    const reg = registry()
    const resolved = reg.resolve('icon-morph')!
    const el = svgPath(UNSUPPORTED)
    const warn = vi.fn()

    const instance = resolved.primitive.prepare!(
      el,
      createParams({ to: SQUARE }),
      fakeCtx(el, { warn }),
    )
    instance.activate()

    expect(warn).toHaveBeenCalledWith(expect.stringContaining('cannot morph'))
    expect(el.getAttribute('d')).toBe(UNSUPPORTED) // untouched — no listeners, no frame driven
    instance.destroy()
  })

  it("falls back to the element's own d attribute when from: is not authored", () => {
    const reg = registry()
    const resolved = reg.resolve('icon-morph')!
    const el = svgPath(SQUARE)
    const frames = stubFrames()

    const instance = resolved.primitive.prepare!(
      el,
      createParams({ to: DIAMOND, duration: '0ms' }),
      fakeCtx(el),
    )
    instance.activate()
    el.dispatchEvent(new Event('pointerenter'))
    frames.tick(1)

    // duration:0 jumps straight to t=1 — the fully-morphed diamond, not the untouched square.
    expect(el.getAttribute('d')).not.toBe(SQUARE)
    instance.destroy()
  })

  it('takes a snapshot of d from an exact ID in the animated path’s own shadow root', () => {
    const frames = stubFrames()
    const root = document.createElement('div').attachShadow({ mode: 'open' })
    const el = svgPath(SQUARE)
    const shape = svgPath(DIAMOND)
    shape.id = 'target:shape'
    root.append(el, shape)
    const warn = vi.fn()
    const instance = registry().resolve('icon-morph')!.primitive.prepare!(
      el, createParams({ to: '#target:shape', duration: '0ms' }), fakeCtx(el, { warn }),
    )
    instance.activate()
    shape.setAttribute('d', SQUARE)
    el.dispatchEvent(new Event('focusin'))
    frames.tick(1)
    expect(el.getAttribute('d')).toBe(createMorph(SQUARE, DIAMOND).morph!.at(1))
    expect(warn).not.toHaveBeenCalled()
    instance.destroy()
  })

  it.each(['missing', 'wrong', 'self', 'no-d', 'invalid', 'outside'])(
    'warns and leaves an interactive morph inert for a %s destination',
    (id) => {
      const frames = stubFrames()
      const root = document.createElement('div').attachShadow({ mode: 'open' })
      const el = svgPath(SQUARE)
      el.id = 'self'
      const wrong = document.createElement('path')
      wrong.id = 'wrong'
      const noData = svgPath('')
      noData.id = 'no-d'
      noData.removeAttribute('d')
      const invalid = svgPath(UNSUPPORTED)
      invalid.id = 'invalid'
      root.append(el, wrong, noData, invalid)
      const outside = svgPath(DIAMOND)
      outside.id = 'outside'
      document.body.append(outside)
      const warn = vi.fn()
      const instance = registry().resolve('icon-morph')!.primitive.prepare!(
        el, createParams({ to: `#${id}`, duration: '0ms' }), fakeCtx(el, { warn }),
      )
      try {
        instance.activate()
        el.dispatchEvent(new Event('pointerenter'))
        frames.tick(1)
        expect(warn).toHaveBeenCalledOnce()
        expect(el.getAttribute('d')).toBe(SQUARE)
      } finally {
        instance.destroy()
        outside.remove()
      }
    },
  )

  it('drives d from the start shape toward the end shape on pointerenter/focusin, over multiple frames', () => {
    const reg = registry()
    const resolved = reg.resolve('icon-morph')!
    const el = svgPath(SQUARE)
    const frames = stubFrames()

    const instance = resolved.primitive.prepare!(
      el,
      createParams({ to: DIAMOND, duration: '300ms' }),
      fakeCtx(el),
    )
    instance.activate()
    el.dispatchEvent(new Event('pointerenter'))

    frames.tick(1)
    const midway = el.getAttribute('d')!
    expect(midway).not.toBe(SQUARE)

    frames.tick(20) // well past 300ms / 16ms-per-tick — should have converged to t=1
    const settled = el.getAttribute('d')!
    expect(settled).not.toBe(midway) // kept advancing between the two reads
    expect(settled).not.toBe(SQUARE)

    instance.destroy()
  })

  it('reverses on pointerleave/focusout', () => {
    const reg = registry()
    const resolved = reg.resolve('icon-morph')!
    const el = svgPath(SQUARE)
    const frames = stubFrames()

    const instance = resolved.primitive.prepare!(
      el,
      createParams({ to: DIAMOND, duration: '0ms' }),
      fakeCtx(el),
    )
    instance.activate()

    // `morph.at(0)` re-serializes through the cubic normalizer (L becomes C), so it isn't
    // byte-identical to the raw authored SQUARE — compute the same normalized form to compare.
    const normalizedStart = createMorph(SQUARE, DIAMOND).morph!.at(0)

    el.dispatchEvent(new Event('focusin'))
    frames.tick(1)
    expect(el.getAttribute('d')).not.toBe(normalizedStart)

    el.dispatchEvent(new Event('focusout'))
    frames.tick(1)
    expect(el.getAttribute('d')).toBe(normalizedStart) // t:0 is exactly the start shape again

    instance.destroy()
  })

  it('falls all the way through to an empty from: string when neither from: nor a d attribute is present, which then fails to parse', () => {
    const reg = registry()
    const resolved = reg.resolve('icon-morph')!
    const el = document.createElementNS('http://www.w3.org/2000/svg', 'path') // no d attribute at all
    const warn = vi.fn()

    // `startPath` falls all the way through `params.text('from') || path.getAttribute('d') || ''`
    // to the empty-string default, which `parsePath` then rejects as having no drawable segments —
    // the same warn-and-no-op path as an unsupported command, exercised here for the third `||`.
    const instance = resolved.primitive.prepare!(
      el,
      createParams({ to: SQUARE }),
      fakeCtx(el, { warn }),
    )
    instance.activate()

    expect(warn).toHaveBeenCalledWith(expect.stringContaining('no drawable segments'))
    expect(el.getAttribute('d')).toBeNull() // never set — no-op cleanup, no listeners attached
    instance.destroy()
  })

  it('destroy cancels the pending frame, removes every listener, and restores the original d', () => {
    const reg = registry()
    const resolved = reg.resolve('icon-morph')!
    const el = svgPath(SQUARE)
    const frames = stubFrames()

    const instance = resolved.primitive.prepare!(
      el,
      createParams({ to: DIAMOND, duration: '300ms' }),
      fakeCtx(el),
    )
    instance.activate()
    el.dispatchEvent(new Event('pointerenter'))
    frames.tick(1)
    expect(el.getAttribute('d')).not.toBe(SQUARE)

    instance.destroy()
    expect(el.getAttribute('d')).toBe(SQUARE)

    // A pending frame fired after destroy must not resurrect the morph — `cancelled` gates `step`.
    frames.tick(5)
    expect(el.getAttribute('d')).toBe(SQUARE)

    // Listeners are gone too: a post-destroy pointerenter drives nothing.
    el.dispatchEvent(new Event('pointerenter'))
    frames.tick(5)
    expect(el.getAttribute('d')).toBe(SQUARE)
  })
})
