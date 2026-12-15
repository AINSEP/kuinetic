// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Animator } from '../src/core/animator.js'
import { Registry } from '../src/core/registry.js'
import { collectingReporter } from '../src/core/reporter.js'
import { createParams } from '../src/core/js-params.js'
import { createStyleLedger } from '../src/core/owned-styles.js'
import type { PrepareContext } from '../src/core/effect-context.js'
import { SVG_PRESETS, SVG_PRIMITIVES, registerSvg } from '../src/effects/svg/index.js'
import { createMorph } from '../src/core/path-morph.js'
import { CAPS, fakeBinder } from './support/animator-harness.js'
import { build, fakeRoot, idleScheduler } from './support/js-effect-harness.js'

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
function stubFrames() {
  const frames = new Map<number, (time: number) => void>()
  let id = 0
  let time = 0
  const requestFrame = vi.fn((cb: (time: number) => void) => {
    frames.set(++id, cb)
    return id
  })
  vi.stubGlobal('requestAnimationFrame', requestFrame)
  vi.stubGlobal('cancelAnimationFrame', (id: number) => frames.delete(id))
  vi.stubGlobal('performance', { now: () => time })
  return {
    requestFrame,
    tick(count: number) {
      for (let i = 0; i < count; i++) {
        time += 16
        const next = frames.entries().next().value
        if (!next) continue
        frames.delete(next[0])
        next[1](time)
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

describe('SVG stroke geometry', () => {
  it('draw preserves explicit SVG length', () => {
    const animator = build(`<svg>
      <path d="${SQUARE}" pathLength="40" data-kui="draw-stroke on:manual" />
      <circle r="20" pathLength="50" data-kui="progress-ring on:manual" />
    </svg>`).start()
    const [draw, ring] = document.querySelectorAll<SVGElement>('path, circle')
    try {
      expect(draw!.style.getPropertyValue('--kui-svg-path-length')).toBe('40')
      expect(ring!.style.getPropertyValue('--kui-svg-path-length')).toBe('50')
    } finally {
      animator.destroy()
    }
    expect(draw!.getAttribute('pathLength')).toBe('40')
    expect(ring!.getAttribute('pathLength')).toBe('50')
    expect(draw!.hasAttribute('style')).toBe(false)
    expect(ring!.hasAttribute('style')).toBe(false)
  })

  it('normalizes draws and meters at setup and removes their default length on teardown', () => {
    const animator = build(`<svg>
      <path d="${SQUARE}" data-kui="draw-stroke repeat:3 on:manual" />
      <path d="${DIAMOND}" data-kui="sparkline-draw on:manual" />
      <circle r="20" data-kui="donut-sweep on:manual" />
    </svg>`).start()
    const shapes = [...document.querySelectorAll<SVGElement>('path, circle')]
    try {
      expect(shapes.map((shape) => shape.getAttribute('pathLength'))).toEqual(['100', '100', '100'])
      expect(shapes.map((shape) => shape.style.getPropertyValue('--kui-svg-path-length'))).toEqual(['100', '100', '100'])
      expect(animator.stateOf(shapes[0]!)!.instances.some((instance) => instance.setupOnly)).toBe(true)
    } finally {
      animator.destroy()
    }
    expect(shapes.every((shape) => !shape.hasAttribute('pathLength') && !shape.hasAttribute('style'))).toBe(true)
  })

  it('keeps authored dash geometry and color-only strokes in their original units', () => {
    const animator = build(`<style>.custom-dash { stroke-dasharray: 100px; }</style>
    <svg>
      <path d="${SQUARE}" data-kui="draw-stroke length:40 on:manual" />
      <circle r="20" style="--kui-path-length: 125" data-kui="progress-ring on:manual" />
      <path d="${SQUARE}" class="custom-dash" data-kui="gauge-sweep on:manual" />
      <path d="${SQUARE}" stroke-dasharray="24 16" data-kui="draw-stroke on:manual" />
      <path d="${SQUARE}" data-kui="gradient-stroke on:manual" />
    </svg>`).start()
    try {
      const shapes = [...document.querySelectorAll<SVGElement>('path, circle')]
      expect(shapes.every((shape) => !shape.hasAttribute('pathLength'))).toBe(true)
      expect(shapes[0]!.style.getPropertyValue('--kui-path-length')).toBe('40')
      expect(shapes[1]!.style.getPropertyValue('--kui-path-length')).toBe('125')
    } finally {
      animator.destroy()
    }
  })
})

describe('chart values', () => {
  const values = "values:'42,48,45,61,58,72,69,84,79,96,91,108'"

  it('installs valid chart groups without adopting authored shapes for a rejected plot', () => {
    const reporter = collectingReporter()
    const animator = build(`<svg viewBox="0 0 120 60" data-kui="chart-bar-grow values:'42,-1' on:manual, chart-line-draw ${values} on:manual"><rect width="7" height="21" /></svg>`, reporter).start()
    try {
      const host = document.querySelector('svg')!
      const authored = host.querySelector('rect')!
      const line = host.querySelector('path')!
      expect(host.querySelectorAll('rect')).toHaveLength(1)
      expect(authored.hasAttribute('data-kui-fx')).toBe(false)
      expect(line.getAttribute('data-kui-fx')).toBe('chart-line-draw')
      expect(animator.derivedOf(host)).toHaveLength(1)
      expect(animator.derivedOf(host)[0]).toBe(line)
      expect(reporter.messages.filter((message) => message.includes('chart-bar values:'))).toHaveLength(1)
    } finally {
      animator.destroy()
    }
  })

  it('generates all three plots at the demo coordinates', () => {
    const animator = build(['bar-grow', 'line-draw', 'area-fill'].map((preset) =>
      `<svg viewBox="0 0 120 60" data-kui="chart-${preset} ${values} on:manual"><line /></svg>`,
    ).join('')).start()
    try {
      const [bars, line, area] = [...document.querySelectorAll('svg')]
      const heights = [21, 24, 22.5, 30.5, 29, 36, 34.5, 42, 39.5, 48, 45.5, 54]
      expect([...bars!.querySelectorAll('rect')].map((bar) =>
        ['x', 'y', 'width', 'height', 'rx'].map((attr) => bar.getAttribute(attr)),
      )).toEqual(heights.map((height, i) => [String(1.5 + i * 10), String(60 - height), '7', String(height), '1']))
      const d = 'M5,39 L15,36 L25,37.5 L35,29.5 L45,31 L55,24 L65,25.5 L75,18 L85,20.5 L95,12 L105,14.5 L115,6'
      expect(line!.querySelector('path')!.getAttribute('d')).toBe(d)
      expect(line!.querySelector('path')!.getAttribute('pathLength')).toBe('100')
      expect(area!.querySelector('path')!.getAttribute('d')).toBe(`${d} L115,60 L5,60 Z`)
      expect(document.querySelectorAll('svg > line')).toHaveLength(3)
    } finally {
      animator.destroy()
    }
  })

  it('reuses the existing per-shape gates and bar stagger', () => {
    document.body.innerHTML = `<svg viewBox="0 0 120 60" data-kui="chart-bar-grow ${values} stagger:50ms on:enter"><line /></svg>`
    const binder = fakeBinder()
    const animator = new Animator({ root: document.body, registry: registry(), capabilities: CAPS, binder }).start()
    try {
      const bars = [...document.querySelectorAll('rect')]
      expect(bars).toHaveLength(12)
      expect(binder.bindings.map(({ el, activation }) => [el, activation])).toEqual(bars.map((bar) => [bar, 'enter']))
      for (const [i, bar] of bars.entries()) {
        expect(bar.getAttribute('data-kui-fx')).toBe('chart-bar-grow')
        expect(bar.getAttribute('data-kui-state')).toBe('ready')
        expect(bar.style.getPropertyValue('--kui-i')).toBe(String(i))
        expect(bar.style.getPropertyValue('--kui-stagger')).toBe('50ms')
        expect(bar.style.animationDelay).toContain('var(--kui-i, 0) * var(--kui-stagger, 0ms)')
      }
      binder.fire(bars[0]!)
      expect(bars[0]!.getAttribute('data-kui-state')).not.toBe('ready')
      expect(bars[1]!.getAttribute('data-kui-state')).toBe('ready')
    } finally {
      animator.destroy()
    }
  })

  it('leaves authored shapes and invalid inputs untouched', () => {
    const reporter = collectingReporter()
    const invalid = ["values:''", "values:'42,,108'", "values:'42,-1'", "values:'42,1e999'", values]
    const fixtures = invalid.map((input, i) =>
      `<svg ${i === invalid.length - 1 ? '' : 'viewBox="0 0 120 60"'} data-kui="chart-bar-grow ${input}"><rect width="7" height="21" /></svg>`,
    ).join('')
    const animator = build(`<svg id="legacy" data-kui="chart-line-draw target:path on:manual"><path d="${SQUARE}" /></svg>${fixtures}`, reporter)
    const svgs = [...document.querySelectorAll('svg:not(#legacy)')]
    const before = svgs.map((svg) => svg.outerHTML)
    try {
      animator.start()
      const authored = document.querySelector('#legacy path')!
      expect(authored.getAttribute('d')).toBe(SQUARE)
      expect(authored.getAttribute('data-kui-fx')).toBe('chart-line-draw')
      expect(svgs.map((svg) => svg.outerHTML)).toEqual(before)
      expect(document.querySelectorAll('[data-kui-part]')).toHaveLength(0)
      expect(reporter.messages.filter((message) => message.includes('values:'))).toHaveLength(invalid.length)
    } finally {
      animator.destroy()
    }
  })

  it('reset and replay recreate one set of marks, and reduced motion leaves the plot visible', () => {
    document.body.innerHTML = `<svg viewBox="10 20 120 60" data-kui="chart-area-fill values:'0,108' on:enter"><line /></svg>`
    const binder = fakeBinder()
    const animator = new Animator({
      root: document.body,
      registry: registry(),
      capabilities: { ...CAPS, reducedMotion: true },
      binder,
      scheduler: idleScheduler,
      rootResolver: () => fakeRoot,
    }).start()
    const svg = document.querySelector('svg')!
    const baseline = svg.firstElementChild
    const first = svg.querySelector('path')!
    try {
      expect(first.getAttribute('d')).toBe('M40,80 L100,26 L100,80 L40,80 Z')
      expect(first.getAttribute('data-kui-rm')).toBe('shorten')
      expect(first.getAttribute('data-kui-state')).not.toBe('ready')
      expect(first.style.animationPlayState).not.toBe('paused')
      expect(binder.bindings).toHaveLength(0)
      animator.reset(svg)
      expect(svg.querySelector('path')).toBeNull()
      expect(first.isConnected).toBe(false)
      animator.replay(svg)
      const second = svg.querySelector('path')!
      animator.replay(svg)
      expect(second.isConnected).toBe(false)
      expect(svg.querySelectorAll('path')).toHaveLength(1)
      expect(svg.firstElementChild).toBe(baseline)
    } finally {
      animator.destroy()
    }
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
      expect(outline.getAttributeNames().sort((a, b) => a.localeCompare(b))).toEqual(['aria-hidden', 'd', 'data-kui-part', 'transform'])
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

describe('shape-fill click toggles', () => {
  it('refuses a composed toggle before it can finish or reverse the entrance', async () => {
    const reporter = collectingReporter()
    const animator = build('<button aria-pressed="true" data-kui="fade-up, heart-fill toggle:click"></button>', reporter)
    const button = document.querySelector('button')!
    const entrance = {
      animationName: 'kui-in-up',
      playbackRate: 1,
      playState: 'running',
      finished: new Promise(() => {}),
      play: vi.fn(),
      finish: vi.fn(),
      cancel: vi.fn(),
    }
    button.getAnimations = () => [entrance as unknown as Animation]
    try {
      animator.start()
      await Promise.resolve()
      expect(reporter.messages.join()).toContain('fill toggle:click requires a separate animation target')
      expect(entrance.finish).not.toHaveBeenCalled()
      button.click()
      expect(button.getAttribute('aria-pressed')).toBe('true')
      expect(entrance.playbackRate).toBe(1)
    } finally {
      animator.destroy()
    }
  })

  it.each(['plain', 'svg-button'])('refuses a click toggle without a native button (%s)', (host) => {
    const reporter = collectingReporter()
    const animator = build(`<svg><path d="${SQUARE}" data-kui="heart-fill toggle:click"/></svg>`, reporter)
    const path = document.querySelector('path')!
    if (host === 'svg-button') {
      const button = document.createElementNS(path.namespaceURI, 'button')
      path.before(button)
      button.append(path)
    }
    try {
      animator.start()
      path.dispatchEvent(new MouseEvent('click', { bubbles: true }))
      expect(reporter.messages.join()).toContain('fill toggle:click requires a native button')
      expect(path.closest('button')?.getAttribute('aria-pressed') ?? null).toBeNull()
      expect(path.hasAttribute('data-kui-fill-pressed')).toBe(false)
    } finally {
      animator.destroy()
    }
  })

  it('mirrors the button state without playing the fill under reduced motion', () => {
    document.body.innerHTML = `<button aria-pressed="true"><svg>
      <path d="${SQUARE}" data-kui="heart-fill toggle:click"/>
    </svg></button>`
    const button = document.querySelector('button')!
    const path = document.querySelector('path')!
    const animator = new Animator({
      root: document.body,
      registry: registry(),
      capabilities: { ...CAPS, reducedMotion: true },
      binder: fakeBinder(),
      scheduler: idleScheduler,
      rootResolver: () => fakeRoot,
    })
    try {
      animator.start()
      expect(path.getAttribute('data-kui-fill-pressed')).toBe('true')
      button.click()
      expect(path.getAttribute('data-kui-fill-pressed')).toBe('false')
      expect(button.getAttribute('aria-pressed')).toBe('false')
      animator.reset(path)
      expect(path.hasAttribute('data-kui-fill-pressed')).toBe(false)
      expect(button.getAttribute('aria-pressed')).toBe('true')
    } finally {
      animator.destroy()
    }
  })

  it('flips one shared aria-pressed for two fills inside one button', () => {
    document.body.innerHTML = `<button><svg>
      <path d="${SQUARE}" data-kui="heart-fill toggle:click"/>
      <path d="${DIAMOND}" data-kui="heart-fill toggle:click"/>
    </svg></button>`
    const button = document.querySelector('button')!
    const [first, second] = Array.from(document.querySelectorAll('path'))
    const animator = new Animator({
      root: document.body,
      registry: registry(),
      capabilities: { ...CAPS, reducedMotion: true },
      binder: fakeBinder(),
      scheduler: idleScheduler,
      rootResolver: () => fakeRoot,
    })
    try {
      animator.start()
      // One listener per button, not one per fill: two listeners read each other's flip back and
      // this attribute never changes at all.
      expect(button.getAttribute('aria-pressed')).toBe('false')
      button.click()
      expect(button.getAttribute('aria-pressed')).toBe('true')
      expect(first!.getAttribute('data-kui-fill-pressed')).toBe('true')
      expect(second!.getAttribute('data-kui-fill-pressed')).toBe('true')
      button.click()
      expect(button.getAttribute('aria-pressed')).toBe('false')
      expect(first!.getAttribute('data-kui-fill-pressed')).toBe('false')
      expect(second!.getAttribute('data-kui-fill-pressed')).toBe('false')
    } finally {
      animator.destroy()
    }
  })

  it('starts a pressed fill at its endpoint and restores the button on reset', async () => {
    const animator = build(`<button aria-pressed="true" aria-label="Like"><svg>
      <path d="${SQUARE}" data-kui="heart-fill outline:true toggle:click"/>
    </svg></button>`)
    const button = document.querySelector('button')!
    const solid = document.querySelector('path')!
    const track = {
      animationName: 'kui-heart-fill',
      playbackRate: 1,
      playState: 'paused',
      finished: new Promise(() => {}),
      play: vi.fn(),
      finish: vi.fn(),
      cancel: vi.fn(),
    }
    solid.getAnimations = () => [track as unknown as Animation]
    try {
      animator.start()
      await Promise.resolve()
      expect(track.finish).toHaveBeenCalledOnce()
      button.click()
      expect(button.getAttribute('aria-pressed')).toBe('false')
      expect(button.getAttribute('aria-label')).toBe('Like')
      expect(track.playbackRate).toBe(-1)
      animator.reset(solid)
      button.click()
      expect(button.getAttribute('aria-pressed')).toBe('true')
      expect(solid.previousElementSibling).toBeNull()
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

  it('morph works on focus and tap', () => {
    const { requestFrame, tick } = stubFrames()
    const animator = build(`<svg><path data-kui="icon-morph 0ms on:hover to:'${DIAMOND}'" d="${SQUARE}"
      role="img" aria-label="Diamond preview"></path></svg>`)
    const path = document.querySelector('path')!
    const morph = createMorph(SQUARE, DIAMOND).morph!
    const touch = (type: string): void => {
      path.dispatchEvent(Object.assign(new Event(type), { pointerType: 'touch' }))
    }

    try {
      animator.start()
      expect(path.getAttribute('tabindex')).toBe('0')
      path.focus()
      expect(document.activeElement).toBe(path)
      tick(1)
      expect(path.getAttribute('d')).toBe(morph.at(1))
      path.blur()
      tick(1)
      expect(path.getAttribute('d')).toBe(morph.at(0))

      requestFrame.mockClear()
      touch('pointerenter')
      touch('pointerleave')
      path.dispatchEvent(new MouseEvent('click'))
      expect(requestFrame).not.toHaveBeenCalled()
      touch('click')
      tick(1)
      expect(path.getAttribute('d')).toBe(morph.at(1))
      touch('click')
      tick(1)
      expect(path.getAttribute('d')).toBe(morph.at(0))
    } finally {
      animator.destroy()
    }

    expect(path.getAttribute('tabindex')).toBeNull()
    expect(path.getAttribute('role')).toBe('img')
    expect(path.getAttribute('aria-label')).toBe('Diamond preview')
    requestFrame.mockClear()
    touch('click')
    expect(requestFrame).not.toHaveBeenCalled()
    expect(path.getAttribute('d')).toBe(SQUARE)
  })

  it('uses label: to name a path and restores the markup on destroy', () => {
    const animator = build(`<svg><path data-kui="icon-morph on:hover to:'${DIAMOND}' label:'Diamond preview'" d="${SQUARE}"></path></svg>`)
    const path = document.querySelector('path')!
    animator.start()
    expect(path.getAttribute('tabindex')).toBe('0')
    expect(path.getAttribute('role')).toBe('img')
    expect(path.getAttribute('aria-label')).toBe('Diamond preview')
    animator.destroy()
    expect(path.hasAttribute('role')).toBe(false)
    expect(path.hasAttribute('aria-label')).toBe(false)
    expect(path.hasAttribute('tabindex')).toBe(false)
  })

  it.each(['aria-label', 'aria-labelledby'])('keeps an authored %s and role', (attribute) => {
    const el = svgPath(SQUARE)
    el.setAttribute(attribute, 'authored')
    el.setAttribute('role', 'graphics-symbol')
    const instance = registry().resolve('icon-morph')!.primitive.prepare!(
      el, createParams({ label: 'Ignored' }), fakeCtx(el, { reducedMotion: true }),
    )
    expect(el.getAttribute(attribute)).toBe('authored')
    expect(el.getAttribute('role')).toBe('graphics-symbol')
    instance.destroy()
    expect(el.getAttribute(attribute)).toBe('authored')
  })

  it('retains a label for a reduced-motion loop and ignores the label on non-path elements', () => {
    const primitive = registry().resolve('icon-morph')!.primitive
    const params = createParams({ label: 'Loop preview', loop: 'true' })
    const path = svgPath(SQUARE)
    const release = primitive.prepare!(path, params, fakeCtx(path, { reducedMotion: true }))
    expect(path.getAttribute('aria-label')).toBe('Loop preview')
    expect(path.hasAttribute('tabindex')).toBe(false)
    release.destroy()
    expect(path.hasAttribute('aria-label')).toBe(false)

    const div = document.createElement('div')
    const invalid = primitive.prepare!(div, params, fakeCtx(div))
    expect(div.hasAttribute('aria-label')).toBe(false)
    invalid.destroy()
  })

  it('can open an explicit focus gate without an authored tabindex', () => {
    const { tick } = stubFrames()
    const animator = build(`<svg><path data-kui="icon-morph 0ms on:focus to:'${DIAMOND}'" d="${SQUARE}"></path></svg>`)
    const path = document.querySelector('path')!
    try {
      animator.start()
      expect(path.getAttribute('tabindex')).toBe('0')
      expect(path.getAttribute('d')).toBe(SQUARE)
      path.focus()
      tick(1)
      expect(path.getAttribute('d')).toBe(createMorph(SQUARE, DIAMOND).morph!.at(1))
    } finally {
      animator.destroy()
    }
  })

  it.each(['click', 'manual', 'load'])('does not add a tab stop for an %s gate', (gate) => {
    const animator = build(`<svg><path data-kui="icon-morph 0ms on:${gate} to:'${DIAMOND}'" d="${SQUARE}"></path></svg>`)
    const path = document.querySelector('path')!
    try {
      animator.start()
      expect(path.hasAttribute('tabindex')).toBe(false)
      animator.activate(path)
      expect(path.hasAttribute('tabindex')).toBe(false)
    } finally {
      animator.destroy()
    }
  })

  it('arms an already hovered path and resumes from its current shape on rapid re-entry', async () => {
    const { requestFrame, tick } = stubFrames()
    const el = svgPath(SQUARE)
    const matches = vi.spyOn(el, 'matches').mockReturnValue(true)
    const instance = registry().resolve('icon-morph')!.primitive.prepare!(
      el, createParams({ to: DIAMOND, duration: '64ms' }), fakeCtx(el),
    )
    const morph = createMorph(SQUARE, DIAMOND).morph!
    try {
      instance.activate()
      tick(4)
      expect(el.getAttribute('d')).toBe(morph.at(1))
      await instance.finished

      el.dispatchEvent(new Event('pointerleave'))
      tick(1)
      expect(el.getAttribute('d')).toBe(morph.at(0.75))

      requestFrame.mockClear()
      instance.activate() // The explicit hover gate runs before the morph's own listener.
      el.dispatchEvent(new Event('pointerenter'))
      expect(requestFrame).toHaveBeenCalledOnce()
      expect(el.getAttribute('d')).toBe(morph.at(0.75))
      tick(1)
      expect(el.getAttribute('d')).toBe(morph.at(0.8125))

      instance.cancel()
      expect(el.getAttribute('d')).toBe(SQUARE)
      matches.mockReturnValue(false)
      instance.activate()
      tick(1)
      expect(el.getAttribute('d')).toBe(SQUARE)
      requestFrame.mockClear()
      el.dispatchEvent(new Event('pointerenter'))
      expect(requestFrame).toHaveBeenCalledOnce()
      tick(1)
      expect(el.getAttribute('d')).toBe(morph.at(0.25))
    } finally {
      instance.destroy()
    }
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
    const { requestFrame, tick } = stubFrames()

    const instance = resolved.primitive.prepare!(
      el,
      createParams({ to: DIAMOND, duration: '300ms' }),
      fakeCtx(el),
    )
    instance.activate()
    el.dispatchEvent(new Event('pointerenter'))
    tick(1)
    expect(el.getAttribute('d')).not.toBe(SQUARE)

    instance.destroy()
    expect(el.getAttribute('d')).toBe(SQUARE)

    // A pending frame fired after destroy must not resurrect the morph — `cancelled` gates `step`.
    requestFrame.mock.calls.at(-1)![0](32)
    tick(5)
    expect(el.getAttribute('d')).toBe(SQUARE)

    requestFrame.mockClear()
    for (const type of ['pointerenter', 'pointerleave', 'focusin', 'focusout']) {
      el.dispatchEvent(new Event(type))
    }
    expect(requestFrame).not.toHaveBeenCalled()
  })
})
