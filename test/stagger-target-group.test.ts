// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { ATTR } from '../src/core/attrs.js'
import { createLedgerSet } from '../src/core/owned-styles.js'
import { collectingReporter } from '../src/core/reporter.js'
import { indexTargetGroup } from '../src/core/stagger.js'
import { appendSpansFor } from '../src/effects/catalog/text-shared.js'

/**
 * `indexTargetGroup` — ranking the elements a `target:` resolved to.
 *
 * The retargeted half of `indexStaggerGroup`, and it cannot borrow that function's suite: a matched
 * set has no group element of its own. The ranks go on the matches, while the step and the count
 * go on the authored *host* — and all of it through the host's
 * `LedgerSet` rather than onto `element.style`, because under `scope:page` a match need not be a
 * descendant of the host at all and there is no ambient ledger it would otherwise fall under.
 *
 * Driven directly rather than through the animator, which is where the coverage gap came from:
 * `animator.ts` reaches this function on every `target:` element, but every suite that does asserts
 * what the matches *animate*, never how they are numbered or what the host publishes about them.
 */

function host(source?: string): HTMLElement {
  const el = document.createElement('div')
  if (source !== undefined) el.setAttribute(ATTR.source, source)
  return el
}

/** `count` siblings under one parent, as `target:` would have handed them over: document order. */
function matches(count: number): HTMLElement[] {
  const parent = document.createElement('ul')
  return Array.from({ length: count }, () => {
    const li = document.createElement('li')
    parent.append(li)
    return li
  })
}

const ranksOf = (found: Element[]): string[] =>
  found.map((match) => (match as HTMLElement).style.getPropertyValue('--kui-i'))

const published = (el: HTMLElement): { step: string; count: string } => ({
  step: el.style.getPropertyValue('--kui-stagger'),
  count: el.style.getPropertyValue('--kui-stagger-count'),
})

describe('indexTargetGroup', () => {
  it('numbers targets in document order when the host has no source attribute', () => {
    const el = host()
    const found = matches(2)
    const ledgers = createLedgerSet(el)
    indexTargetGroup({ host: el, matches: found, styleOf: (x) => ledgers.style(x) })
    expect(ranksOf(found)).toEqual(['0', '1'])
    expect(published(el)).toEqual({ step: '', count: '2' })
  })

  it('numbers a matched set that declared no stagger at all', () => {
    // The ordinary `target:` element has no group key to resolve. `--kui-i` is still what the
    // stylesheet keys on, so the matches have to be numbered anyway — falling through to no ranks
    // would leave every match on `--kui-i: 0` and silently un-stagger the one shape `target:`
    // exists to reach.
    const el = host('fade-up target:.card')
    const found = matches(3)
    const ledgers = createLedgerSet(el)

    indexTargetGroup({ host: el, matches: found, styleOf: (x) => ledgers.style(x) })

    expect(ranksOf(found)).toEqual(['0', '1', '2'])
    expect(published(el)).toEqual({ step: '', count: '3' })
  })

  it('reads a step hoisted into data-kui', () => {
    const el = host('fade-up cascade:90ms')
    const found = matches(3)
    const ledgers = createLedgerSet(el)

    indexTargetGroup({ host: el, matches: found, styleOf: (x) => ledgers.style(x) })

    expect(ranksOf(found)).toEqual(['0', '1', '2'])
    expect(published(el).step).toBe('90ms')
  })

  it('publishes no step for an ordering-only group, but still publishes the count', () => {
    // The discriminator for the two above: `--kui-stagger` is written only when a step was
    // resolved, so an author who asked for an order and nothing else does not get a `0s` — or
    // worse, an empty custom property — standing where their own stylesheet's value should show
    // through.
    const el = host('order:end')
    const found = matches(3)
    const ledgers = createLedgerSet(el)

    indexTargetGroup({ host: el, matches: found, styleOf: (x) => ledgers.style(x) })

    expect(ranksOf(found)).toEqual(['2', '1', '0'])
    expect(published(el)).toEqual({ step: '', count: '3' })
  })

  it('ranks all selector matches together across parents without a grid', () => {
    const el = host('cascade:90ms')
    const found = [...matches(3), ...matches(2)]
    const ledgers = createLedgerSet(el)

    indexTargetGroup({ host: el, matches: found, styleOf: (x) => ledgers.style(x) })

    expect(ranksOf(found)).toEqual(['0', '1', '2', '3', '4'])
    expect(published(el)).toEqual({ step: '90ms', count: '5' })
  })

  it('applies order:end and the full spread budget to the combined list', () => {
    const el = host('spread:600ms order:end')
    const found = [...matches(3), ...matches(2)]
    const ledgers = createLedgerSet(el)

    indexTargetGroup({ host: el, matches: found, styleOf: (x) => ledgers.style(x) })

    expect(ranksOf(found)).toEqual(['4', '3', '2', '1', '0'])
    expect(published(el)).toEqual({ step: 'calc((600ms) / 4)', count: '5' })
  })

  it('eases the combined list across parents and drops stale offsets when the timing becomes linear', () => {
    const el = host()
    const found = [...matches(2), ...matches(1)]
    const ledgers = createLedgerSet(el)
    const styleOf = (match: Element) => ledgers.style(match)
    const offset = (index: number) => found[index]!.style.getPropertyValue('--kui-stagger-offset')
    indexTargetGroup({ host: el, matches: found, styleOf, keys: { spread: '600ms', staggerEase: 'ease-out' } })
    expect(ranksOf(found)).toEqual(['0', '1', '2'])
    expect(offset(0)).toBe('calc(0 * (calc((600ms) / 2)))')
    expect(Number.parseFloat(offset(1).slice('calc('.length)) * 300).toBeCloseTo(410.786, 2)
    expect(offset(2)).toBe('calc(2 * (calc((600ms) / 2)))')

    indexTargetGroup({ host: el, matches: found, styleOf, keys: { spread: '600ms', staggerEase: 'linear' } })
    expect(found.map((_, index) => offset(index))).toEqual(['', '', ''])
    expect(published(el).step).toBe('calc((600ms) / 2)')
  })

  it.each([
    ['2', ['1', '0', '1', '1', '0']],
    ['auto', ['2', '1', '0', '1', '0']],
  ])('keeps separate parent grid origins with cols:%s', (cols, ranks) => {
    const el = host(`cascade:90ms cols:${cols} order:end along:x`)
    const left = matches(3)
    const right = matches(2)
    for (const grid of [left, right]) {
      grid.forEach((el, i) => {
        el.getBoundingClientRect = () => new DOMRect(i * 30, 0, 20, 20)
      })
    }
    const found = [...left, ...right]
    const ledgers = createLedgerSet(el)

    indexTargetGroup({ host: el, matches: found, styleOf: (x) => ledgers.style(x) })

    expect(ranksOf(found)).toEqual(ranks)
  })

  it('ranks across word wrappers with authored cascade', () => {
    const el = host()
    const splitLayer = document.createElement('span')
    splitLayer.textContent = 'ab cd'
    el.append(splitLayer)
    const found = appendSpansFor('chars', splitLayer, document)
    const ledgers = createLedgerSet(el)
    expect(found[0]!.parentElement).not.toBe(found[2]!.parentElement)

    indexTargetGroup({ host: el, splitLayer, matches: found, styleOf: (x) => ledgers.style(x), keys: { cascade: '25ms' } })

    expect(ranksOf(found)).toEqual(['0', '1', '2', '3'])
    expect(published(splitLayer)).toEqual({ step: '25ms', count: '4' })
    expect(published(el)).toEqual({ step: '', count: '' })
  })

  it('budgets spread across all pieces in reverse order', () => {
    const el = host()
    const splitLayer = document.createElement('span')
    splitLayer.textContent = 'ab cd'
    el.append(splitLayer)
    const found = appendSpansFor('chars', splitLayer, document)
    const ledgers = createLedgerSet(el)

    indexTargetGroup({ host: el, splitLayer, matches: found, styleOf: (x) => ledgers.style(x), keys: { spread: '90ms', order: 'end' } })

    expect(ranksOf(found)).toEqual(['3', '2', '1', '0'])
    expect(published(splitLayer)).toEqual({ step: 'calc((90ms) / 3)', count: '4' })
  })

  it('reports a malformed declaration against the host that carried it', () => {
    // Silent clamping was the alternative and it is the worse one: `order:9` on three matches is
    // an author looking at markup that used to have ten, and the animation still plays — from the
    // last match, which is nowhere near what they wrote.
    const el = host('cascade:90ms order:9')
    const reporter = collectingReporter()
    const ledgers = createLedgerSet(el)

    indexTargetGroup({ host: el, matches: matches(3), styleOf: (x) => ledgers.style(x), reporter })

    expect(reporter.messages.join()).toContain('is outside the group (0 to 2)')
  })

  it('does not throw when there is no reporter to tell about it', () => {
    const el = host('cascade:90ms order:9')
    const ledgers = createLedgerSet(el)
    expect(() => {
      indexTargetGroup({ host: el, matches: matches(3), styleOf: (x) => ledgers.style(x) })
    }).not.toThrow()
  })

  it('gives every element it wrote to back when the host’s ledgers are unwound', () => {
    // The whole reason this writes through `ledgers` instead of `element.style`: the matches are
    // outside the host's subtree under `scope:page`, so `release()` on the host is the only thing
    // that will ever come back for them.
    const el = host('cascade:90ms')
    const found = matches(3)
    found[0]!.style.setProperty('--kui-i', '7')
    const ledgers = createLedgerSet(el)

    indexTargetGroup({ host: el, matches: found, styleOf: (x) => ledgers.style(x) })
    expect(ranksOf(found)).toEqual(['0', '1', '2'])

    ledgers.restore()
    expect(ranksOf(found)).toEqual(['7', '', ''])
    expect(published(el)).toEqual({ step: '', count: '' })
  })
})
