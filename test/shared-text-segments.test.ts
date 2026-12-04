import { describe, expect, it } from 'vitest'
import { bucketByLine, LINE_TOLERANCE_PX, segmentGraphemes, segmentWords } from '../src/shared/text/segments.js'
import type { SegmenterFactory } from '../src/shared/text/segments.js'

// What the web passes in; the shared module never reads `Intl` itself.
const intl: SegmenterFactory = (granularity) => new Intl.Segmenter(undefined, { granularity })

describe('segmentGraphemes', () => {
  it('keeps a ZWJ emoji family, a flag and a letter plus combining mark whole', () => {
    expect(segmentGraphemes('a👩‍👩‍👧‍👦b', intl)).toEqual(['a', '👩‍👩‍👧‍👦', 'b'])
    expect(segmentGraphemes('🇯🇵', intl)).toEqual(['🇯🇵'])
    expect(segmentGraphemes('éx', intl)).toEqual(['é', 'x'])
  })

  it('returns whitespace graphemes as their own entries and CRLF as one', () => {
    expect(segmentGraphemes('a b\r\nc', intl)).toEqual(['a', ' ', 'b', '\r\n', 'c'])
  })

  it('returns nothing for the empty string', () => {
    expect(segmentGraphemes('', intl)).toEqual([])
  })

  it('asks the factory for grapheme granularity', () => {
    const asked: string[] = []
    segmentGraphemes('x', (granularity) => {
      asked.push(granularity)
      return intl(granularity)
    })
    expect(asked).toEqual(['grapheme'])
  })
})

describe('segmentWords', () => {
  it('separates words from the space and punctuation between them, keeping multi-space runs', () => {
    expect(segmentWords('Hi,  world!', intl)).toEqual([
      { text: 'Hi', isWord: true },
      { text: ',', isWord: false },
      { text: '  ', isWord: false },
      { text: 'world', isWord: true },
      { text: '!', isWord: false },
    ])
  })

  it('treats a segment the engine does not flag as word-like as not a word', () => {
    const bare: SegmenterFactory = () => ({ segment: () => [{ segment: 'x' }, { segment: 'y', isWordLike: true }] })
    expect(segmentWords('xy', bare)).toEqual([
      { text: 'x', isWord: false },
      { text: 'y', isWord: true },
    ])
  })

  it('asks the factory for word granularity', () => {
    const asked: string[] = []
    segmentWords('x', (granularity) => {
      asked.push(granularity)
      return intl(granularity)
    })
    expect(asked).toEqual(['word'])
  })
})

describe('bucketByLine', () => {
  it('starts a new line when the measured top moves', () => {
    expect(bucketByLine(['a', 'b', 'c', 'd'], [0, 0, 24, 48])).toEqual([['a', 'b'], ['c'], ['d']])
  })

  it('keeps ties and sub-pixel differences on one line, and splits just past the tolerance', () => {
    expect(LINE_TOLERANCE_PX).toBe(1)
    expect(bucketByLine(['a', 'b', 'c'], [10, 10, 10.9])).toEqual([['a', 'b', 'c']])
    expect(bucketByLine(['a', 'b'], [10, 11])).toEqual([['a', 'b']])
    expect(bucketByLine(['a', 'b'], [10, 11.5])).toEqual([['a'], ['b']])
  })

  it('compares each top with the line it joins, not with the previous item', () => {
    expect(bucketByLine(['a', 'b', 'c'], [0, 0.8, 1.6])).toEqual([['a', 'b'], ['c']])
  })

  it('honours an explicit tolerance, including zero and a looser one', () => {
    expect(bucketByLine(['a', 'b'], [10, 10.5], 0)).toEqual([['a'], ['b']])
    expect(bucketByLine(['a', 'b'], [10, 15], 6)).toEqual([['a', 'b']])
  })

  it('puts unmeasured items on the current line, and an unmeasured lead on a line of its own before the first measured item', () => {
    expect(bucketByLine(['s', 'a', 'sp', 'b'], [null, 0, null, 30])).toEqual([['s'], ['a', 'sp'], ['b']])
    expect(bucketByLine(['s1', 's2'], [null, null])).toEqual([['s1', 's2']])
  })

  it('treats a missing top as unmeasured', () => {
    expect(bucketByLine(['a', 'b'], [5])).toEqual([['a', 'b']])
  })

  it('can return a line returning to an earlier top as a new line', () => {
    expect(bucketByLine(['a', 'b', 'c'], [0, 20, 0])).toEqual([['a'], ['b'], ['c']])
  })

  it('returns no lines for no items', () => {
    expect(bucketByLine([], [])).toEqual([])
  })
})
