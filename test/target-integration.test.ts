// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Animator } from '../src/core/animator.js'
import { ATTR } from '../src/core/attrs.js'
import { createActivationBinder } from '../src/core/activation.js'
import { Registry } from '../src/core/registry.js'
import { collectingReporter } from '../src/core/reporter.js'
import type { ScrollRoot, ScrollScheduler } from '../src/core/scroll-scheduler.js'
import type { Primitive } from '../src/core/types.js'
import { CAPS, fakeBinder } from './support/animator-harness.js'
import type { FakeBinder } from './support/animator-harness.js'
import { catalogRegistry } from './support/registry.js'

/**
 * The reconcile's own integration pass (target:-everywhere plan §4): every phase test up to this
 * one drives its module against a hand-built `AnimatorPort` double. This file is the seam where
 * those modules meet a *real* `Animator`, a real DOM, and (where the assertion needs it) a real
 * `MutationObserver` — the composed behaviour no single phase's fake port could show on its own.
 *
 * `toEqual` on an array of DOM elements is a trap here (target-group-gate.test.ts's own R-2 fix,
 * see its `expectOrder` helper): two bare, unattributed elements are structurally identical to a
 * deep-equality matcher, so any element-array comparison in this file goes through `expectOrder`
 * below, never `toEqual`.
 */
function expectOrder(actual: Element[], ...expected: Element[]): void {
  expect(actual).toHaveLength(expected.length)
  expected.forEach((el, i) => expect(actual[i]).toBe(el))
}

/** Every animator this file starts, torn down after its test even on failure — an `observe: true`
 *  animator left running would go on scanning the next test's markup otherwise (same reasoning as
 *  `animator-observe.test.ts`'s own `running` array). */
const running: Animator[] = []
afterEach(() => {
  for (const animator of running.splice(0)) animator.destroy()
  vi.unstubAllGlobals()
  document.body.innerHTML = ''
})

/** The fakeBinder-driven harness every non-`func:` test below uses: deterministic control over
 *  when a deferred gate actually fires, with no layout or IntersectionObserver polyfill needed —
 *  the same recipe `animator.test.ts`'s own `build()` uses. */
function build(html: string): { animator: Animator; binder: FakeBinder } {
  document.body.innerHTML = html
  const binder = fakeBinder()
  const animator = new Animator({
    root: document.body,
    registry: catalogRegistry(),
    capabilities: CAPS,
    binder,
  })
  running.push(animator)
  animator.start()
  return { animator, binder }
}

it('every replays the tile tween without leaving a second grid', async () => {
  document.body.innerHTML = '<img id="host" src="photo.jpg" alt="A dancer" data-kui="tween 100ms scale:0.5 split:tiles cols:2 rows:2 cascade:32ms on:enter every:2s">'
  const host = document.getElementById('host') as HTMLImageElement
  Object.defineProperties(host, { complete: { value: true }, naturalWidth: { value: 800 } })
  const notify: Array<() => void> = []
  vi.stubGlobal('IntersectionObserver', class {
    constructor(callback: IntersectionObserverCallback) {
      notify.push(() => callback([{
        target: host, isIntersecting: true, intersectionRatio: 1, time: 0,
        boundingClientRect: new DOMRect(), intersectionRect: new DOMRect(), rootBounds: null,
      }], this as unknown as IntersectionObserver))
    }
    observe() {}
    unobserve() {}
    disconnect() {}
  })
  const visible = vi.spyOn(document, 'hidden', 'get').mockReturnValue(false)
  vi.useFakeTimers()
  const animator = new Animator({ root: document.body, registry: catalogRegistry(), capabilities: CAPS })
  try {
    animator.start()
    const before = host.nextElementSibling
    const beforeCells = animator.derivedOf(host)
    expect(beforeCells).toHaveLength(4)
    for (const cell of beforeCells) {
      Object.defineProperty(cell, 'getAnimations', { value: () => [{
        animationName: 'kui-tween-to-scale',
        effect: { getComputedTiming: () => ({ endTime: 100 }) },
        finished: Promise.resolve(),
      }] })
    }
    notify.forEach((enter) => enter())
    expect(animator.stateOf(host)?.status).toBe('running')
    await vi.advanceTimersByTimeAsync(0)
    expect(animator.stateOf(host)?.status).toBe('finished')

    await vi.advanceTimersByTimeAsync(2000)
    const after = host.nextElementSibling as HTMLElement
    expect(before?.isConnected).toBe(false)
    expect(after.style.visibility).toBe('visible')
    expect(document.querySelectorAll(`[${ATTR.part}="split"]`)).toHaveLength(1)
    const cells = animator.derivedOf(host) as HTMLElement[]
    expect(cells).toHaveLength(4)
    expect(cells.every((cell) => cell.style.animationPlayState === 'running')).toBe(true)
  } finally {
    animator.destroy()
    vi.useRealTimers()
    visible.mockRestore()
  }
})

describe('split: text targets', () => {
  it('skips a group without a provider, warns once, and still installs the host group', () => {
    document.body.innerHTML = '<h2 data-kui="fade-up split:words, fade-up on:manual">One two</h2>'
    const host = document.querySelector('h2')!
    const reporter = collectingReporter()
    const { primitive, preset } = catalogRegistry().resolve('fade-up')!
    const registry = new Registry().registerPrimitive(primitive).registerPreset(preset)
    const animator = new Animator({ root: document.body, registry, capabilities: CAPS, reporter })
    running.push(animator)
    animator.start()
    animator.scan()

    expect(reporter.messages.filter((message) => message.includes('no split provider'))).toEqual([
      expect.stringContaining('split:words'),
    ])
    expect(animator.derivedOf(host)).toHaveLength(0)
    expect(host.textContent).toBe('One two')
    expect(host.children).toHaveLength(0)
    expect(host.getAttribute(ATTR.normalized)).toBe('fade-up')
  })

  it('uses the registered provider’s pieces and restores them on reset', () => {
    document.body.innerHTML = '<h2 data-kui="fade-up split:words on:manual">One two</h2>'
    const host = document.querySelector('h2')!
    const piece = document.createElement('span')
    const restore = vi.fn(() => piece.remove())
    const { primitive, preset } = catalogRegistry().resolve('fade-up')!
    const registry = new Registry().registerPrimitive(primitive).registerPreset(preset)
    registry.registerSplitProvider('words', (el) => {
      el.appendChild(piece)
      return { cells: [piece], restore }
    })
    const animator = new Animator({ root: document.body, registry, capabilities: CAPS })
    running.push(animator)
    animator.start()

    expectOrder(animator.derivedOf(host), piece)
    animator.reset(host)
    expect(restore).toHaveBeenCalledTimes(1)
    expect(piece.isConnected).toBe(false)
  })

  it.each(['reset', 'move'])('ignores delayed pieces after a host %s', (change) => {
    document.body.innerHTML = '<h2 data-kui="fade-up split:words on:manual">One two</h2>'
    const host = document.querySelector('h2')!
    const piece = document.createElement('span')
    const restore = vi.fn(() => piece.remove())
    let deliver!: (cells: Element[]) => void
    const { primitive, preset } = catalogRegistry().resolve('fade-up')!
    const registry = new Registry().registerPrimitive(primitive).registerPreset(preset)
    registry.registerSplitProvider('words', (el) => {
      el.append(piece)
      return { cells: [], restore, onReady: (ready) => { deliver = ready } }
    })
    const animator = new Animator({ root: document.body, registry, capabilities: CAPS })
    running.push(animator)
    animator.start()
    expect(animator.stateOf(host)?.status).toBe('pending')

    if (change === 'reset') {
      animator.reset(host)
      expect(restore).toHaveBeenCalledOnce()
    } else {
      const fragment = document.createDocumentFragment()
      fragment.append(host)
      expect(animator.stateOf(host)?.status).toBe('pending')
    }
    deliver([piece])
    expect(animator.derivedOf(host)).toHaveLength(0)
    expect(animator.stateOf(piece)).toBeUndefined()
    expect(piece.hasAttribute(ATTR.normalized)).toBe(false)
  })

  it('preserves graphemes, inline markup, and one accessible copy', () => {
    const { animator } = build(
      '<h2 id="host" data-kui="fade-up split:chars on:manual"><em data-kui="fade-up">é</em> 👩‍👩‍👦</h2>',
    )
    const host = document.getElementById('host')!
    const visual = host.querySelector<HTMLElement>('.kui-split-decorative')!
    const em = visual.querySelector('em')!
    animator.scan()

    expect(animator.derivedOf(host).map((piece) => piece.textContent)).toEqual(['é', '👩‍👩‍👦'])
    expect(em.querySelector('.kui-split-item')?.textContent).toBe('é')
    expect(animator.stateOf(em)).toBeUndefined()
    expect(visual.getAttribute('aria-hidden')).toBe('true')
    expect(host.querySelector('.kui-sr-only')?.textContent).toBe('é 👩‍👩‍👦')
    expect(host.children).toHaveLength(2)
    expect(visual.style.getPropertyValue('--kui-stagger')).toBe('0ms')
    expect(host.style.getPropertyValue('--kui-stagger')).toBe('')
  })

  it('isolates split timing when only the parent declares a cascade', () => {
    build('<section data-kui="cascade:90ms"><h2 data-kui="fade-up split:words on:manual">One two</h2></section>')
    const parent = document.querySelector('section')!
    const layer = parent.querySelector<HTMLElement>('.kui-split-decorative')!
    expect(parent.style.getPropertyValue('--kui-stagger')).toBe('90ms')
    expect(layer.style.getPropertyValue('--kui-stagger')).toBe('0ms')
    expect(layer.style.getPropertyValue('--kui-stagger-count')).toBe('2')
  })

  it('skips interactive descendants and empty content', () => {
    document.body.innerHTML = '<h2 data-kui="fade-up split:words"><a href="#">Link</a></h2>' +
      '<h2 data-kui="fade-up split:chars"><em>  </em></h2>'
    const hosts = [...document.querySelectorAll('h2')]
    const originals = hosts.map((host) => host.firstChild)
    const contents = hosts.map((host) => host.innerHTML)
    const reporter = collectingReporter()
    const animator = new Animator({ root: document.body, registry: catalogRegistry(), capabilities: CAPS, reporter })
    running.push(animator)
    animator.start()

    expect(reporter.messages.join()).toContain('interactive descendants')
    for (const [index, host] of hosts.entries()) {
      expect(host.firstChild).toBe(originals[index])
      expect(host.innerHTML).toBe(contents[index])
      expect(animator.derivedOf(host)).toHaveLength(0)
    }
  })

  it('keeps pieces through finish, repeat, and hover replay', async () => {
    const { animator, binder } = build('<h2 id="host" data-kui="fade-up split:words repeat:2 on:hover">One two</h2>')
    const host = document.getElementById('host')!
    const pieces = animator.derivedOf(host) as HTMLElement[]
    const reverse = vi.fn()
    expect(binder.bindings).toHaveLength(1)
    expect(binder.bindings[0]?.el).toBe(host)
    expect(pieces.map((piece) => piece.textContent)).toEqual(['One', 'two'])
    const writes = pieces.map((piece) => {
      expect(piece.style.getPropertyValue('animation-iteration-count')).toBe('2')
      Object.defineProperty(piece, 'getAnimations', { value: () => [{
        animationName: 'kui-in-up', playState: 'finished', finished: Promise.resolve(), reverse, cancel: vi.fn(),
      }] })
      return vi.spyOn(piece.style, 'setProperty')
    })

    binder.fire(host)
    await new Promise<void>((resolve) => setTimeout(resolve, 0))
    expect(animator.stateOf(host)?.status).toBe('finished')
    expectOrder(animator.derivedOf(host), ...pieces)
    writes.forEach((write) => write.mockClear())
    binder.fire(host)
    expectOrder(animator.derivedOf(host), ...pieces)
    expect(animator.stateOf(host)?.status).toBe('running')
    for (const write of writes) expect(write).toHaveBeenCalledWith('animation-name', 'none')
    expect(reverse).not.toHaveBeenCalled()

    host.setAttribute(ATTR.source, 'fade-up split:words on:hover/unhover')
    animator.process(host)
    binder.fire(host)
    binder.fireOut(host)
    for (const piece of animator.derivedOf(host)) expect(animator.stateOf(piece)?.direction).toBe('reverse')
  })

  it('cadence remounts and replays with the authored stagger', async () => {
    document.body.innerHTML = '<h2 id="host" data-kui="fade-up split:chars cascade:32ms on:enter every:6s, blur-in on:enter">ab cd</h2>'
    const host = document.getElementById('host')!
    const notify: Array<() => void> = []
    vi.stubGlobal('IntersectionObserver', class {
      // eslint-disable-next-line sonarjs/no-identical-functions -- same observer stub as the test above
      constructor(callback: IntersectionObserverCallback) {
        notify.push(() => callback([{
          target: host, isIntersecting: true, intersectionRatio: 1, time: 0,
          boundingClientRect: new DOMRect(), intersectionRect: new DOMRect(), rootBounds: null,
        }], this as unknown as IntersectionObserver))
      }
      observe() {}
      unobserve() {}
      disconnect() {}
    })
    const visible = vi.spyOn(document, 'hidden', 'get').mockReturnValue(false)
    vi.useFakeTimers()
    const animator = new Animator({ root: document.body, registry: catalogRegistry(), capabilities: CAPS })
    running.push(animator)
    try {
      animator.start()
      const before = animator.derivedOf(host)
      expect(before).toHaveLength(4)
      expect(animator.stateOf(host)?.status).toBe('ready')
      for (const piece of before) {
        Object.defineProperty(piece, 'getAnimations', { value: () => [{
          animationName: 'kui-in-up',
          effect: { getComputedTiming: () => ({ endTime: 900 }) },
          finished: Promise.resolve(),
        }] })
      }
      notify.forEach((enter) => enter())
      // The split group and the unmarked host effect both observe the same element.
      expect(animator.stateOf(host)?.status).toBe('running')
      for (const piece of before) expect(animator.stateOf(piece)?.status).toBe('running')
      await vi.advanceTimersByTimeAsync(0)
      expect(animator.stateOf(host)?.status).toBe('finished')

      await vi.advanceTimersByTimeAsync(6000)
      const after = animator.derivedOf(host) as HTMLElement[]
      expect(after).toHaveLength(4)
      expect(after[0]).not.toBe(before[0])
      expect(after.map((piece) => piece.style.getPropertyValue('--kui-i'))).toEqual(['0', '1', '2', '3'])
      expect(host.querySelector<HTMLElement>('.kui-split-decorative')!.style.getPropertyValue('--kui-stagger')).toBe('32ms')
      expect(after.every((piece) => piece.style.animationPlayState === 'running')).toBe(true)
    } finally {
      animator.destroy()
      vi.useRealTimers()
      visible.mockRestore()
    }
  })

  it('waits for every split piece to start and complete its finite track before replaying its loops', async () => {
    const visible = vi.spyOn(document, 'hidden', 'get').mockReturnValue(false)
    vi.useFakeTimers()
    const { animator } = build('<h2 id="host" data-kui="tween-from opacity:0 split:words on:manual every:2s, bob split:words repeat:infinite">One two</h2>')
    try {
      const host = document.getElementById('host')!
      const before = animator.derivedOf(host)
      expect(before).toHaveLength(2)
      const finished: Array<() => void> = []
      for (const piece of before) {
        const tracks = [{
          animationName: 'kui-tween-from-opacity',
          effect: { getComputedTiming: () => ({ endTime: 900 }) },
          finished: new Promise<void>((resolve) => { finished.push(resolve) }),
        }, {
          animationName: 'kui-bob',
          effect: { getComputedTiming: () => ({ endTime: Infinity }) },
          finished: new Promise<void>(() => {}),
        }]
        Object.defineProperty(piece, 'getAnimations', { value: () => tracks })
      }

      animator.activate(before[0]!)
      finished[0]!()
      await vi.advanceTimersByTimeAsync(2000)
      expectOrder(animator.derivedOf(host), ...before)
      expect(animator.stateOf(before[1]!)?.status).toBe('ready')

      animator.activate(before[1]!)
      await vi.advanceTimersByTimeAsync(2000)
      expectOrder(animator.derivedOf(host), ...before)

      finished[1]!()
      await vi.advanceTimersByTimeAsync(0)
      expect(animator.stateOf(host)?.status).toBe('running')
      await vi.advanceTimersByTimeAsync(2000)
      const after = animator.derivedOf(host) as HTMLElement[]
      expect(after).toHaveLength(2)
      expect(before.every((piece) => !piece.isConnected)).toBe(true)
      expect(after.every((piece) => piece.style.animationPlayState === 'running')).toBe(true)
    } finally {
      animator.destroy()
      vi.useRealTimers()
      visible.mockRestore()
    }
  })

  it('reset, recompile, and destroy restore the same authored nodes', () => {
    document.body.innerHTML = '<h2 id="host" data-kui="fade-up split:chars on:hover"> Hi <em>there</em> </h2>'
    const host = document.getElementById('host')!
    const original = [...host.childNodes]
    const binder = fakeBinder()
    const animator = new Animator({ root: document.body, registry: catalogRegistry(), capabilities: CAPS, binder })
    running.push(animator)
    animator.start()

    const assertRestored = () => {
      expect(host.childNodes).toHaveLength(original.length)
      original.forEach((node, index) => expect(host.childNodes[index]).toBe(node))
    }
    expect(animator.derivedOf(host).length).toBeGreaterThan(0)
    animator.reset(host)
    assertRestored()
    expect(binder.unbound).toBe(1)

    animator.process(host)
    host.setAttribute(ATTR.source, 'fade-up on:manual')
    animator.process(host)
    assertRestored()

    host.setAttribute(ATTR.source, 'fade-up split:words on:hover')
    animator.process(host)
    expect(animator.derivedOf(host)).toHaveLength(2)
    animator.destroy()
    assertRestored()
  })
})

describe('cascade + target: publishes the host\'s --kui-stagger-count', () => {
  it('is 5 after start(), for a 5-member cascade group', () => {
    build(
      '<ul id="host" data-kui="fade-up on:click target:li cascade:90ms">' +
        '<li></li><li></li><li></li><li></li><li></li>' +
        '</ul>',
    )
    const host = document.getElementById('host')!
    expect(host.style.getPropertyValue('--kui-stagger-count')).toBe('5')
  })
})

describe('grouped vs ungrouped target: binding count', () => {
  it('binds once, on the host, when the group reads as grouped (cascade:)', () => {
    const { binder } = build(
      '<ul id="host" data-kui="fade-up on:click target:li cascade:90ms">' +
        '<li></li><li></li><li></li>' +
        '</ul>',
    )
    const host = document.getElementById('host')!
    expect(binder.bindings).toHaveLength(1)
    expect(binder.bindings[0]?.el).toBe(host)
  })

  it('binds once per match, on each li, when the group has no grouped key', () => {
    const { binder } = build(
      '<ul id="host" data-kui="fade-up on:click target:li">' + '<li></li><li></li><li></li>' + '</ul>',
    )
    const host = document.getElementById('host')!
    const lis = Array.from(host.querySelectorAll('li'))
    expect(binder.bindings).toHaveLength(3)
    expectOrder(
      binder.bindings.map((b) => b.el),
      lis[0]!,
      lis[1]!,
      lis[2]!,
    )
  })
})

describe('reset() restores a target: host and its matches to pristine markup', () => {
  it('outerHTML matches exactly after reset', () => {
    document.body.innerHTML =
      '<ul id="host" data-kui="fade-up, blur-in target:li cascade:60ms">' + '<li></li><li></li>' + '</ul>'
    const host = document.getElementById('host')!
    const pristine = host.outerHTML

    const animator = new Animator({ root: document.body, registry: catalogRegistry(), capabilities: CAPS, binder: fakeBinder() })
    running.push(animator)
    animator.start()

    // Sanity: the install actually did something, so reset() has real work to undo.
    expect(host.getAttribute(ATTR.state)).toBe('ready')
    const li = host.querySelector('li')!
    expect(li.getAttribute(ATTR.state)).toBe('ready')

    animator.reset(host)

    expect(host.outerHTML).toBe(pristine)
  })
})

describe('a late-inserted target: match is adopted and ranked', () => {
  function stubSyncFrame(): void {
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
      cb(0)
      return 0
    })
  }
  const flushMutations = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0))

  it('gets --kui-i:3 once adopted; the three original siblings keep their own ranks', async () => {
    stubSyncFrame()
    document.body.innerHTML =
      '<ul id="host" data-kui="fade-up on:click target:li cascade:90ms">' +
      '<li></li><li></li><li></li>' +
      '</ul>'
    const animator = new Animator({
      root: document.body,
      registry: catalogRegistry(),
      capabilities: CAPS,
      binder: fakeBinder(),
      observe: true,
    })
    running.push(animator)
    animator.start()

    const host = document.getElementById('host')!
    const original = Array.from(host.querySelectorAll('li'))
    expect(original.map((li) => li.style.getPropertyValue('--kui-i'))).toEqual(['0', '1', '2'])

    const late = document.createElement('li')
    host.append(late)
    await flushMutations()

    expect(late.style.getPropertyValue('--kui-i')).toBe('3')
    expect(original.map((li) => li.style.getPropertyValue('--kui-i'))).toEqual(['0', '1', '2'])
    expect(host.style.getPropertyValue('--kui-stagger-count')).toBe('4')
  })

  // `restageAfterTreeRelease`'s own doc comment: "a host removed in the same batch has no state
  // left to restage". Removing the host itself takes its `li` matches out in the same synchronous
  // DOM operation, so `releaseTree`'s `candidates` list (the removed root plus every descendant)
  // carries both the host and its former matches — by the time the former-host lookup runs, the
  // host's own `release()` (earlier in that same `candidates` pass) has already dropped its
  // `InstanceState`, so `restageAfterTreeRelease` must skip it rather than restage a dead host.
  it('removing an entire target: host subtree at once does not throw restaging a released host', async () => {
    stubSyncFrame()
    document.body.innerHTML = '<div id="wrap"><ul id="host" data-kui="fade-up target:li cascade:90ms"><li></li><li></li></ul></div>'
    const animator = new Animator({
      root: document.body,
      registry: catalogRegistry(),
      capabilities: CAPS,
      binder: fakeBinder(),
      observe: true,
    })
    running.push(animator)
    animator.start()

    const host = document.getElementById('host')!
    expect(animator.derivedOf(host)).toHaveLength(2)

    host.remove()
    await expect(flushMutations()).resolves.toBeUndefined()
  })

  // The other half of the same function: a match removed on its own, host untouched, restages the
  // surviving host (`restageTargets`/`syncAggregate` both actually run, unlike the skip branch
  // above) — `--kui-stagger-count` drops from 3 to 2 once only two matches are left to rank.
  it('removing one match (host untouched) restages the surviving host', async () => {
    stubSyncFrame()
    document.body.innerHTML =
      '<ul id="host" data-kui="fade-up target:li cascade:90ms"><li></li><li></li><li></li></ul>'
    const animator = new Animator({
      root: document.body,
      registry: catalogRegistry(),
      capabilities: CAPS,
      binder: fakeBinder(),
      observe: true,
    })
    running.push(animator)
    animator.start()

    const host = document.getElementById('host')!
    expect(host.style.getPropertyValue('--kui-stagger-count')).toBe('3')

    host.querySelector('li')!.remove()
    await flushMutations()

    expect(host.style.getPropertyValue('--kui-stagger-count')).toBe('2')
    expect(animator.derivedOf(host)).toHaveLength(2)
  })
})

describe('hostOf() is derivedOf()\'s inverse', () => {
  it('names the host for one of its matches, and undefined for an unrelated element', () => {
    const { animator } = build('<ul id="host" data-kui="fade-up on:click target:li"><li></li></ul><p id="other"></p>')
    const host = document.getElementById('host')!
    const li = host.querySelector('li')!
    const other = document.getElementById('other')!

    expect(animator.hostOf(li)).toBe(host)
    expect(animator.hostOf(other)).toBeUndefined()
    expect(animator.hostOf(host)).toBeUndefined()
  })
})

// `activate()`/`reverseFrom()`/`cancel()` each do their own element first, then fan out to
// `derivedOf(el)` — see their own doc comments. A host whose whole authored value is `target:`ed
// away (no own, untargeted segment) is a zero-instance aggregate (`installAggregate`): calling any
// of the three directly on *that* host exercises both halves in one call — the host's own early
// return (`activateOne`'s `state.aggregate` guard) and the fan-out loop reaching real matches.
describe('activate()/reverseFrom()/cancel() on an aggregate host fan out to its derived matches', () => {
  function setup() {
    const { animator } = build(
      '<ul id="host" data-kui="fade-up on:click target:li"><li></li><li></li></ul>',
    )
    const host = document.getElementById('host')!
    const matches = animator.derivedOf(host)
    return { animator, host, matches }
  }

  it('activate() starts every match, and the aggregate host follows them via syncAggregate', () => {
    const { animator, host, matches } = setup()
    expect(matches).toHaveLength(2)
    expect(animator.stateOf(host)!.status).toBe('ready')

    animator.activate(host)

    for (const match of matches) expect(animator.stateOf(match)!.status).toBe('running')
    // The aggregate host has no instances of its own to run — `installAggregate` never gives it
    // any — so `activate()`'s own `activateOne(host)` call takes `activateOne`'s `state.aggregate`
    // guard and returns having written nothing; the host reaches `running` only secondhand, through
    // `syncAggregate` reacting to its matches' own `kui:start`.
    expect(animator.stateOf(host)!.status).toBe('running')
  })

  it('reverseFrom() reverses every match that has already started', () => {
    const { animator, host, matches } = setup()
    animator.activate(host)

    animator.reverseFrom(host)

    for (const match of matches) expect(animator.stateOf(match)!.direction).toBe('reverse')
  })

  it('cancel() stops every running match and dispatches kui:cancel on each one', () => {
    const { animator, host, matches } = setup()
    animator.activate(host)
    const cancelled: Element[] = []
    for (const match of matches) match.addEventListener('kui:cancel', () => cancelled.push(match))

    animator.cancel(host)

    expect(cancelled).toEqual(matches)
  })
})

// 3b's own rule: a `target:` group whose effective stagger keys are grouped (`cascade:` here) gets
// one activation binding on the host instead of each member binding its own — `activateGroup`/
// `deactivateGroup` (group-gate.ts) fan out through `port.activateOne`/`port.deactivateOne`.
// `group-gate.test.ts` already drives those two functions against a hand-built port double; this
// is the seam that proves the real `Animator`'s own port closures are what a real binding reaches.
describe('a grouped target: group binds one gate on the host and fans out through the real port', () => {
  it('activates and deactivates every member when the host\'s one binding fires', () => {
    const { animator, binder } = build(
      '<ul id="host" data-kui="fade-up on:pointerenter/pointerleave target:li cascade:90ms">' +
        '<li></li><li></li></ul>',
    )
    const host = document.getElementById('host')!
    const matches = animator.derivedOf(host)
    expect(matches).toHaveLength(2)
    // One binding on the host, not one per member — `groupGateOwner` named it the gate owner.
    expect(binder.bindings.map((b) => b.el)).toEqual([host])

    binder.fire(host)
    for (const match of matches) expect(animator.stateOf(match)!.status).toBe('running')

    binder.fireOut(host)
    for (const match of matches) expect(animator.stateOf(match)!.direction).toBe('reverse')
  })
})

describe('install order: the host\'s data-kui-state is stamped after its matches\' animation-name', () => {
  it('records the host\'s data-kui-state mutation after a match\'s style mutation', () => {
    document.body.innerHTML =
      '<ul id="host" data-kui="fade-up on:click target:li cascade:90ms">' + '<li></li><li></li>' + '</ul>'
    const host = document.getElementById('host')!

    const observer = new MutationObserver(() => {})
    observer.observe(document.body, { subtree: true, attributes: true, attributeFilter: ['style', ATTR.state] })

    const animator = new Animator({ root: document.body, registry: catalogRegistry(), capabilities: CAPS, binder: fakeBinder() })
    running.push(animator)
    animator.start()

    const records = observer.takeRecords()
    const matchStyleIndex = records.findIndex(
      (r) => r.type === 'attributes' && r.attributeName === 'style' && r.target !== host,
    )
    const hostStateIndex = records.findIndex(
      (r) => r.type === 'attributes' && r.attributeName === ATTR.state && r.target === host,
    )
    expect(matchStyleIndex).toBeGreaterThanOrEqual(0)
    expect(hostStateIndex).toBeGreaterThanOrEqual(0)
    expect(hostStateIndex).toBeGreaterThan(matchStyleIndex)
  })
})

describe('multi-group claims compile to one union install', () => {
  it('a match claimed by two target: groups installs once, carrying both effects', () => {
    // Two DIFFERENT selectors, deliberately overlapping on one element (`.item.featured`) — not
    // the same selector authored twice. Two `target:` groups sharing one selector compile down to
    // a single group at compile time (`compile.ts` keys groups by selector+scope), so that would
    // only ever exercise install.ts's ordinary single-group path. Only two distinct selectors that
    // both resolve to the same live element make `claimMatches` join a second claim onto an
    // already-claimed match (`claimMatch`'s `existing` branch) and force `installedTargetFor` into
    // its real `compileUnion` path, instead of the `targets.length === 1` shortcut.
    const { animator } = build(
      '<div id="host" data-kui="fade-up target:.item, blur-in target:.featured">' +
        '<p class="item featured"></p></div>',
    )
    const host = document.getElementById('host')!
    const item = host.querySelector('.item')!

    // One derived install, not two competing ones — the D-D collision rule's union path, not a
    // last-write-wins race between the two groups that both claimed the same element.
    expectOrder(animator.derivedOf(host), item)
    const normalized = item.getAttribute(ATTR.normalized) ?? ''
    expect(normalized.split(' ')).toEqual(expect.arrayContaining(['fade-up', 'blur-in']))
  })

  it('reports a composition refusal from overlapping groups once across host replay', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      const { animator } = build(
        '<div id="host" data-kui="fade-up target:.item, slide-left target:.featured">' +
          '<p class="item featured"></p><p class="item featured"></p></div>',
      )
      const host = document.getElementById('host')!
      animator.replay(host)

      expect(warn).toHaveBeenCalledWith(expect.stringContaining(
        '[kuinetic] div#host: cannot compose: "fade-up" and "slide-left"',
      ), host)
      expect(warn.mock.calls.filter(([message]) => String(message).includes('cannot compose:'))).toHaveLength(1)
    } finally {
      warn.mockRestore()
    }
  })
})

describe('data-kui-unmatched', () => {
  it('names an unmatched target: selector alongside a healthy own group', () => {
    build('<div id="host" data-kui="fade-up, pop target:.nonexistent"></div>')
    const host = document.getElementById('host')!

    // The host's own (untargeted) group still installs normally...
    expect(host.getAttribute(ATTR.state)).toBe('ready')
    // ...and the failed group is named, not silently dropped.
    expect(host.getAttribute(ATTR.unmatched)).toBe('.nonexistent')
  })
})

describe('func: fires once for a host with derived target: matches', () => {
  interface FakePrimitiveDeps {
    supportedActivations: readonly string[]
  }

  function fakeCssPrimitive({ supportedActivations }: FakePrimitiveDeps): Primitive {
    return {
      id: 'fake-css',
      renderer: 'css-keyframes',
      channels: ['opacity'],
      parameters: {},
      supportedTimelines: ['time'],
      supportedActivations: supportedActivations as Primitive['supportedActivations'],
      perfClass: 'compositor',
      reducedMotion: 'shorten',
    }
  }

  const idleScheduler: ScrollScheduler = {
    subscribe: () => () => {},
    invalidate: () => {},
    rootCount: () => 0,
    destroy: () => {},
  }

  const fakeRoot: ScrollRoot = {
    key: 'fake',
    metrics: () => ({
      scrollTop: 0,
      scrollLeft: 0,
      viewportWidth: 800,
      viewportHeight: 600,
      viewportTop: 0,
      viewportLeft: 0,
    }),
    onScroll: () => () => {},
    onResize: () => () => {},
  }

  const tick = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0))

  it('is not also invoked by a derived match\'s finish bubbling up to the host', async () => {
    const onReveal = vi.fn()
    vi.stubGlobal('onReveal', onReveal)
    const registry = new Registry()
      .registerPrimitive(fakeCssPrimitive({ supportedActivations: ['load', 'enter', 'click', 'manual'] }))
      .registerPresets([{ name: 'fake-fade', primitive: 'fake-css' }])

    document.body.innerHTML =
      '<div id="group" data-kui="fake-fade func:onReveal, fake-fade target:.child" data-kui-on="load">' +
      '<div class="child"></div><div class="child"></div>' +
      '</div>'
    const animator = new Animator({
      root: document.body,
      registry,
      capabilities: CAPS,
      binder: createActivationBinder({ createObserver: undefined }),
      scheduler: idleScheduler,
      rootResolver: () => fakeRoot,
    })
    running.push(animator)
    animator.start()
    await tick()

    // Two derived matches finish too (same `fake-fade`, real DOM descendants of the host), and
    // `kui:finish` bubbles — without callback.ts's `event.target !== el` guard this would have
    // fired three times, once for the host and once per bubbled child.
    expect(onReveal).toHaveBeenCalledOnce()
    expect((onReveal.mock.calls[0]![0] as Event).target).toBe(document.getElementById('group'))
  })
})

describe('a class-free trigger:click flip card gets its faces and an injected control (R-7)', () => {
  it('stamps front/back parts and injects a wired .kui-flip-control button', () => {
    build(
      '<div id="card" data-kui="flip-card trigger:click">' +
        '<div class="a">Front</div><div class="b">Back</div>' +
        '</div>',
    )
    const card = document.getElementById('card')!

    const front = card.querySelector('.a')!
    const back = card.querySelector('.b')!
    expect(front.getAttribute(ATTR.part)).toBe('front')
    expect(back.getAttribute(ATTR.part)).toBe('back')

    const control = card.querySelector(':scope > button.kui-flip-control')
    expect(control).not.toBeNull()
    expect(control!.getAttribute('aria-pressed')).toBe('false')
    expect(control!.getAttribute(ATTR.part)).toBe('control injected')
    expect(control!.textContent).toBe('Flip card')
  })
})

it('keeps c01 idle until hover and never replays it on cadence', async () => {
  document.body.innerHTML = '<p id="c01" data-kui="tween-from y:-1em opacity:0 600ms split:chars cascade:30ms on:hover every:3s">Hi</p>'
  const host = document.getElementById('c01')!
  const reporter = collectingReporter()
  const starts = vi.fn()
  host.addEventListener('kui:start', starts)
  const visible = vi.spyOn(document, 'hidden', 'get').mockReturnValue(false)
  vi.useFakeTimers()
  const animator = new Animator({ root: document.body, registry: catalogRegistry(), capabilities: CAPS, reporter })
  try {
    animator.start()
    const before = animator.derivedOf(host)
    await vi.advanceTimersByTimeAsync(9000)
    expect(starts).not.toHaveBeenCalled()
    expect(before.every((piece) => animator.stateOf(piece)?.status === 'ready')).toBe(true)
    host.dispatchEvent(new Event('pointerenter'))
    expect(starts).toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(0)
    expect(animator.stateOf(host)?.status).toBe('finished')
    const count = starts.mock.calls.length
    await vi.advanceTimersByTimeAsync(9000)
    expect(starts).toHaveBeenCalledTimes(count)
    expectOrder(animator.derivedOf(host), ...before)
    expect(reporter.messages.join(' ')).toContain('every: cannot replay a DOM-event trigger')
  } finally {
    animator.destroy()
    vi.useRealTimers()
    visible.mockRestore()
  }
})

it('does not start late tiles even on a cadence tick, and arms enter only after offscreen load', async () => {
  document.body.innerHTML = '<img id="late" alt="Late dancer" data-kui="tween 100ms scale:0.5 split:tiles cols:2 rows:2 on:enter every:2s">'
  const host = document.querySelector<HTMLImageElement>('#late')!
  const notify: Array<(isIntersecting: boolean) => void> = []
  vi.stubGlobal('IntersectionObserver', class {
    constructor(callback: IntersectionObserverCallback) {
      notify.push((isIntersecting) => callback([{
        target: host, isIntersecting, intersectionRatio: Number(isIntersecting), time: 0,
        boundingClientRect: new DOMRect(), intersectionRect: new DOMRect(), rootBounds: null,
      }], this as unknown as IntersectionObserver))
    }
    observe() {}
    unobserve() {}
    disconnect() {}
  })
  const starts: EventTarget[] = []
  const onStart = (event: Event) => { if (event.target) starts.push(event.target) }
  document.body.addEventListener('kui:start', onStart)
  const visible = vi.spyOn(document, 'hidden', 'get').mockReturnValue(false)
  vi.useFakeTimers()
  const animator = new Animator({ root: document.body, registry: catalogRegistry(), capabilities: CAPS })
  try {
    animator.start()
    expect(notify).toHaveLength(1) // Cadence only. There is no activation observer yet.
    notify[0]!(true)
    await vi.advanceTimersByTimeAsync(6000)
    expect(starts).toEqual([])
    expect(animator.derivedOf(host)).toHaveLength(0)
    notify[0]!(false)
    host.src = 'photo.jpg'
    host.dispatchEvent(new Event('load'))
    expect(notify).toHaveLength(2)
    notify[1]!(false)
    expect(animator.derivedOf(host)).toHaveLength(4)
    expect(starts).toEqual([])
    notify[1]!(true)
    expect(starts.filter((target) => target !== host)).toHaveLength(4)
  } finally {
    animator.destroy()
    vi.useRealTimers()
    visible.mockRestore()
    document.body.removeEventListener('kui:start', onStart)
  }
})

it('starts a late tile on:load immediately without delaying an unrelated host track', () => {
  const { animator } = build('<img id="late" alt="Late dancer" data-kui="blur-in on:load, tween scale:0.5 split:tiles cols:2 rows:2 on:load">')
  const host = document.querySelector<HTMLImageElement>('#late')!
  expect(animator.stateOf(host)?.status).toBe('running')
  expect(animator.derivedOf(host)).toHaveLength(0)
  const starts = vi.fn((event: Event) => {
    expect((event.target as Element).parentElement?.style.visibility).toBe('visible')
  })
  const stage = host.nextElementSibling!
  stage.addEventListener('kui:start', starts)
  host.src = 'photo.jpg'
  host.dispatchEvent(new Event('load'))
  expect(starts).toHaveBeenCalledTimes(4)
  expect(animator.derivedOf(host)).toHaveLength(4)
})

it.each([
  ['tween rotate:20deg', 'tween opacity:0.5', 'both, both'],
  ['tween-from rotate:-160deg', 'tween rotate:10deg at:after', 'both, forwards'],
])('uses one split layer and one gate with per-step gaps (%s)', (first, second, fill) => {
  const { animator, binder } = build(`<h2 id="pieces" data-kui="${first} split:chars cascade:110ms on:manual, ${second} split:chars cascade:180ms">ABC</h2>`)
  const host = document.getElementById('pieces')!
  const pieces = animator.derivedOf(host) as HTMLElement[]
  expect(host.querySelectorAll('.kui-split-decorative')).toHaveLength(1)
  expect(binder.bindings).toHaveLength(1)
  expect(binder.bindings[0]!.el).toBe(host)
  expect(pieces).toHaveLength(3)
  const delays = pieces.map((piece) => {
    const steps = [...piece.style.animationDelay.matchAll(/var\(--kui-i, 0\) \* \((\d+)ms\)/g)]
    const rank = Number(piece.style.getPropertyValue('--kui-i'))
    expect(piece.style.animationFillMode).toBe(fill)
    return steps.map(([, step]) => rank * Number(step))
  })
  expect(delays).toEqual([[0, 0], [110, 180], [220, 360]])
  binder.fire(host)
  expect(pieces.every((piece) => animator.stateOf(piece)?.status === 'running')).toBe(true)
})
