// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ATTR } from '../src/core/attrs.js'
import { indexStaggerGroup, parentStaggerDelayMs, releaseStagger } from '../src/core/stagger.js'

/**
 * The JS half of a stagger's timing.
 *
 * `--kui-stagger` can hold a `calc()` (`spread:` divides the budget by the largest rank), and an
 * unregistered `calc()` stays an unevaluated string in `getComputedStyle`, which
 * `toMilliseconds` reads as 0. `--kui-stagger-time` carries the same `var()` chain the compiled
 * `animation-delay` spends, registered as a `<time>` in `base.css`, so a browser resolves it and
 * the JS path reads the real delay. These cover both branches of that read.
 */

function group(source: string, count = 3): HTMLElement {
  const ul = document.createElement('ul')
  ul.setAttribute(ATTR.source, source)
  for (let index = 0; index < count; index++) {
    const li = document.createElement('li')
    li.setAttribute(ATTR.source, 'fade-up')
    ul.append(li)
  }
  return ul
}

/** A `getComputedStyle` returning `value` for the stagger time and the real style for everything else. */
function stubStaggerTime(value: string): void {
  const real = window.getComputedStyle.bind(window)
  vi.spyOn(window, 'getComputedStyle').mockImplementation((el: Element, pseudo?: string | null) => {
    const actual = real(el, pseudo)
    return {
      getPropertyValue: (name: string) =>
        name === '--kui-stagger-time' ? value : actual.getPropertyValue(name),
    } as CSSStyleDeclaration
  })
}

afterEach(() => {
  vi.restoreAllMocks()
  document.body.replaceChildren()
})

describe('parentStaggerDelayMs reads the CSS-resolved stagger time', () => {
  it('falls back to rank x literal step when the computed value is unavailable', () => {
    const ul = group('cascade:90ms')
    indexStaggerGroup(ul)
    // jsdom has no @property support: the inline chain is not a parseable time.
    expect(parentStaggerDelayMs(ul.children[2]!, window)).toBe(180)
  })

  it('prefers the computed --kui-stagger-time over the literal step', () => {
    const ul = group('cascade:90ms')
    indexStaggerGroup(ul)
    stubStaggerTime('250ms')
    expect(parentStaggerDelayMs(ul.children[2]!, window)).toBe(250)
  })

  it('resolves an eased spread written as calc()', () => {
    const ul = group('spread:calc(600ms) stagger-ease:ease-in')
    indexStaggerGroup(ul)
    // The literal path reads the calc() as 0 and stages every eased offset at 0ms.
    expect(parentStaggerDelayMs(ul.children[1]!, window)).toBe(0)
    stubStaggerTime('0.2s')
    expect(parentStaggerDelayMs(ul.children[1]!, window)).toBe(200)
  })

  it('treats a registered initial 0s as absent when nothing wrote the property', () => {
    const ul = group('cascade:90ms')
    indexStaggerGroup(ul)
    const member = ul.children[2] as HTMLElement
    member.style.removeProperty('--kui-stagger-time')
    stubStaggerTime('0s')
    expect(parentStaggerDelayMs(member, window)).toBe(180)
  })

  it('writes the CSS delay chain onto members and gives it back on release', () => {
    const ul = group('cascade:90ms')
    indexStaggerGroup(ul)
    const member = ul.children[0] as HTMLElement
    expect(member.style.getPropertyValue('--kui-stagger-time')).toContain('var(--kui-enter-offset')
    releaseStagger(ul)
    expect(member.getAttribute('style')).toBeNull()
  })
})
