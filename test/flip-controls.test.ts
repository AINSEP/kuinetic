// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Animator } from '../src/core/animator.js'
import { collectingReporter } from '../src/core/reporter.js'
import { build, CAPS, fakeRoot, idleScheduler } from './support/js-effect-harness.js'
import { catalogRegistry } from './support/registry.js'

const button = (selector: string): HTMLButtonElement => document.querySelector<HTMLButtonElement>(selector)!
const item = (selector: string): HTMLElement => document.querySelector<HTMLElement>(selector)!
const order = (): string[] => [...item('#items').children].map((child) => child.id)

afterEach(() => vi.restoreAllMocks())

describe('managed FLIP controls', () => {
  it('filters direct children and restores its visibility and pressed state', () => {
    const animator = build(`
      <nav>
        <button id="all" value="" aria-pressed="true">All</button>
        <button id="red" value="red"><span>Red</span></button>
        <button id="disabled" value="blue" disabled>Disabled</button>
      </nav>
      <div id="items" data-kui="flip-filter controls:'nav button' by:data-color">
        <i id="r" data-color="red">a</i>
        <i id="b" data-color="blue">b</i>
        <i id="authored" data-color="blue" hidden>c</i>
        <i id="findable" data-color="blue" hidden="until-found">findable</i>
        <i id="detached" data-color="blue">d</i>
      </div>`).start()
    item('#red span').click()
    expect(item('#r').hidden).toBe(false)
    expect(item('#b').hidden).toBe(true)
    expect(item('#b').hasAttribute('data-kui-filtered')).toBe(true)
    expect(item('#authored').hasAttribute('data-kui-filtered')).toBe(false)
    expect(item('#findable').getAttribute('hidden')).toBe('')
    expect(item('#findable').hasAttribute('data-kui-filtered')).toBe(true)
    expect(button('#red').getAttribute('aria-pressed')).toBe('true')
    button('#disabled').dispatchEvent(new MouseEvent('click', { bubbles: true }))
    expect(item('#b').hidden).toBe(true)
    expect(button('#all').getAttribute('aria-pressed')).toBe('false')

    const detached = item('#detached')
    detached.remove()
    item('#red span').click()
    expect(detached.hidden).toBe(false)
    expect(detached.hasAttribute('data-kui-filtered')).toBe(false)
    button('#all').click()
    expect(item('#b').hidden).toBe(false)
    expect(item('#b').hasAttribute('data-kui-filtered')).toBe(false)
    expect(item('#findable').getAttribute('hidden')).toBe('until-found')
    expect(item('#authored').hidden).toBe(true)

    button('#red').click()
    animator.destroy()
    expect(item('#b').hidden).toBe(false)
    expect(item('#b').hasAttribute('data-kui-filtered')).toBe(false)
    expect(item('#findable').getAttribute('hidden')).toBe('until-found')
    expect(item('#authored').hidden).toBe(true)
    expect(button('#all').getAttribute('aria-pressed')).toBe('true')
    expect(button('#red').hasAttribute('aria-pressed')).toBe(false)
    button('#red').click()
    expect(item('#b').hidden).toBe(false)
  })

  it('sorts numeric keys in both directions and keeps ties and missing keys stable', () => {
    const animator = build(`
      <nav>
        <button id="asc" value="asc">Ascending</button>
        <button id="desc" value="desc">Descending</button>
        <button id="ignored" value="other">Ignored</button>
        <button id="no-value">No value</button>
        <span id="not-button" value="desc">Not a button</span>
      </nav>
      <div id="items" data-kui="flip-sort controls:'nav > *' by:data-size">
        <i id="large" data-size="10"></i><i id="blank" data-size=" "></i>
        <i id="small" data-size="2"></i><i id="tie" data-size="2"></i>
        <i id="non-number" data-size="large"></i><i id="missing"></i>
      </div>`).start()
    button('#asc').click()
    const ascending = ['small', 'tie', 'large', 'blank', 'non-number', 'missing']
    expect(order()).toEqual(ascending)
    button('#asc').click()
    button('#ignored').click()
    button('#no-value').click()
    item('#not-button').click()
    expect(order()).toEqual(ascending)
    button('#desc').click()
    expect(order()).toEqual(['large', 'small', 'tie', 'blank', 'non-number', 'missing'])
    animator.destroy()
  })

  it('shuffles on repeated presses and supports filter buttons beside the shuffle button', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.99)
    const animator = build(`
      <nav><button id="shuffle">Shuffle</button><button id="red" value="red">Red</button></nav>
      <div id="items" data-kui="flip-shuffle controls:'nav button' by:data-color">
        <i id="a" data-color="red"></i><i id="b" data-color="blue"></i><i id="c" data-color="red"></i>
      </div>`).start()
    button('#shuffle').click()
    expect(order()).toEqual(['b', 'c', 'a'])
    button('#red').click()
    expect(item('#b').hidden).toBe(true)
    button('#shuffle').click()
    expect(order()).toEqual(['c', 'a', 'b'])
    expect(item('#b').hidden).toBe(true)
    expect(button('#shuffle').hasAttribute('aria-pressed')).toBe(false)
    animator.destroy()
  })

  it('continues to shuffle under reduced motion', () => {
    document.body.innerHTML = `
      <button id="go">Shuffle</button><button id="red" value="red">Red</button>
      <div id="items" data-kui="flip-shuffle controls:'button'">
        <i id="a"></i><i id="b"></i>
      </div>`
    const animator = new Animator({
      root: document.body, registry: catalogRegistry(), capabilities: { ...CAPS, reducedMotion: true },
      scheduler: idleScheduler, rootResolver: () => fakeRoot,
    }).start()
    button('#red').click()
    expect(order()).toEqual(['a', 'b'])
    button('#go').click()
    expect(order()).toEqual(['b', 'a'])
    animator.destroy()
  })

  it('warns for missing keys and invalid controls while plain FLIP remains observer-driven', () => {
    const reporter = collectingReporter()
    const animator = build(`
      <button id="red" value="red">Red</button>
      <div data-kui="flip-filter controls:#red"><i></i></div>
      <div data-kui="flip-sort controls:'[' by:data-size"><i></i></div>
      <div data-kui="flip-reorder controls:#red"><i></i></div>
    `, reporter).start()
    expect(reporter.messages).toEqual([
      expect.stringContaining('needs by:'), expect.stringContaining('not a valid selector'),
    ])
    button('#red').click()
    expect(item('i').hidden).toBe(false)
    animator.destroy()
  })
})
