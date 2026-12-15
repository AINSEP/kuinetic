// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Animator, createAnimator } from '../src/core/animator.js'
import { ATTR } from '../src/core/attrs.js'
import type { Capabilities } from '../src/core/capabilities.js'
import { KUI_EVENT } from '../src/core/control.js'
import { collectingReporter, silentReporter } from '../src/core/reporter.js'
import type { CollectingReporter, Reporter } from '../src/core/reporter.js'
import { Registry } from '../src/core/registry.js'
import { inertInstance } from '../src/core/types.js'
import type { EffectInstance, Primitive } from '../src/core/types.js'
import { CAPS, fakeBinder } from './support/animator-harness.js'
import type { FakeBinder } from './support/animator-harness.js'
import { catalogRegistry } from './support/registry.js'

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

beforeEach(() => {
  document.body.innerHTML = ''
})

describe('Animator.scan', () => {
  it('processes elements and stamps the normalized attribute', () => {
    build('<div data-kui="fade-up"></div>')
    expect(el().getAttribute(ATTR.normalized)).toBe('fade-up')
    expect(el().getAttribute(ATTR.state)).toBe('ready')
  })

  it('writes the compiled animation declarations', () => {
    build('<div data-kui="fade-up 800ms"></div>')
    expect(el().style.getPropertyValue('animation-name')).toBe('kui-in-up')
    expect(el().style.getPropertyValue('animation-duration')).toBe('800ms')
  })

  it('preserves an unset gated input while applying another input from the same effect', () => {
    const registry = new Registry().registerPrimitive({
      id: 'custom-fade',
      renderer: 'css-keyframes',
      channels: ['opacity'],
      parameters: {},
      supportedTimelines: ['time'],
      supportedActivations: ['manual'],
      perfClass: 'compositor',
      reducedMotion: 'shorten',
      variantFor: () => ({
        schema: {
          from: { type: 'number', default: '0', cssProperty: '--fade-from-wide' },
          to: { type: 'number', default: '1', cssProperty: '--fade-to-wide' },
        },
        gatedVars: { '--fade-from-wide': '--fade-from', '--fade-to-wide': '--fade-to' },
      }),
    }).registerPreset({ name: 'custom-fade', primitive: 'custom-fade', keyframes: 'custom-fade' })
    document.body.innerHTML = '<div data-kui="custom-fade above:md on:manual to:0.7" style="--fade-from: 0.4"></div>'
    const animator = new Animator({ root: document.body, registry, capabilities: CAPS, binder: fakeBinder() }).start()
    try {
      expect(el().style.getPropertyValue('--fade-from')).toBe('0.4')
      expect(el().style.getPropertyValue('--fade-from-wide')).toBe('')
      expect(el().style.getPropertyValue('--fade-to-wide')).toBe('var(--kui-above-md-value) 0.7')
      expect(el().style.getPropertyValue('--fade-to')).toBe('var(--fade-to-wide)')
    } finally {
      animator.destroy()
    }
  })

  it('processes the scan root itself, not only its descendants', () => {
    // A subtree inserted by MutationObserver usually carries the attribute on its top node.
    document.body.innerHTML = '<section data-kui="fade-up"><p>x</p></section>'
    const animator = new Animator({
      root: document.body.firstElementChild as ParentNode,
      registry: catalogRegistry(),
      capabilities: CAPS,
      binder: fakeBinder(),
    })
    animator.start()
    expect(document.body.firstElementChild?.getAttribute(ATTR.normalized)).toBe('fade-up')
  })

  it('is idempotent — rescanning an unchanged element does not rebind', () => {
    const animator = build('<div data-kui="fade-up"></div>')
    animator.scan()
    expect(binder.bindings).toHaveLength(1)
  })
})

describe('Animator — unknown effects', () => {
  it('does not stamp data-kui-fx, so a later registration can still claim the element', () => {
    // Stamping here would make the `[data-kui-fx]` guard skip this element permanently.
    build('<div data-kui="not-a-real-effect"></div>')
    expect(el().hasAttribute(ATTR.normalized)).toBe(false)
    expect(el().getAttribute(ATTR.state)).toBe('pending')
  })

  it('routes the warning to the injected reporter rather than the console', () => {
    build('<div data-kui="not-a-real-effect"></div>')
    expect(reporter.messages.join()).toContain('unknown effect')
  })

  it('installs the valid effect when only one name in a list is unknown', () => {
    build('<div data-kui="fade-up, bogus"></div>')
    expect(el().getAttribute(ATTR.normalized)).toBe('fade-up')
  })
})

describe('Animator — composition refusals', () => {
  const declaration = 'fade-up, slide-left'
  const pair = '"fade-up" and "slide-left"'
  const message = `cannot compose: ${pair} both animate opacity; ${pair} both animate translate. ` +
    'Dropped "slide-left" — only "fade-up" will run.'
  let animator: Animator

  beforeEach(() => {
    document.body.innerHTML = `<div id="first" data-kui="${declaration}"></div>`
  })

  afterEach(() => {
    animator.destroy()
    vi.restoreAllMocks()
  })

  function start(reporter?: Reporter): void {
    animator = new Animator({
      root: document.body,
      registry: catalogRegistry(),
      capabilities: CAPS,
      binder: fakeBinder(),
      reporter,
    })
    animator.start()
  }

  it('warns by default once per element across replay', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    document.body.insertAdjacentHTML('beforeend', `<div id="second" data-kui="${declaration}"></div>`)
    start()
    const first = el('#first')
    const second = el('#second')
    animator.replay(first)
    animator.replay(second)

    expect(first.getAttribute(ATTR.normalized)).toBe('fade-up')
    expect(warn).toHaveBeenCalledTimes(2)
    expect(warn).toHaveBeenCalledWith(expect.stringContaining(`[kuinetic] div#first: ${message}`), first)
    expect(warn).toHaveBeenCalledWith(expect.stringContaining(`[kuinetic] div#second: ${message}`), second)
  })

  it('uses the injected reporter for refusals', () => {
    const consoleWarn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const warn = vi.fn()
    start({ warn })

    expect(warn).toHaveBeenCalledWith(expect.stringContaining(`div#first: ${message}`), el('#first'))
    expect(consoleWarn).not.toHaveBeenCalled()
  })

  it('can opt out with the silent reporter', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    start(silentReporter())

    expect(warn).not.toHaveBeenCalled()
  })
})

describe('Animator — activation', () => {
  it('defers a reveal and starts it when the binding fires', () => {
    build('<div data-kui="fade-up"></div>')
    expect(el().style.getPropertyValue('animation-play-state')).toBe('paused')

    binder.fire(el())
    expect(el().style.getPropertyValue('animation-play-state')).toBe('running')
    expect(el().getAttribute(ATTR.state)).toBe('running')
  })

  it('binds the authored activation and threshold', () => {
    build('<div data-kui="fade-up on:hover" data-kui-threshold="30%"></div>')
    expect(binder.bindings[0]).toMatchObject({ activation: 'hover', threshold: '30%' })
  })

  it.each([
    'blur-in on:enter',
    'card-flip-x target:.face on:enter',
    'blur-in on:enter, zoom-in on:hover',
    'card-flip-x target:.face on:hover, label-float target:.face on:enter',
  ])(
    'reports an explicit trigger conflict with %s on the host',
    (effect) => {
      build(`<div data-kui="fade-up on:hover, ${effect}"><div class="face"></div></div>`)
      expect(reporter.messages.filter((message) => message.startsWith('conflicting activations')))
        .toEqual(['conflicting activations "hover" and "enter"'])
      expect(binder.bindings[0]?.activation).toBe('hover')
    },
  )

  it.each([
    'fade-up, card-flip-x target:.face on:hover',
    'fade-up on:hover, card-flip-x target:.face',
    'fade-up on:hover, card-flip-x target:.face on:hover',
    'fade-up on:hover, blur-in target:.face on:enter',
    'fade-up on:hover, blur-in split:words on:enter',
    'blur-in target:.face on:enter, zoom-in target:.other on:hover',
  ])('does not report a trigger conflict for %s', (source) => {
    build(`<div data-kui="${source}"><div class="face">Text</div><div class="other"></div></div>`)
    expect(reporter.messages.filter((message) => message.startsWith('conflicting activations')))
      .toEqual([])
  })

  it('starts on:load immediately without binding', () => {
    build('<div data-kui="fade-up on:load"></div>')
    expect(el().style.getPropertyValue('animation-play-state')).toBe('running')
    expect(binder.bindings).toHaveLength(0)
  })

  it('does not bind when a native timeline drives progress', () => {
    build('<div data-kui="parallax-y timeline:view"></div>')
    expect(binder.bindings).toHaveLength(0)
    expect(el().style.getPropertyValue('animation-timeline')).toBe('view()')
  })

  it('binds an observer when the browser lacks native timelines', () => {
    build('<div data-kui="parallax-y timeline:view"></div>', { viewTimeline: false })
    expect(binder.bindings[0]?.activation).toBe('enter')
  })

  it('spends the one-shot enter binding on a programmatic activation', () => {
    // Regression: a reveal started by `activate()` left its enter-observer armed, so scrolling the
    // element into view afterwards delivered a SECOND activation to the same instance —
    // `createCssInstance` reads that as a repeat and answers with `animation.reverse()`, wiping a
    // finished `wipe-circle` back down to `circle(0)`. Verified in Chrome: `playbackRate` flipped
    // to -1 and `clip-path` counted 75% → 0% the moment the element scrolled in.
    const animator = build('<div data-kui="wipe-circle"></div>')
    const target = el()
    expect(binder.bindings[0]?.activation).toBe('enter')

    const instance = animator.stateOf(target)?.instances[0]
    const activate = vi.spyOn(instance!, 'activate')

    animator.activate(target)
    expect(activate).toHaveBeenCalledTimes(1)
    expect(binder.unbound).toBe(1)

    binder.fire(target)
    expect(activate).toHaveBeenCalledTimes(1)

    // `releaseOnce` is also reachable from the element's own abort signal on teardown — an
    // already-spent binding hitting that second path must no-op, not double-release.
    expect(() => animator.destroy()).not.toThrow()
    expect(binder.unbound).toBe(1)
  })

  it('keeps a toggle binding armed after activation, so a repeat trigger can still fire', () => {
    // The other side of the fix: releasing a `click`/`hover` binding on first use is exactly what
    // would stop a card flip flipping back, which is what `createCssInstance`'s reverse exists for.
    const animator = build('<div data-kui="card-flip-y on:click"></div>')
    animator.activate(el())
    expect(binder.unbound).toBe(0)
  })
})

it('starts CSS before ordinary JS effects in their original order', () => {
  document.body.innerHTML = '<div data-kui="fade-up on:manual"></div>'
  const target = el()
  const order: string[] = []
  Object.defineProperty(target, 'getAnimations', {
    value: () => {
      order.push('css')
      return []
    },
  })
  const animator = new Animator({
    root: target,
    registry: catalogRegistry(),
    capabilities: CAPS,
    jsEffectPreparer: {
      prepare: () => [
        { ...inertInstance(), activate() { order.push('js') } },
        { ...inertInstance(), setupOnly: true, activate() { order.push('setup') } },
      ],
    },
  }).start()

  try {
    animator.activate(target)
    expect(order).toEqual(['css', 'js', 'setup'])
  } finally {
    animator.destroy()
  }
})

describe('Animator — remote activation replay', () => {
  function mount(inline: string, longhand?: string) {
    document.body.innerHTML = '<button id="play">Play</button><div id="target"></div>'
    const target = el('#target')
    const remote = el('#play')
    target.setAttribute(ATTR.source, `fade-up 400ms 75ms ${inline}`)
    if (longhand) target.setAttribute(ATTR.on, longhand)
    const reporter = collectingReporter()
    const animator = new Animator({ root: target, registry: catalogRegistry(), capabilities: CAPS, reporter })
    const reverse = vi.fn()
    const play = vi.fn()
    let finish!: () => void
    const animation = {
      animationName: 'kui-in-up',
      playState: 'finished',
      playbackRate: 1,
      finished: new Promise<void>((resolve) => { finish = resolve }),
      reverse,
      play,
      cancel: vi.fn(),
    }
    Object.defineProperty(target, 'getAnimations', { value: () => [animation] })
    animator.start()
    return { animator, target, remote, animation, finish, reporter }
  }

  const tick = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0))

  it.each([
    ['on:click via:#play', undefined],
    ['', 'click from:#play'],
  ])('remote via and legacy from both restart after finish (%s %s)', async (inline, longhand) => {
    const { animator, target, remote, animation, finish } = mount(inline, longhand)
    const writes = vi.spyOn(target.style, 'setProperty')
    const delay = target.style.getPropertyValue('animation-delay')
    expect(delay).toContain('75ms')
    expect(target.style.animationName).toBe('none')
    remote.click()
    expect(target.style.animationName).toBe('kui-in-up')
    remote.click()
    expect(writes.mock.calls.filter(([key, value]) => key === 'animation-name' && value === 'none')).toHaveLength(1)
    finish()
    await tick()
    expect(animator.stateOf(target)?.status).toBe('finished')

    writes.mockClear()
    remote.click()
    expect(writes).toHaveBeenCalledWith('animation-name', 'none')
    expect(writes).toHaveBeenCalledWith('animation-name', 'kui-in-up')
    expect(target.style.getPropertyValue('animation-delay')).toBe(delay)
    expect(animation.reverse).not.toHaveBeenCalled()
    animator.destroy()
  })

  it('remote group replays forward on the second click', async () => {
    document.body.innerHTML = `
      <button id="replay">Replay</button>
      <div data-kui="flip-shuffle, pop-in 500ms target:.demo-card cascade:60ms on:click via:#replay">
        <div class="demo-card"></div><div class="demo-card"></div>
      </div>
    `
    const cards = [...document.querySelectorAll<HTMLElement>('.demo-card')]
    const reverse = vi.fn()
    const writes = cards.map((card) => {
      Object.defineProperty(card, 'getAnimations', {
        value: () => [{ animationName: 'kui-zoom-in', playState: 'finished', finished: Promise.resolve(), reverse, cancel: vi.fn() }],
      })
      return vi.spyOn(card.style, 'setProperty')
    })
    const animator = new Animator({ root: document.body, registry: catalogRegistry(), capabilities: CAPS })
    animator.start()
    expect(cards.map((card) => card.style.animationName)).toEqual(['none', 'none'])
    const remote = el('#replay')
    remote.click()
    expect(cards.map((card) => card.style.animationName)).toEqual(['kui-zoom-in', 'kui-zoom-in'])
    await tick()
    expect(cards.map((card) => animator.stateOf(card)?.status)).toEqual(['finished', 'finished'])

    for (const write of writes) write.mockClear()
    remote.click()
    for (const write of writes) {
      expect(write).toHaveBeenCalledWith('animation-name', 'none')
      expect(write).toHaveBeenCalledWith('animation-name', 'kui-zoom-in')
    }
    expect(reverse).not.toHaveBeenCalled()
    animator.destroy()
  })

  it('local click still reverses', async () => {
    const { animator, target, animation, finish } = mount('on:click')
    expect(target.style.animationName).toBe('kui-in-up')
    target.click()
    finish()
    await tick()
    target.click()
    expect(animation.reverse).toHaveBeenCalledOnce()
    animator.destroy()
  })

  it('paired via events retain their exit', async () => {
    const { animator, target, remote, animation, finish } = mount('on:hover/unhover via:#play')
    expect(target.style.animationName).toBe('kui-in-up')
    remote.dispatchEvent(new Event('pointerenter'))
    finish()
    await tick()
    expect(animator.stateOf(target)?.status).toBe('finished')
    remote.dispatchEvent(new Event('pointerleave'))
    expect(animator.stateOf(target)?.direction).toBe('reverse')
    expect(animation.playbackRate).toBe(-1)
    expect(animation.play).toHaveBeenCalledOnce()
    animator.destroy()
  })

  it('unmatched via warns without binding locally and teardown removes the remote listener', () => {
    const { animator, target, remote, reporter } = mount('on:click via:#absent')
    expect(reporter.messages.join()).toContain('activation source "#absent" matched nothing')
    target.click()
    expect(animator.stateOf(target)?.status).toBe('ready')

    const removed = vi.spyOn(remote, 'removeEventListener')
    target.setAttribute(ATTR.source, 'fade-up on:click via:#play')
    animator.process(target)
    remote.click()
    expect(animator.stateOf(target)?.status).toBe('running')
    animator.destroy()
    expect(removed).toHaveBeenCalledWith('click', expect.any(Function))
  })
})

describe('Animator — recompilation and teardown', () => {
  it('recompiles when the source attribute changes', () => {
    const animator = build('<div data-kui="fade-up"></div>')
    el().setAttribute(ATTR.source, 'zoom-in')
    animator.process(el())

    expect(el().getAttribute(ATTR.normalized)).toBe('zoom-in')
    expect(el().style.getPropertyValue('animation-name')).toBe('kui-zoom-in')
    expect(binder.unbound).toBe(1)
  })

  it('releases bindings and library attributes on destroy', () => {
    const animator = build('<div data-kui="fade-up"></div>')
    animator.destroy()

    expect(el().hasAttribute(ATTR.normalized)).toBe(false)
    expect(el().hasAttribute(ATTR.rm)).toBe(false)
    expect(binder.unbound).toBe(1)
  })
})

describe('Animator — stagger', () => {
  it('indexes only the animated children', () => {
    build(`
      <ul data-kui="cascade:60ms">
        <li data-kui="fade-up"></li>
        <li>not animated</li>
        <li data-kui="fade-up"></li>
      </ul>
    `)
    const items = [...document.querySelectorAll('li')] as HTMLElement[]
    expect(items[0]?.style.getPropertyValue('--kui-i')).toBe('0')
    expect(items[1]?.style.getPropertyValue('--kui-i')).toBe('')
    expect(items[2]?.style.getPropertyValue('--kui-i')).toBe('1')
  })

  it('writes the step onto the group', () => {
    build('<ul data-kui="cascade:60ms"><li data-kui="fade-up"></li></ul>')
    expect(el('ul').style.getPropertyValue('--kui-stagger')).toBe('60ms')
    expect(el('ul').hasAttribute(ATTR.state)).toBe(false)
  })

  it('skips group-only wrappers in the outer ranks but counts animated wrappers', () => {
    build(`
      <div id="outer" data-kui="cascade:60ms order:end">
        <div id="first" data-kui="fade-up"></div>
        <div id="inner" data-kui="cascade:90ms">
          <div data-kui="fade-up"></div><div data-kui="fade-up"></div>
        </div>
        <div id="animated" data-kui="fade-up cascade:30ms"><div data-kui="fade-up"></div></div>
      </div>
    `)
    expect(el('#outer').style.getPropertyValue('--kui-stagger-count')).toBe('2')
    expect(el('#first').style.getPropertyValue('--kui-i')).toBe('1')
    expect(el('#inner').style.getPropertyValue('--kui-i')).toBe('')
    expect(el('#inner').hasAttribute(ATTR.state)).toBe(false)
    expect(el('#inner > :last-child').style.getPropertyValue('--kui-i')).toBe('1')
    expect(el('#animated').style.getPropertyValue('--kui-i')).toBe('0')
  })
})

describe('Animator — fail-open cloak', () => {
  it('removes the cloak attribute on start', () => {
    document.documentElement.setAttribute(ATTR.cloak, '')
    build('<div data-kui="fade-up"></div>')
    expect(document.documentElement.hasAttribute(ATTR.cloak)).toBe(false)
  })
})

describe('Animator — activation failure isolation', () => {
  // `tab-indicator-slide`'s `follow` param is handed straight to `querySelector` (see
  // `prepareIndicator` in src/effects/layout/primitives.ts) with no validation — an author value
  // that is not a legal selector throws there. That real setup only runs once `activate()` calls
  // the deferred instance, which for `on:load` (this preset's default activation) happens
  // synchronously inside `scan()`'s per-element loop — the same loop that processes every other
  // `[data-kui]` element on the page.
  it("does not let one element's throwing effect stop the next element from activating", () => {
    build(
      '<div data-kui="tab-indicator-slide follow:]"></div>' +
        '<div data-kui="fade-up on:load"></div>',
    )
    const [, next] = [...document.body.querySelectorAll('[data-kui]')] as HTMLElement[]

    // Before the fix, the throw out of the first element's activate() unwound scan()'s loop and
    // the second element was never processed at all — no normalized attribute, no state, nothing.
    expect(next?.getAttribute(ATTR.normalized)).toBe('fade-up')
    expect(next?.getAttribute(ATTR.state)).toBe('running')
    expect(next?.style.getPropertyValue('animation-play-state')).toBe('running')
  })

  it('marks the offending element failed and warns instead of hanging as "running"', () => {
    build('<div data-kui="tab-indicator-slide follow:]"></div>')
    expect(el().getAttribute(ATTR.state)).toBe('failed')
    expect(reporter.messages.join()).toContain('failed to activate')
  })
})

describe('Animator — no composable specs at all', () => {
  it('marks an element failed rather than pending when there is nothing to even suggest', () => {
    // `plan.unknown.length > 0` is what distinguishes "you typo'd a real effect name" (pending —
    // a later registration could still claim it) from "there was nothing here to parse at all"
    // (failed — an empty data-kui value produces zero specs and zero unknown names).
    build('<div data-kui=""></div>')
    expect(el().getAttribute(ATTR.state)).toBe('failed')
  })
})

describe('Animator.start — idempotency', () => {
  it('does not rescan on a second start() call', () => {
    const animator = build('<div data-kui="fade-up"></div>')
    const bindingsBefore = binder.bindings.length
    animator.start()
    expect(binder.bindings).toHaveLength(bindingsBefore)
  })
})

describe('createAnimator', () => {
  it('builds a working Animator instance', () => {
    document.body.innerHTML = '<div data-kui="fade-up"></div>'
    const animator = createAnimator({
      root: document.body,
      registry: catalogRegistry(),
      capabilities: CAPS,
      binder: fakeBinder(),
    })
    expect(animator).toBeInstanceOf(Animator)
    animator.start()
    expect(el().getAttribute(ATTR.normalized)).toBe('fade-up')
  })
})

describe('Animator.play', () => {
  it('delegates to the free play() function for its own root and registry', () => {
    const animator = build('<p id="a">Hi</p>')
    const handle = animator.play('#a', 'fade-up')
    expect(handle.elements).toEqual([document.getElementById('a')])
    expect(el('#a').getAttribute(ATTR.on)).toBe('manual')
  })
})

describe('Animator — teardown isolates a throwing instance', () => {
  it('does not let one instance\'s throwing destroy() stop the others from being released', () => {
    const animator = build('<div data-kui="fade-up on:load"></div>')
    const state = animator.stateOf(el())!
    const throwing = { ...state.instances[0]!, destroy: () => { throw new Error('destroy boom') } }
    state.instances.push(throwing)

    expect(() => animator.destroy()).not.toThrow()
    expect(el().hasAttribute(ATTR.normalized)).toBe(false)
  })
})

describe('Animator — stagger group indexed at the scan root itself', () => {
  it('indexes the root element when it is itself the stagger group, not only its descendants', () => {
    document.body.innerHTML = '<ul data-kui="cascade:60ms"><li data-kui="fade-up"></li></ul>'
    const ul = document.body.firstElementChild as HTMLElement
    const animator = new Animator({
      root: ul,
      registry: catalogRegistry(),
      capabilities: CAPS,
      binder: fakeBinder(),
    })
    animator.start()
    expect(ul.style.getPropertyValue('--kui-stagger')).toBe('60ms')
    expect((ul.firstElementChild as HTMLElement).style.getPropertyValue('--kui-i')).toBe('0')
  })
})

/**
 * `target:` — docs/plan-scope-page.md steps 6/8/10. Unit-level coverage over jsdom, which can
 * assert every attribute/inline-style write and every teardown, but cannot prove an effect
 * actually *animates* — that is `test/browser/target-*.test.mjs`'s job (see the plan's step 11 and
 * the recall note "tests never render a frame").
 */
describe('Animator — target: retargeting', () => {
  it('moves data-kui-fx/data-kui-rm to the match, and leaves data-kui-state on the host', () => {
    build('<div data-kui="fade-up target:h2"><h2>Title</h2></div>')
    const host = el()
    const h2 = el('h2')
    expect(host.getAttribute(ATTR.state)).toBe('ready')
    expect(host.hasAttribute(ATTR.normalized)).toBe(false)
    expect(h2.getAttribute(ATTR.normalized)).toBe('fade-up')
    expect(h2.hasAttribute(ATTR.rm)).toBe(true)
    // D6 reversed, target-everywhere 2a: a derived match installs through the ordinary install
    // path (its own InstanceState), so it carries its own data-kui-state now — only the host's
    // own untargeted segment (none here) would have left it host-only.
    expect(h2.getAttribute(ATTR.state)).toBe('ready')
  })

  it('writes the compiled declarations onto the match, not the host', () => {
    build('<div data-kui="fade-up 800ms target:h2"><h2>Title</h2></div>')
    expect(el('h2').style.getPropertyValue('animation-duration')).toBe('800ms')
    expect(el().style.getPropertyValue('animation-name')).toBe('')
  })

  it('keeps an untargeted segment on the host alongside a targeted one', () => {
    build('<div data-kui="blur-in, fade-up target:h2"><h2>Title</h2></div>')
    expect(el().getAttribute(ATTR.normalized)).toBe('blur-in')
    expect(el().style.getPropertyValue('animation-name')).toBe('kui-blur-in')
    expect(el('h2').getAttribute(ATTR.normalized)).toBe('fade-up')
    expect(el('h2').style.getPropertyValue('animation-name')).toBe('kui-in-up')
  })

  it('resolves under scope:page against the whole document, not just descendants', () => {
    build('<h2 id="elsewhere">Title</h2><div data-kui="fade-up target:#elsewhere scope:page"></div>')
    expect(el('#elsewhere').getAttribute(ATTR.normalized)).toBe('fade-up')
  })

  it('restores the match to authored markup on reset, same as the host always has', () => {
    const animator = build('<div data-kui="fade-up target:h2"><h2>Title</h2></div>')
    animator.reset(el())
    const h2 = el('h2')
    expect(h2.hasAttribute(ATTR.normalized)).toBe(false)
    expect(h2.hasAttribute(ATTR.rm)).toBe(false)
    expect(h2.style.length).toBe(0)
    expect(h2.hasAttribute('style')).toBe(false)
    expect(h2.hasAttribute(ATTR.state)).toBe(false)
  })

  it('numbers --kui-i across the matched set, in document order', () => {
    build('<div data-kui="fade-up target:li"><ul><li></li><li></li><li></li></ul></div>')
    const items = [...document.querySelectorAll('li')] as HTMLElement[]
    expect(items.map((li) => li.style.getPropertyValue('--kui-i'))).toEqual(['0', '1', '2'])
    expect(el().style.getPropertyValue('--kui-stagger-count')).toBe('3')
  })

  it('binds a shared host gate only for the target group with scoped cascade:', () => {
    build('<div data-kui="fade-up target:h2 cascade:90ms order:end on:enter, fade-up target:p on:enter">' +
      '<h2>One</h2><h2>Two</h2><p>Independent</p></div>')
    const headings = [...document.querySelectorAll('h2')]
    expect(binder.bindings.map(({ el: node }) => node)).toEqual([el('p'), el()])
    expect(headings.map((node) => node.style.getPropertyValue('--kui-i'))).toEqual(['1', '0'])
    binder.fire(el())
    expect(headings.map((node) => node.getAttribute(ATTR.state))).toEqual(['running', 'running'])
    expect(el('p').getAttribute(ATTR.state)).toBe('ready')
  })

  it('warns and marks the host failed when the selector matches the whole document', () => {
    build('<div data-kui="fade-up target:body"></div>')
    expect(el().getAttribute(ATTR.state)).toBe('failed')
    expect(reporter.messages.join()).toContain('matches the whole document')
  })

  it('warns and marks the host failed when the selector is not valid CSS', () => {
    build('<div data-kui=\'fade-up target:"div["\'></div>')
    expect(el().getAttribute(ATTR.state)).toBe('failed')
    expect(reporter.messages.join()).toContain('is not a valid selector and will be ignored')
    expect(reporter.messages.join()).not.toContain('matches the whole document')
  })

  it('warns and marks the host failed when the selector matches nothing', () => {
    build('<div data-kui="fade-up target:.nope"></div>')
    expect(el().getAttribute(ATTR.state)).toBe('failed')
    expect(reporter.messages.join()).toContain('matched nothing')
  })

  it('keeps the host group running even when a sibling group matches nothing', () => {
    build('<div data-kui="blur-in, fade-up target:.nope"></div>')
    expect(el().getAttribute(ATTR.state)).toBe('ready')
    expect(el().getAttribute(ATTR.normalized)).toBe('blur-in')
    expect(reporter.messages.join()).toContain('matched nothing')
  })

  it('refuses target: on a preset whose CSS reaches past itself, and animates the host instead', () => {
    build('<div data-kui="card-flip-x target:.face"><div class="face"></div></div>')
    expect(el().getAttribute(ATTR.normalized)).toBe('card-flip-x')
    expect(el('.face').hasAttribute(ATTR.normalized)).toBe(false)
    expect(reporter.messages.join()).toContain('cannot be retargeted')
  })
})

/**
 * A JS primitive whose `finished` promise is a real, per-activation pending promise rather than
 * one that never resolves (`lifecycle.test.ts`'s `spyRegistry`) — needed to drive it to a genuine
 * completion under test control, the same shape `count-up`'s tween gives `deferredInstance`.
 */
function controllableRegistry(control: { resolve?: () => void }): Registry {
  const primitive: Primitive = {
    id: 'controllable',
    renderer: 'javascript',
    channels: ['controllable'],
    parameters: {},
    supportedTimelines: ['time'],
    supportedActivations: ['load', 'enter', 'click', 'manual'],
    perfClass: 'continuous',
    reducedMotion: 'shorten',
    prepare(): EffectInstance {
      let finished = Promise.resolve()
      return {
        activate: () => {
          finished = new Promise<void>((resolve) => {
            control.resolve = resolve
          })
        },
        cancel: () => control.resolve?.(),
        finish: () => control.resolve?.(),
        get finished() {
          return finished
        },
        destroy: () => {},
      }
    },
  }
  return new Registry()
    .registerPrimitive(primitive)
    .registerPresets([{ name: 'controllable-effect', primitive: 'controllable' }])
}

/** Wait for every microtask queued so far to drain, the same guarantee a real macrotask gives. */
function flush(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0))
}

describe('Animator — a cancelled run does not silence a later one', () => {
  // Regression: `state.cancelled` was set by `cancel()` and never reset, so once an element's
  // effects were ever cancelled, every activation after that one settled with `state.cancelled`
  // still `true` — `settleWhen`'s completion handler saw the stale flag and swallowed `kui:finish`
  // forever, even though the later run itself was never cancelled and genuinely completed.
  it('still emits kui:finish for a second activation after the first was cancelled', async () => {
    const control: { resolve?: () => void } = {}
    document.body.innerHTML = '<div data-kui="controllable-effect on:manual"></div>'
    const animator = new Animator({
      root: document.body,
      registry: controllableRegistry(control),
      capabilities: CAPS,
      binder: fakeBinder(),
    })
    animator.start()
    const target = el()
    const events: string[] = []
    target.addEventListener(KUI_EVENT.start, () => events.push('start'))
    target.addEventListener(KUI_EVENT.finish, () => events.push('finish'))

    animator.activate(target)
    animator.cancel(target)
    // Let the cancelled run's own completion handler run to completion — `cancel()` resolves the
    // instance's `finished` promise synchronously, but `settleWhen`'s `.then()` is still a
    // microtask away, and it has to finish writing `data-kui-state="finished"` and reading
    // `state.cancelled` before the second activation can begin (the running-status guard in
    // `activate()` would otherwise silently drop it).
    await flush()
    expect(target.getAttribute(ATTR.state)).toBe('finished')

    animator.activate(target)
    control.resolve?.()
    await flush()

    expect(events).toEqual(['start', 'start', 'finish'])
    expect(target.getAttribute(ATTR.state)).toBe('finished')
  })
})


describe('Animator — a completion that arrives after the element is gone', () => {
  it('reports nothing for a run whose element was reset before it finished', async () => {
    const control: { resolve?: () => void } = {}
    document.body.innerHTML = '<div data-kui="controllable-effect on:manual"></div>'
    const animator = new Animator({
      root: document.body,
      registry: controllableRegistry(control),
      capabilities: CAPS,
      binder: fakeBinder(),
    })
    animator.start()
    const target = el()
    const events: string[] = []
    target.addEventListener(KUI_EVENT.start, () => events.push('start'))
    target.addEventListener(KUI_EVENT.finish, () => events.push('finish'))

    animator.activate(target)
    animator.reset(target)
    control.resolve?.()
    await flush()

    // A finished run on a released element would otherwise write the attribute back and announce a
    // completion for an element the library no longer owns.
    expect(events).toEqual(['start'])
    expect(target.hasAttribute(ATTR.state)).toBe(false)
  })

  it('leaves an element it does not manage alone when asked to reverse it', () => {
    document.body.innerHTML = '<div id="stranger"></div>'
    const animator = new Animator({
      root: document.body,
      registry: catalogRegistry(),
      capabilities: CAPS,
      binder: fakeBinder(),
    })
    animator.start()
    const stranger = el('#stranger')

    expect(() => animator.reverseFrom(stranger)).not.toThrow()
    expect(stranger.hasAttribute(ATTR.state)).toBe(false)
  })
})

describe('Animator — a superseded run finishing late', () => {
  it('cannot report for a run that a later run in the same direction replaced', async () => {
    const pending: Array<() => void> = []
    const fresh = (): Promise<void> => new Promise<void>((resolve) => { pending.push(resolve) })
    const primitive: Primitive = {
      id: 'flipper',
      renderer: 'javascript',
      channels: ['flipper'],
      parameters: {},
      supportedTimelines: ['time'],
      supportedActivations: ['manual'],
      perfClass: 'continuous',
      reducedMotion: 'shorten',
      prepare(): EffectInstance {
        let finished = Promise.resolve()
        return {
          activate: () => { finished = fresh() },
          play: () => { finished = fresh() },
          reverse: () => { finished = fresh() },
          cancel: () => {},
          finish: () => {},
          get finished() { return finished },
          destroy: () => {},
        }
      },
    }
    const registry = new Registry()
      .registerPrimitive(primitive)
      .registerPresets([{ name: 'flip-effect', primitive: 'flipper' }])
    document.body.innerHTML = '<div data-kui="flip-effect on:manual"></div>'
    const animator = new Animator({ root: document.body, registry, capabilities: CAPS, binder: fakeBinder() })
    animator.start()
    const target = el()
    const finishes: string[] = []
    target.addEventListener(KUI_EVENT.finish, () => finishes.push('finish'))

    animator.activate(target)
    animator.reverseFrom(target)
    animator.activate(target)
    // Three runs: forward, reverse, forward again. The first run's promise is the oldest.
    expect(pending).toHaveLength(3)

    pending[0]!()
    await flush()
    expect(target.getAttribute(ATTR.state)).toBe('running')
    expect(finishes).toEqual([])

    pending[2]!()
    await flush()
    expect(target.getAttribute(ATTR.state)).toBe('finished')
    expect(finishes).toEqual(['finish'])
  })
})

/**
 * The one shape of element that no completion promise will ever report on.
 *
 * A `pin` never ends, so its instance is `continuous` and `settleWhen` deliberately declines to
 * arm a gate over it — an element that is genuinely still pinned should read `running`, and that
 * part is correct. What made it a trap is that *nothing else* wrote `status` either: `cancel()`
 * only ever set `cancelled` and tore the instances down, so a cancelled pin stayed `running`
 * forever and `activate()`'s `if (state.status === 'running') return` guard shut the element out
 * of every future activation, silently.
 *
 * Reachable from the plainest possible markup, which is why it is worth a suite of its own: a
 * deferred activation (`on:enter`, `on:click`, `on:manual`) writes `animation-play-state: paused`
 * as its gate, and that lone `animation-*` property is enough to make `installMatch` push a
 * (non-continuous) CSS instance alongside the JS one — which is what quietly kept `timed` from
 * emptying and hid this. The scroll-mechanics presets default to an *immediate* gate, so they get
 * no such companion and reach the all-continuous case straight out of the box.
 */
describe('Animator.cancel — an element whose every effect is continuous', () => {
  it('leaves a cancelled pin re-activatable instead of stuck running forever', async () => {
    const animator = build('<div data-kui="pin-section" style="height:200px"></div>')
    const target = el()
    await flush()
    // Deliberate, and the fix must not disturb it: a pin that is still pinned reports `running`,
    // because it genuinely is. Two flushes' worth of microtasks change nothing here — there is no
    // settle gate to resolve.
    expect(target.getAttribute(ATTR.state)).toBe('running')

    const events: string[] = []
    target.addEventListener(KUI_EVENT.start, () => events.push('start'))
    target.addEventListener(KUI_EVENT.cancel, () => events.push('cancel'))

    animator.cancel(target)
    await flush()
    // `finished` for the same reason a cancelled *timed* element lands there: `settleWhen` has
    // always written that attribute for a cancelled run (and suppressed the event that would claim
    // it ran to its end). A cancelled pin is not a different kind of stop, so it must not report a
    // different kind of state.
    expect(target.getAttribute(ATTR.state)).toBe('finished')

    animator.activate(target)
    await flush()
    expect(events).toEqual(['cancel', 'start'])
    expect(target.getAttribute(ATTR.state)).toBe('running')
  })
})
