// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import {
  applyStagger,
  indexStaggerGroup,
  parentStaggerDelayMs,
  resolveStaggerConfig,
  staggerRanks,
} from '../src/core/stagger.js'
import { resolveStaggerConfigFrom } from '../src/core/stagger-config.js'
import { collectingReporter } from '../src/core/reporter.js'
import { ATTR } from '../src/core/attrs.js'
import { parse } from '../src/core/parse.js'

function group(childCount: number, animatedCount = childCount, stagger = 'cascade:90ms'): HTMLElement {
  const ul = document.createElement('ul')
  ul.setAttribute(ATTR.source, stagger)
  for (let i = 0; i < childCount; i++) {
    const li = document.createElement('li')
    if (i < animatedCount) li.setAttribute(ATTR.source, 'fade-up timeline:pin')
    ul.append(li)
  }
  return ul
}

/** The `--kui-i` actually stamped on each animated child, in DOM order. */
function ranksOf(ul: HTMLElement): string[] {
  return [...ul.children]
    .filter((c) => c.hasAttribute(ATTR.source))
    .map((c) => (c as HTMLElement).style.getPropertyValue('--kui-i'))
}

it('drops the JS cascade delay when a group restages with only an order', () => {
  const ul = group(3, 3, 'cascade:90ms order:end')
  const member = ul.children[0]!
  indexStaggerGroup(ul)
  expect(parentStaggerDelayMs(member, window)).toBe(180)

  ul.setAttribute(ATTR.source, 'order:end')
  indexStaggerGroup(ul)
  expect(ranksOf(ul)).toEqual(['2', '1', '0'])
  expect(parentStaggerDelayMs(member, window)).toBe(0)
})

it('keeps grid ranks and ties while easing the gaps between the earliest and latest starts', () => {
  const source = 'spread:600ms cols:6 order:center'
  const ul = group(12, 12, source)
  indexStaggerGroup(ul)
  const ranks = ranksOf(ul)
  expect(ranks.slice(0, 6)).toEqual(['2.55', '1.581', '0.707', '0.707', '1.581', '2.55'])
  expect(ul.style.getPropertyValue('--kui-stagger')).toBe('calc((600ms) / 2.55)')

  ul.setAttribute(ATTR.source, `${source} stagger-ease:ease-in`)
  indexStaggerGroup(ul)
  expect(ranksOf(ul)).toEqual(ranks)
  const delays = [...ul.children].map((child) => parentStaggerDelayMs(child, window))
  expect(delays[0]).toBeCloseTo(600)
  expect(delays[2]).toBeCloseTo(600 * 0.707 / 2.55)
  expect(delays[1]).toBeGreaterThan(delays[2]!)
  expect(delays[1]).toBeLessThan(600 * 1.581 / 2.55)
  expect(delays.slice(0, 6)).toEqual([delays[5], delays[4], delays[3], delays[2], delays[1], delays[0]])
})

it('gives a single item no start gap even with an eased spread budget', () => {
  const ul = group(1, 1, 'spread:600ms stagger-ease:ease-out')
  indexStaggerGroup(ul)
  expect(ranksOf(ul)).toEqual(['0'])
  expect(ul.style.getPropertyValue('--kui-stagger')).toBe('0ms')
  expect(parentStaggerDelayMs(ul.children[0]!, window)).toBe(0)
})

it('accepts monotone easing keywords and requires a spread budget', () => {
  expect(parse('fade-in target:li spread:600ms stagger-ease:ease-in-out').specs[0]?.hoists).toEqual({
    spread: '600ms', staggerEase: 'ease-in-out',
  })
  expect(parse('spread:600ms stagger-ease:back-out').warnings).toEqual([expect.stringContaining('stagger-ease:back-out')])
  const warnings: string[] = []
  expect(resolveStaggerConfig('cascade:90ms stagger-ease:ease', warnings)).toEqual({ from: 'start', step: '90ms' })
  expect(resolveStaggerConfig('spread:600ms stagger-ease:linear', warnings)).toEqual({ from: 'start', spread: '600ms' })
  expect(warnings).toEqual([expect.stringContaining('requires a spread budget')])
})

describe('indexStaggerGroup — --kui-stagger-count', () => {
  it('publishes the number of animated children on the group', () => {
    const ul = group(6)
    indexStaggerGroup(ul)
    expect(ul.style.getPropertyValue('--kui-stagger-count')).toBe('6')
  })

  it('counts only children that actually carry an effect', () => {
    // Plain <li>s between animated ones must not widen the scrub head; nothing animates on them.
    const ul = group(6, 4)
    indexStaggerGroup(ul)
    expect(ul.style.getPropertyValue('--kui-stagger-count')).toBe('4')
  })

  it('never publishes 0, which would make the scrub head shorter than one duration', () => {
    // `duration + (count - 1) * stagger` with count 0 subtracts a stagger step from the head, so
    // an empty or unmarked group would seek past the final frame before progress reached 1.
    const ul = group(3, 0)
    indexStaggerGroup(ul)
    expect(ul.style.getPropertyValue('--kui-stagger-count')).toBe('1')
  })

  it('still indexes each animated child', () => {
    const ul = group(3)
    indexStaggerGroup(ul)
    const indices = [...ul.children].map((c) => (c as HTMLElement).style.getPropertyValue('--kui-i'))
    expect(indices).toEqual(['0', '1', '2'])
  })

  /*
   * The property's meaning is "how many stagger beats", not "how many children". They coincided
   * while the only ordering was linear. `compile.ts` spends it as `(count - 1) * stagger` to widen
   * a `timeline: pin` scrub head to the group's whole span, so publishing the child count under an
   * ordering that tops out lower stretches the head past the real span and leaves dead scroll after
   * the last child has landed.
   */
  it('publishes the largest rank + 1, not the child count, under a non-linear ordering', () => {
    const ul = group(6, 6, 'cascade:90ms order:center')
    indexStaggerGroup(ul)
    // Ranks 2,1,0,0,1,2 — three beats, not six.
    expect(ul.style.getPropertyValue('--kui-stagger-count')).toBe('3')
  })

  it('is unchanged for edges, which tops out at the same beat as center', () => {
    const ul = group(6, 6, 'cascade:90ms order:edges')
    indexStaggerGroup(ul)
    expect(ul.style.getPropertyValue('--kui-stagger-count')).toBe('3')
  })

  it('stays the child count for random, which is a permutation', () => {
    const ul = group(6, 6, 'cascade:90ms order:random')
    indexStaggerGroup(ul)
    expect(ul.style.getPropertyValue('--kui-stagger-count')).toBe('6')
  })

  it('follows a numeric origin, whose span is the longer of the two sides', () => {
    // `order:1` on five children ranks them 1,0,1,2,3 — four beats.
    const ul = group(5, 5, 'cascade:90ms order:1')
    indexStaggerGroup(ul)
    expect(ul.style.getPropertyValue('--kui-stagger-count')).toBe('4')
  })
})

describe('indexStaggerGroup — order:', () => {
  it('leaves a bare time step behaving exactly as before', () => {
    const ul = group(4)
    indexStaggerGroup(ul)
    expect(ul.style.getPropertyValue('--kui-stagger')).toBe('90ms')
    expect(ranksOf(ul)).toEqual(['0', '1', '2', '3'])
  })

  it('reads the step and the ordering off the one attribute', () => {
    const ul = group(4, 4, 'cascade:90ms order:end')
    indexStaggerGroup(ul)
    expect(ul.style.getPropertyValue('--kui-stagger')).toBe('90ms')
    expect(ranksOf(ul)).toEqual(['3', '2', '1', '0'])
  })

  it('accepts an ordering with no step at all, leaving --kui-stagger to CSS', () => {
    const ul = group(3, 3, 'order:end')
    indexStaggerGroup(ul)
    expect(ul.style.getPropertyValue('--kui-stagger')).toBe('')
    expect(ranksOf(ul)).toEqual(['2', '1', '0'])
  })

  /*
   * `calc(90ms * 2)` has two top-level spaces. A plain `.split(' ')` would read it as three tokens
   * and write `calc(90ms` into `--kui-stagger`, killing a value that worked before ordering existed
   * — the attribute has always been passed through verbatim.
   */
  it('keeps a parenthesised step whole', () => {
    const ul = group(2, 2, 'cascade:calc(90ms * 2) order:end')
    indexStaggerGroup(ul)
    expect(ul.style.getPropertyValue('--kui-stagger')).toBe('calc(90ms * 2)')
    expect(ranksOf(ul)).toEqual(['1', '0'])
  })

  it('ranks a numeric origin by distance from that child', () => {
    const ul = group(5, 5, 'cascade:90ms order:2')
    indexStaggerGroup(ul)
    expect(ranksOf(ul)).toEqual(['2', '1', '0', '1', '2'])
  })

  it('ranks only the animated children, ignoring plain siblings between them', () => {
    const ul = group(5, 3, 'cascade:90ms order:end')
    indexStaggerGroup(ul)
    // Three animated children out of five: their ranks run over the group of three, not of five.
    expect(ranksOf(ul)).toEqual(['2', '1', '0'])
  })

  it('never stamps a negative index, which would seek an entrance instead of delaying it', () => {
    for (const from of ['start', 'end', 'center', 'edges', 'random', '0', '4', '-9', '99']) {
      const ul = group(5, 5, `cascade:90ms order:${from}`)
      indexStaggerGroup(ul)
      for (const rank of ranksOf(ul)) expect(Number(rank)).toBeGreaterThanOrEqual(0)
    }
  })

  it('reports a malformed attribute through the reporter the animator threads in', () => {
    const reporter = collectingReporter()
    const ul = group(3, 3, 'cascade:90ms order:sideways')
    indexStaggerGroup(ul, reporter)
    expect(reporter.messages).toHaveLength(1)
    expect(reporter.messages[0]).toContain('order:sideways')
    // Falls back to the default ordering rather than dropping the stagger.
    expect(ranksOf(ul)).toEqual(['0', '1', '2'])
  })

  it('warns and clamps an index past the end of the group', () => {
    const reporter = collectingReporter()
    const ul = group(3, 3, 'cascade:90ms order:99')
    indexStaggerGroup(ul, reporter)
    expect(reporter.messages[0]).toContain('outside the group')
    // Clamped to the last child, i.e. `order:end` — not 99, 98, 97, which is 8.5s of nothing first.
    expect(ranksOf(ul)).toEqual(['2', '1', '0'])
  })

  it('clamps a negative index to the first child rather than counting back from the end', () => {
    const reporter = collectingReporter()
    const ul = group(3, 3, 'cascade:90ms order:-2')
    indexStaggerGroup(ul, reporter)
    expect(reporter.messages[0]).toContain('outside the group')
    expect(ranksOf(ul)).toEqual(['0', '1', '2'])
  })
})

describe('staggerRanks', () => {
  it('is linear by default, so every group written before ordering existed is unaffected', () => {
    expect(staggerRanks(5, 'start')).toEqual([0, 1, 2, 3, 4])
  })

  it('reverses for end', () => {
    expect(staggerRanks(5, 'end')).toEqual([4, 3, 2, 1, 0])
  })

  it('blooms outward from the middle child of an odd group', () => {
    expect(staggerRanks(5, 'center')).toEqual([2, 1, 0, 1, 2])
  })

  /*
   * An even group has no single middle, so the origin sits on a half index and the raw distances
   * are 1.5, 0.5, 0.5, 1.5. Flooring pulls the pair in the middle onto beat 0. Without it every
   * child would sit half a step late and nothing in the group would start at t=0 — a visible dead
   * half-beat in front of every even-sized grid.
   */
  it('starts an even group on beat 0, from its two middle children', () => {
    expect(staggerRanks(6, 'center')).toEqual([2, 1, 0, 0, 1, 2])
    expect(staggerRanks(4, 'center')).toEqual([1, 0, 0, 1])
  })

  it('closes inward from both ends for edges', () => {
    expect(staggerRanks(5, 'edges')).toEqual([0, 1, 2, 1, 0])
    expect(staggerRanks(6, 'edges')).toEqual([0, 1, 2, 2, 1, 0])
  })

  it('measures distance from a numeric origin', () => {
    expect(staggerRanks(5, 3)).toEqual([3, 2, 1, 0, 1])
  })

  it('treats order:0 as start and order:<last> as end, so clamping lands on a real keyword', () => {
    expect(staggerRanks(4, 0)).toEqual(staggerRanks(4, 'start'))
    expect(staggerRanks(4, 3)).toEqual(staggerRanks(4, 'end'))
  })

  it('handles a group of one and a group of none without producing a rank', () => {
    expect(staggerRanks(1, 'center')).toEqual([0])
    expect(staggerRanks(0, 'random')).toEqual([])
  })

  /*
   * `random` is a permutation, not a scatter. `slatOrder`'s `random-ish` in
   * `effects/catalog/media-shared.ts` is `floor(frac(i·phi) * n)`, which collides for almost every
   * `n` — invisible on image slats, but here a collision is two cards moving as a pair, which reads
   * as a grid that failed to randomise. A permutation also keeps the largest rank at `count - 1`,
   * so `--kui-stagger-count` stays the child count for this ordering.
   */
  it('produces every rank exactly once for random', () => {
    for (const count of [2, 3, 5, 8, 13, 40]) {
      const ranks = staggerRanks(count, 'random')
      expect([...ranks].sort((a, b) => a - b)).toEqual([...Array(count).keys()])
    }
  })

  it('does not simply return DOM order for random', () => {
    // A "shuffle" that is the identity is the failure mode a determinism requirement invites.
    expect(staggerRanks(12, 'random')).not.toEqual([...Array(12).keys()])
  })

  /*
   * The whole design constraint. `applyStagger` re-runs on re-activation, on a subtree scan after a
   * DOM mutation, and on every page load; a fresh shuffle on each would reorder a list mid-
   * interaction and make the order in a bug report unreproducible. There is no seed anywhere in
   * the implementation for exactly this reason — the rank is a pure function of (index, count).
   */
  it('scatters identically every time it is asked, on a fresh group and a re-indexed one', () => {
    const first = staggerRanks(9, 'random')
    expect(staggerRanks(9, 'random')).toEqual(first)

    const ul = group(9, 9, 'cascade:90ms order:random')
    indexStaggerGroup(ul)
    const stamped = ranksOf(ul)
    indexStaggerGroup(ul)
    expect(ranksOf(ul)).toEqual(stamped)
    expect(stamped).toEqual(first.map(String))
  })

  it('gives groups of different sizes unrelated orders rather than a shared prefix', () => {
    // `count` is mixed into the hash so a group of 10 is not a group of 5 with a tail.
    expect(staggerRanks(10, 'random').slice(0, 5)).not.toEqual(staggerRanks(5, 'random'))
  })
})

describe('resolveStaggerConfig', () => {
  it('reads a group step without an effect', () => {
    expect(resolveStaggerConfig('cascade:90ms')).toEqual({ step: '90ms', from: 'start' })
  })

  it('reads order:start without a step', () => {
    expect(resolveStaggerConfig('order:start')).toEqual({ from: 'start' })
  })

  it('reads step and ordering together, in that order', () => {
    expect(resolveStaggerConfig('cascade:120ms order:edges')).toEqual({ step: '120ms', from: 'edges' })
  })

  it('accepts the ordering before the step', () => {
    expect(resolveStaggerConfig('order:edges cascade:120ms')).toEqual({ step: '120ms', from: 'edges' })
  })

  it('reads a numeric origin as a number, not a string', () => {
    expect(resolveStaggerConfig('cascade:90ms order:2')?.from).toBe(2)
  })

  it('refuses a fractional index rather than silently rounding it', () => {
    const warnings: string[] = []
    expect(resolveStaggerConfig('cascade:90ms order:2.5', warnings)?.from).toBe('start')
    expect(warnings[0]).toContain('order:2.5')
  })

  /*
   * `Number('9'.repeat(400))` is `Infinity`, and `String(Infinity)` in `--kui-i` is a keyword the
   * downstream `calc()` cannot use — the declaration drops and the group loses its stagger with
   * nothing to say why. The digit bound rejects it at the door.
   */
  it('refuses an index too long to be a real one', () => {
    const warnings: string[] = []
    expect(resolveStaggerConfig(`order:${'9'.repeat(400)}`, warnings)?.from).toBe('start')
    expect(warnings).toHaveLength(1)
  })

  it('keeps the first of two orderings, so which mistake you get does not depend on token order', () => {
    expect(resolveStaggerConfig('order:end order:center')?.from).toBe('end')
  })

  it('accepts every ordering keyword', () => {
    for (const from of ['start', 'end', 'center', 'edges', 'random']) {
      expect(resolveStaggerConfig(`order:${from}`)?.from).toBe(from)
    }
  })
})

describe('the data-kui spelling of a stagger group', () => {
  it('indexes a group declared entirely with cascade: and order:', () => {
    const ul = group(5, 5, 'fade-up cascade:90ms order:center')
    indexStaggerGroup(ul)
    expect(ul.style.getPropertyValue('--kui-stagger')).toBe('90ms')
    expect(ranksOf(ul)).toEqual(['2', '1', '0', '1', '2'])
    // maxRank + 1, not the child count — `center` on five children tops out at rank 2.
    expect(ul.style.getPropertyValue('--kui-stagger-count')).toBe('3')
  })

  it('reports no group when no group key is authored', () => {
    expect(resolveStaggerConfig('fade-up 600ms on:enter')).toBeUndefined()
    expect(resolveStaggerConfigFrom(undefined)).toBeUndefined()
  })

  /*
   * `border:` ends in `order:`, so the substring screen that keeps `applyStagger` cheap lets it
   * through on purpose — the real parse is what decides. A regex with a word-boundary guard would
   * have to agree with `splitTopLevel`'s quote- and paren-aware tokenizer in every case, and where
   * it did not the failure would be a group that silently does not stagger.
   */
  it('is not fooled by a parameter that merely ends in "order:"', () => {
    expect(resolveStaggerConfig('tween border:1px')).toBeUndefined()
  })

  it('refuses a step that could escape the declaration, while keeping the expression forms', () => {
    const warnings: string[] = []
    expect(resolveStaggerConfig('fade-up cascade:var(--speed)')?.step).toBe('var(--speed)')
    expect(resolveStaggerConfig('cascade:calc(90ms * 2)')?.step).toBe('calc(90ms * 2)')
    expect(resolveStaggerConfig('cascade:90ms;color:red', warnings)?.step).toBeUndefined()
    expect(warnings.join()).toContain('disallowed CSS syntax')
  })
})

describe('applyStagger', () => {
  function tree(html: string): HTMLElement {
    const root = document.createElement('div')
    root.innerHTML = html
    return root
  }

  it('finds animated groups and group-only wrappers', () => {
    const root = tree(
      `<ul data-kui="fade-up cascade:90ms order:end"><li data-kui="fade-up"></li>` +
        `<li data-kui="fade-up"></li></ul>` +
        `<ol data-kui="cascade:40ms"><li data-kui="fade-up"></li></ol>`,
    )
    applyStagger(root)
    expect(ranksOf(root.querySelector('ul')!)).toEqual(['1', '0'])
    expect(root.querySelector('ol')!.style.getPropertyValue('--kui-stagger')).toBe('40ms')
  })

  /*
   * The reason `applyStagger` re-narrows its widened selector, and it is a correctness
   * requirement rather than an optimisation. `--kui-stagger-count` is deliberately *not* reset in
   * `kui.tokens`, because a group publishes it to be inherited. Writing `1` onto an ordinary
   * animated child would shadow its own group's real count, and `declarations.ts`'s `staggerDelay`
   * reads it off that very child to size a `timeline: pin` scrub head — so every pinned staggered
   * group would collapse its head back to one duration and strand its later children short of
   * their final frame.
   */
  it('leaves --kui-stagger-count untouched on an animated element that is not a group', () => {
    const root = tree(
      `<ul data-kui="cascade:90ms"><li data-kui="fade-up timeline:pin"></li></ul>`,
    )
    applyStagger(root)
    const child = root.querySelector('li')!
    expect(child.style.getPropertyValue('--kui-stagger-count')).toBe('')
    expect(root.querySelector('ul')!.style.getPropertyValue('--kui-stagger-count')).toBe('1')
  })

  it('indexes the root itself when the root is the group', () => {
    const root = tree(`<li data-kui="fade-up"></li><li data-kui="fade-up"></li>`)
    root.setAttribute(ATTR.source, 'fade-up cascade:90ms')
    applyStagger(root)
    expect(ranksOf(root)).toEqual(['0', '1'])
  })
})

it('uses the owning group step for each level of a nested cascade', () => {
  const root = document.createElement('div')
  root.setAttribute(ATTR.source, 'cascade:300ms')
  for (let i = 0; i < 3; i++) root.append(group(3, 3, 'fade-up cascade:60ms'))
  applyStagger(root)
  const groups = [...root.children] as HTMLElement[]
  const offset = (member: HTMLElement) => member.style.getPropertyValue('--kui-stagger-offset')
  expect(groups.map(offset)).toEqual([0, 1, 2].map((rank) => `calc(0ms + ${rank} * var(--kui-stagger-step-0))`))
  expect(root.style.getPropertyValue('--kui-stagger')).toBe('300ms')
  expect(root.style.getPropertyValue('--kui-stagger-step-0')).toBe('var(--kui-stagger, 0ms)')
  const second = groups[1]!
  expect(second.style.getPropertyValue('--kui-stagger')).toBe('60ms')
  expect(second.style.getPropertyValue('--kui-stagger-step-1')).toBe('var(--kui-stagger, 0ms)')
  expect((Array.from(second.children) as HTMLElement[]).map(offset)).toEqual([0, 1, 2].map((rank) =>
    `calc(calc(0ms + 1 * var(--kui-stagger-step-0)) + ${rank} * var(--kui-stagger-step-1))`,
  ))
  expect((second.firstElementChild as HTMLElement).style.getPropertyValue('--kui-stagger-span'))
    .toBe('calc(calc(0ms + 2 * var(--kui-stagger-step-0)) + 2 * var(--kui-stagger-step-1))')
  const steps = [root, second].map((owner) => parseFloat(owner.style.getPropertyValue('--kui-stagger')))
  const milliseconds = (member: HTMLElement) => [...offset(member).matchAll(/(\d{1,6}) \* var\(--kui-stagger-step-(\d{1,3})\)/g)]
    .reduce((total, [, rank, depth]) => total + Number(rank) * steps[Number(depth)]!, 0)
  expect(groups.map(milliseconds)).toEqual([0, 300, 600])
  expect((Array.from(second.children) as HTMLElement[]).map(milliseconds)).toEqual([300, 360, 420])

  root.setAttribute(ATTR.source, 'cascade:var(--step)')
  root.style.setProperty('--step', '300ms')
  second.style.setProperty('--step', '60ms')
  applyStagger(root)
  expect(root.style.getPropertyValue('--kui-stagger')).toBe('var(--step)')
  expect(root.style.getPropertyValue('--kui-stagger-step-0')).toBe('var(--kui-stagger, 0ms)')
  expect(offset(second)).toBe('calc(0ms + 1 * var(--kui-stagger-step-0))')
})
