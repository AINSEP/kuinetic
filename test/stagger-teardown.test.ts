// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { ATTR } from '../src/core/attrs.js'
import {
  applyStagger,
  releaseStagger,
  restageAfterRemoval,
  restageAround,
} from '../src/core/stagger.js'

/**
 * Undoing a stagger index.
 *
 * Split from `stagger-count.test.ts`, which owns what an index *produces* — ranks, the published
 * count, the grammar behind them. Everything here is about the other direction: putting the
 * author's own markup back, and re-indexing as a replacement rather than an overlay.
 */

function tree(html: string): HTMLElement {
  const root = document.createElement('div')
  root.innerHTML = html
  return root
}

const list = (attribute: string, children = 5): HTMLElement =>
  tree(`<ul ${attribute}>${'<li data-kui="fade-up"></li>'.repeat(children)}</ul>`)

const ul = (root: HTMLElement): HTMLElement => root.querySelector('ul')!

/** The `--kui-i` actually stamped on each animated child, in DOM order. */
function ranksOf(group: HTMLElement): string[] {
  return [...group.children]
    .filter((c) => c.hasAttribute(ATTR.source))
    .map((c) => (c as HTMLElement).style.getPropertyValue('--kui-i'))
}

/**
 * Indexing as an owned write rather than a permanent one.
 *
 * `--kui-i`, `--kui-stagger` and `--kui-stagger-count` used to go straight onto `element.style`,
 * so nothing could take them off again: destroying the animator left every one of them on the
 * page, an author's own `--kui-i` was overwritten with no record it had existed, and a re-index
 * could only ever add to what the last one wrote.
 */
describe('indexStaggerGroup — what an index can be undone back to', () => {
  it('gives an author their own --kui-i back', () => {
    const root = tree(
      `<ul data-kui="cascade:90ms"><li data-kui="fade-up" style="--kui-i: 7"></li></ul>`,
    )
    const child = root.querySelector('li') as HTMLElement

    applyStagger(root)
    expect(child.style.getPropertyValue('--kui-i')).toBe('0')

    releaseStagger(root)
    expect(child.style.getPropertyValue('--kui-i')).toBe('7')
  })

  it('leaves a child that had no inline style with no inline style', () => {
    const root = list('data-kui="cascade:90ms"')
    applyStagger(root)
    releaseStagger(root)
    for (const child of root.querySelectorAll('li')) {
      expect(child.getAttribute('style')).toBeNull()
    }
  })

  it('unwinds a group that *is* the root it was handed, not only ones beneath it', () => {
    // `applyStagger` indexes the root itself when the root is a group — an `Animator` scoped to one
    // list rather than to the document is the ordinary way that happens — so the teardown has to
    // look in the same two places. Matching only descendants leaves every `--kui-i` on such a list
    // behind after `destroy()`, along with the author's own overwritten value.
    const group = ul(list('data-kui="cascade:90ms"'))

    applyStagger(group)
    expect(ranksOf(group)).toEqual(['0', '1', '2', '3', '4'])
    expect(group.style.getPropertyValue('--kui-stagger')).toBe('90ms')

    releaseStagger(group)
    expect(ranksOf(group)).toEqual(['', '', '', '', ''])
    expect(group.style.getPropertyValue('--kui-stagger')).toBe('')
    expect(group.style.getPropertyValue('--kui-stagger-count')).toBe('')
  })

  it('takes the group’s published properties off the host again', () => {
    const root = list('data-kui="cascade:90ms"')
    applyStagger(root)
    expect(ul(root).style.getPropertyValue('--kui-stagger-count')).toBe('5')

    releaseStagger(root)
    expect(ul(root).style.getPropertyValue('--kui-stagger')).toBe('')
    expect(ul(root).style.getPropertyValue('--kui-stagger-count')).toBe('')
  })

  // Three different edits, because a re-index that merely overwrote every property it writes would
  // pass the first two: what has to hold is that a property the *new* config does not write is
  // gone, not that the ones it does write are current.
  const rewrites: Array<{ label: string; before: string; after: string; step: string }> = [
    { label: 'a step replaced by an ordering', before: 'cascade:100ms order:start', after: 'order:center', step: '' },
    { label: 'a spread replaced by an ordering', before: 'spread:600ms', after: 'order:end', step: '' },
    {
      label: 'a fixed step replaced by a spread',
      before: 'cascade:100ms order:start',
      after: 'spread:600ms order:center',
      step: 'calc((600ms) / 2)',
    },
  ]

  for (const { label, before, after, step } of rewrites) {
    it(`re-indexes on ${label}, rather than overlaying the old one`, () => {
      const root = list(`data-kui="${before}"`)
      applyStagger(root)
      expect(ul(root).style.getPropertyValue('--kui-stagger')).not.toBe('')

      ul(root).setAttribute(ATTR.source, after)
      restageAround(ul(root))
      expect(ul(root).style.getPropertyValue('--kui-stagger')).toBe(step)
    })
  }

  it('re-ranks every child, not only the host’s published step', () => {
    const root = list('data-kui="cascade:100ms order:start"')
    applyStagger(root)
    expect(ranksOf(ul(root))).toEqual(['0', '1', '2', '3', '4'])

    ul(root).setAttribute(ATTR.source, 'spread:600ms order:center')
    restageAround(ul(root))
    expect(ranksOf(ul(root))).toEqual(['2', '1', '0', '1', '2'])
    expect(ul(root).style.getPropertyValue('--kui-stagger-count')).toBe('3')
  })

  it('unwinds a group that stops declaring one inside data-kui', () => {
    const root = list('data-kui="fade-up cascade:90ms"')
    applyStagger(root)
    expect(ul(root).style.getPropertyValue('--kui-stagger')).toBe('90ms')

    ul(root).setAttribute(ATTR.source, 'fade-up')
    applyStagger(root)
    expect(ul(root).style.getPropertyValue('--kui-stagger')).toBe('')
    expect(ul(root).style.getPropertyValue('--kui-stagger-count')).toBe('')
    expect(ranksOf(ul(root))).toEqual(['', '', '', '', ''])
  })

  it('unwinds a group whose data-kui attribute is removed outright', () => {
    // This one no longer matches `applyStagger`'s selector at all, so only the attribute-change
    // path can reach it.
    const root = list('data-kui="cascade:90ms"')
    applyStagger(root)

    ul(root).removeAttribute(ATTR.source)
    restageAround(ul(root))
    expect(ul(root).getAttribute('style')).toBeNull()
    expect(ranksOf(ul(root))).toEqual(['', '', '', '', ''])
  })

  it('re-ranks the parent group when a child gains or loses its effect', () => {
    // A child is a *member* of its parent's group, and membership is exactly "carries data-kui".
    const root = list('data-kui="cascade:90ms"', 3)
    applyStagger(root)
    expect(ul(root).style.getPropertyValue('--kui-stagger-count')).toBe('3')

    const last = ul(root).lastElementChild!
    last.removeAttribute(ATTR.source)
    restageAround(last)
    expect(ul(root).style.getPropertyValue('--kui-stagger-count')).toBe('2')
  })
})

/**
 * Re-ranking a group after a `childList` removal, rather than after an edit.
 *
 * `restageAround` re-ranks on an attribute change by reading `el.parentElement` — which still
 * exists, because an attribute change never detaches anything. A removed child has no such parent
 * to ask: by the time `Animator.releaseTree` (the only real caller) hears about it, the element is
 * already detached. `restageAfterRemoval` answers a different question — "which group did this
 * child last belong to" — from `indexStaggerGroup`'s own bookkeeping rather than from the DOM edge
 * the removal just erased.
 */
describe('restageAfterRemoval — re-ranking after a childList removal', () => {
  it('re-ranks the survivors contiguously when a middle child is removed', () => {
    const root = list('data-kui="cascade:100ms order:start"')
    applyStagger(root)
    expect(ranksOf(ul(root))).toEqual(['0', '1', '2', '3', '4'])

    const removed = ul(root).children[2]!
    removed.remove()
    restageAfterRemoval([removed])

    expect(ranksOf(ul(root))).toEqual(['0', '1', '2', '3'])
    expect(ul(root).style.getPropertyValue('--kui-stagger-count')).toBe('4')
  })

  // `order:center` re-derives every rank from the surviving count rather than
  // simply shifting the ones above the gap down by one, so a fix that only decremented later
  // siblings — the shape the bug report described — would still fail this one.
  it('re-runs the whole layout, not just a decrement, for an order:center group', () => {
    const root = list('data-kui="order:center"')
    applyStagger(root)
    expect(ranksOf(ul(root))).toEqual(['2', '1', '0', '1', '2'])

    const removed = ul(root).children[0]!
    removed.remove()
    restageAfterRemoval([removed])

    // Four survivors, re-centred from scratch — not "the last four of the five-child layout",
    // which would keep a '2' at the tail end instead of the even-count center pairing below.
    expect(ranksOf(ul(root))).toEqual(['1', '0', '0', '1'])
  })

  it('re-ranks once for a batch that removes several siblings from the same group', () => {
    const root = list('data-kui="cascade:100ms order:start"', 6)
    applyStagger(root)

    const removedEls = [...ul(root).children].slice(1, 4)
    for (const el of removedEls) el.remove()
    // One call with every removed element, the shape `Animator.releaseTree` uses for one
    // MutationRecord batch — not one call per element, which the dedup exists to make safe.
    restageAfterRemoval(removedEls)

    expect(ranksOf(ul(root))).toEqual(['0', '1', '2'])
    expect(ul(root).style.getPropertyValue('--kui-stagger-count')).toBe('3')
  })

  it('is a no-op for an element that was never a ranked member of anything', () => {
    const root = list('data-kui="cascade:100ms order:start"')
    applyStagger(root)
    const before = ranksOf(ul(root))

    const stray = document.createElement('li')
    expect(() => restageAfterRemoval([stray])).not.toThrow()
    expect(ranksOf(ul(root))).toEqual(before)
  })
})

it('restages nested offsets after an outer removal and clears them when the group is dropped', () => {
  const root = tree('<ul data-kui="cascade:300ms"><li data-kui="fade-up"></li><li data-kui="fade-up cascade:60ms"><i data-kui="fade-up"></i><i data-kui="fade-up"></i></li></ul>')
  const outer = ul(root)
  const first = outer.firstElementChild!
  const inner = outer.lastElementChild as HTMLElement
  const child = inner.lastElementChild as HTMLElement
  const offset = () => child.style.getPropertyValue('--kui-stagger-offset')
  applyStagger(root)
  expect(offset()).toContain('1 * var(--kui-stagger-step-0)')
  first.remove()
  restageAfterRemoval([first])
  expect(offset()).toContain('0 * var(--kui-stagger-step-0)')
  expect(first.getAttribute('style')).toBeNull()

  outer.removeAttribute(ATTR.source)
  restageAround(outer)
  expect(offset()).toBe('')
  expect(inner.style.getPropertyValue('--kui-stagger-offset')).toBe('')
  expect(child.style.getPropertyValue('--kui-i')).toBe('1')

  releaseStagger(root)
  expect(child.getAttribute('style')).toBeNull()
  expect(inner.getAttribute('style')).toBeNull()
})
