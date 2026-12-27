// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { appendSpansFor, installSplitLayers } from '../src/effects/catalog/text-shared.js'

afterEach(() => { document.body.innerHTML = '' })

function split(html: string, unit: 'words' | 'lines') {
  const el = document.createElement('h1')
  el.innerHTML = html
  document.body.append(el)
  const layers = installSplitLayers(el, document, true)
  const items = appendSpansFor(unit, layers.decorative, document)
  return { el, layers, items, texts: items.map((item) => item.textContent) }
}

describe('splitting keeps authored breaks in the reading copy', () => {
  it.each(['words', 'lines'] as const)('does not glue stacked lines together (%s)', (unit) => {
    for (const html of [
      'Make<br>it<br/>move',
      '<span style="display:block">Make</span><span style="display:block">it</span><span style="display:block">move</span>',
      '<div>Make</div><div><em>it</em></div><div>move</div>',
    ]) {
      const { el, layers, texts } = split(html, unit)
      expect(layers.srOnly.innerHTML).toBe('Make<br>it<br>move')
      expect(texts).toEqual(['Make', 'it', 'move'])
      layers.restore()
      expect(el.childNodes.length).toBeGreaterThan(1)
      el.remove()
    }
  })

  it('adds no space inside a word split by inline elements, or beside authored whitespace', () => {
    expect(split('un<em>believ</em>able, <br> yes', 'words').layers.srOnly.innerHTML)
      .toBe('unbelievable,  yes')
  })
})

describe('punctuation across element boundaries stays with its word', () => {
  it.each([
    ['<em>Hello</em>, world', ['Hello,', 'world']],
    ['Say “<strong>yes</strong>”.', ['Say', '“yes”.']],
    ['“<em>Hi</em>”', ['“Hi”']],
    ['Hello <span>world</span><span class="dot">!</span>', ['Hello', 'world!']],
    ['<em>very good</em>, ok', ['very', 'good,', 'ok']],
    ['ok (<em>very good</em>)', ['ok', '(very', 'good)']],
    ['<a-b><i>Go</i></a-b><!-- note -->!', ['Go!']],
  ])('%s', (html, expected) => {
    const { layers, items, texts } = split(html, 'words')
    expect(texts).toEqual(expected)
    expect(items.map((item) => item.style.getPropertyValue('--kui-i')))
      .toEqual(expected.map((_, index) => String(index)))
    expect(layers.decorative.querySelectorAll('.kui-split-item')).toHaveLength(expected.length)
    expect(layers.decorative.textContent).toBe(layers.srOnly.textContent)
    expect(layers.srOnly.querySelector('br')).toBeNull()
  })

  it('keeps the punctuation element and the word element styled as authored', () => {
    const { items } = split('<em>Hello</em><span class="dot">.</span>', 'words')
    expect(items).toHaveLength(1)
    expect(items[0]!.querySelector('em')!.textContent).toBe('Hello')
    expect(items[0]!.querySelector('.dot')!.textContent).toBe('.')
    expect(items[0]!.querySelector('em .dot')).toBeNull()
  })

  it.each([
    ['<em>one</em> — two', ['one', '—', 'two']],
    ['<em>one</em><br>…', ['one', '…']],
    ['<div>one</div>…', ['one', '…']],
    ['one<img alt="">!', ['one', '!']],
    ['<span>…</span>', ['…']],
  ])('does not attach across a space, break or picture: %s', (html, expected) => {
    expect(split(html, 'words').texts).toEqual(expected)
  })
})
