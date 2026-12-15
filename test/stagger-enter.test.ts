// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { createActivationBinder } from '../src/core/activation.js'
import { Animator } from '../src/core/animator.js'
import { parentStaggerDelayMs } from '../src/core/stagger.js'
import { CAPS } from './support/animator-harness.js'
import { catalogRegistry } from './support/registry.js'

let animator: Animator | undefined
afterEach(() => {
  animator?.destroy()
  document.body.replaceChildren()
})

function setup(source: string, prepare?: (item: (id: string) => HTMLElement) => void) {
  document.body.innerHTML = source
  const item = (id: string): HTMLElement => document.getElementById(id)!
  prepare?.(item)
  let deliver!: IntersectionObserverCallback
  const observer = { observe: vi.fn(), unobserve: vi.fn(), disconnect: vi.fn() } as unknown as IntersectionObserver
  const inits: IntersectionObserverInit[] = []
  const binder = createActivationBinder({
    createObserver(callback, init) {
      deliver = callback
      inits.push(init)
      return observer
    },
  })
  animator = new Animator({ root: document.body, registry: catalogRegistry(), capabilities: CAPS, binder })
  animator.start()
  const notify = (...states: [string, boolean][]): void => {
    deliver(states.map(([id, isIntersecting]) => ({ target: item(id), isIntersecting })) as unknown as IntersectionObserverEntry[], observer)
  }
  const stagger = (id: string): string => item(id).style.getPropertyValue('--kui-enter-offset')
  return { item, notify, stagger, inits }
}

it('compacts the arriving siblings, keeps their order, and restarts the rank for the next batch', () => {
  const { item, notify, stagger } = setup(`
    <section data-kui="cascade:80ms order:end">
      <div id="a" data-kui="fade-up"></div>
      <div id="b" data-kui="fade-up"></div>
      <div id="c" data-kui="fade-up"></div>
      <div id="d" data-kui="fade-up"></div>
    </section>`)
  const observedDelay = vi.fn(() => parentStaggerDelayMs(item('a'), window))
  item('a').addEventListener('kui:start', observedDelay)

  notify(['a', true], ['b', false], ['c', true], ['a', true])
  expect(stagger('a')).toBe('calc(0ms + 1 * (80ms))')
  expect(stagger('c')).toBe('calc(0ms + 0 * (80ms))')
  expect(stagger('b')).toBe('')
  expect(observedDelay).toHaveBeenCalledOnce()
  expect(observedDelay.mock.results[0]?.value).toBe(80)

  notify(['b', true])
  expect(stagger('b')).toBe('calc(0ms + 0 * (80ms))')
  expect(item('b').style.getPropertyValue('--kui-i')).toBe('2')
  expect(item('a').style.animationDelay).toContain('var(--kui-enter-offset, var(--kui-stagger-offset')

  animator!.reset(item('a'))
  notify(['a', true])
  expect(stagger('a')).toBe('')
  expect(observedDelay).toHaveBeenCalledOnce()
})

it('drops the compacted entrance delay before hover replay and restores authored offsets on teardown', async () => {
  const { item, notify, stagger } = setup(`
    <ul data-kui="cascade:150ms">
      <li id="a" data-kui="fade-up on:enter-hover"></li>
      <li id="b" data-kui="fade-up on:enter-hover"></li>
      <li id="c" data-kui="fade-up on:enter-hover" style="--kui-enter-offset: 10ms"></li>
    </ul>`)
  const target = item('c')
  target.getAnimations = () => [{ animationName: 'kui-in-up', finished: Promise.resolve() }] as unknown as Animation[]
  const finished = new Promise<void>((resolve) => target.addEventListener('kui:finish', () => resolve(), { once: true }))
  const delays = vi.fn(() => [stagger('c'), parentStaggerDelayMs(target, window)])
  target.addEventListener('kui:start', delays)

  notify(['a', true], ['c', true])
  await finished
  expect(delays.mock.results[0]?.value).toEqual(['calc(0ms + 1 * (150ms))', 150])
  target.dispatchEvent(new Event('pointerenter'))
  expect(delays.mock.results[1]?.value).toEqual(['0ms', 0])

  animator!.destroy()
  animator = undefined
  expect(stagger('c')).toBe('10ms')
  expect(target.style.getPropertyValue('--kui-enter-offset-ms')).toBe('')
})

it('uses the spread budget only for arrivals from the same group', () => {
  const { item, notify, stagger } = setup(`
    <section data-kui="spread:200ms">
      <div id="a" data-kui="fade-up"></div>
      <div id="b" data-kui="fade-up"></div>
      <div id="c" data-kui="fade-up"></div>
    </section>
    <section data-kui="cascade:80ms">
      <div id="d" data-kui="fade-up"></div>
      <div id="e" data-kui="fade-up"></div>
    </section>
    <section data-kui="order:end">
      <div id="f" data-kui="fade-up"></div>
      <div id="g" data-kui="fade-up"></div>
    </section>
    <div id="solo" data-kui="fade-up"></div>`)
  notify(['a', true], ['c', true], ['d', true], ['e', true], ['f', true], ['solo', true])
  expect(stagger('a')).toBe('calc(0ms + 0 * (calc((200ms) / 1)))')
  expect(stagger('c')).toBe('calc(0ms + 1 * (calc((200ms) / 1)))')
  expect(parentStaggerDelayMs(item('c'), window)).toBe(200)
  expect(stagger('d')).toBe('')
  expect(stagger('e')).toBe('')
  expect(stagger('f')).toBe('')
  expect(stagger('solo')).toBe('')

  notify(['b', true])
  expect(stagger('b')).toBe('calc(0ms + 0 * (0ms))')
})

it('eases compacted viewport starts and clears the temporary offsets on teardown', () => {
  const { item, notify, stagger } = setup(`
    <style id="fixture-style">.fixture { --kui-stagger-offset: 15ms !important; }</style>
    <section data-kui="spread:600ms stagger-ease:ease-in order:end">
      <div id="a" data-kui="fade-up"></div>
      <div id="b" data-kui="fade-up"></div>
      <div id="c" data-kui="fade-up"></div>
      <div id="d" data-kui="fade-up"></div>
    </section>`, (get) => {
    // jsdom's inline CSSStyleDeclaration discards custom-property priorities. Its rule
    // CSSStyleDeclaration keeps them, so use one as the element's declaration for this fixture.
    const rule = (get('fixture-style') as HTMLStyleElement).sheet!.cssRules[0] as CSSStyleRule
    expect(rule.style.getPropertyPriority('--kui-stagger-offset')).toBe('important')
    Object.defineProperty(get('c'), 'style', { value: rule.style })
  })
  notify(['a', true], ['b', false], ['c', true], ['d', true])
  expect(parentStaggerDelayMs(item('d'), window)).toBe(0)
  expect(parentStaggerDelayMs(item('c'), window)).toBeCloseTo(189.214, 2)
  expect(parentStaggerDelayMs(item('a'), window)).toBe(600)
  expect(stagger('b')).toBe('')
  expect(item('c').style.getPropertyValue('--kui-i')).toBe('1')

  notify(['b', true])
  expect(parentStaggerDelayMs(item('b'), window)).toBe(0)

  animator!.destroy()
  expect(stagger('c')).toBe('')
  expect(item('c').style.getPropertyValue('--kui-stagger-offset')).toBe('15ms')
  expect(item('c').style.getPropertyPriority('--kui-stagger-offset')).toBe('important')
  expect(item('a').style.getPropertyValue('--kui-stagger-offset')).toBe('')
})

it('gives a grouped target its scoped observation margin', () => {
  const { item, notify, inits } = setup(`
    <section id="host" data-kui="fade-up target:.card cascade:80ms root-margin:-40px">
      <div id="card" class="card"></div>
    </section>`)
  expect(inits).toEqual([{ threshold: 0, rootMargin: '-40px' }])
  expect(item('card').dataset.kuiState).toBe('ready')
  notify(['host', true])
  expect(item('card').dataset.kuiState).toBe('running')
})

it('preserves the enclosing cascade offset when only part of a nested group enters', () => {
  const { notify, stagger } = setup(`
    <section data-kui="cascade:40ms">
      <div data-kui="fade-up on:manual"></div>
      <section data-kui="fade-up on:manual cascade:80ms">
        <div id="a" data-kui="fade-up"></div>
        <div id="b" data-kui="fade-up"></div>
        <div id="c" data-kui="fade-up"></div>
      </section>
    </section>`)
  notify(['b', true], ['c', true])
  const enclosing = 'calc(0ms + 1 * var(--kui-stagger-step-0))'
  expect(stagger('b')).toBe(`calc(${enclosing} + 0 * (80ms))`)
  expect(stagger('c')).toBe(`calc(${enclosing} + 1 * (80ms))`)
})

it('disregards a group declaration removed while its entrance is still waiting', () => {
  const { item, notify, stagger } = setup(`
    <section id="group" data-kui="cascade:80ms">
      <div id="a" data-kui="fade-up"></div>
      <div id="b" data-kui="fade-up"></div>
    </section>`)
  item('group').removeAttribute('data-kui')
  notify(['b', true])
  expect(item('b').dataset.kuiState).toBe('running')
  expect(stagger('b')).toBe('')
})
