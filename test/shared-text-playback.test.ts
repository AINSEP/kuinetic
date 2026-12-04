import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { presetFromDescriptor } from '../src/effects/catalog/descriptor-bindings.js'
import { TEXT_JS_PRESETS } from '../src/effects/catalog/text.js'
import { generatedKeyframeTargets, trackKeyframesCss } from '../src/effects/catalog/track-css.js'
import {
  CARET_BLINK_TRACK,
  PLAYBACK_PRESET_DESCRIPTORS,
  PLAYBACK_TRACK_SETS,
  SCATTER_MS,
  SCATTER_PROPERTIES,
  SCRAMBLE_CHARSETS,
  SCRAMBLE_TEXT_DESCRIPTOR,
  TYPEWRITER_DESCRIPTOR,
  TYPEWRITER_SCATTER_CHANNELS,
  TYPEWRITER_SCATTER_TRACK,
  WORD_CYCLER_DESCRIPTOR,
  WORD_CYCLER_TRANSITION,
  WORD_SWAP_MS,
  naturalTypeDelay,
  nextTypeState,
  nextWordIndex,
  scatterOffset,
  scrambleCycleTick,
  scrambleTick,
  scrambledFrame,
  typewriterTick,
} from '../src/shared/text/playback.js'
import type { ScrambleCycleState, TypewriterState } from '../src/shared/text/playback.js'
import { catalogRegistry } from './support/registry.js'

const textCss = readFileSync(join(process.cwd(), 'src/css/text.css'), 'utf8')
const registry = catalogRegistry()
const cssProperties = (id: string): Record<string, string> =>
  Object.fromEntries(Object.entries(registry.getPrimitive(id)!.parameters).map(([name, spec]) => [name, spec.cssProperty]))

describe('typewriter, scramble-text and word-cycler descriptors', () => {
  it('share the registered channel claims, including the subtree', () => {
    expect(TYPEWRITER_DESCRIPTOR.channels).toEqual(['clip', 'content', 'subtree'])
    expect(SCRAMBLE_TEXT_DESCRIPTOR.channels).toEqual(['content', 'min-width', 'min-height', 'subtree'])
    expect(WORD_CYCLER_DESCRIPTOR.channels).toEqual(['content', 'opacity', 'discrete', 'subtree'])
    expect(registry.getPrimitive('typewriter')!.channels).toEqual(['clip', 'content', 'subtree'])
    expect(registry.getPrimitive('scramble-text')!.channels).toEqual(['content', 'min-width', 'min-height', 'subtree'])
    expect(registry.getPrimitive('word-cycler')!.channels).toEqual(['content', 'opacity', 'discrete', 'subtree'])
    for (const id of ['typewriter', 'scramble-text', 'word-cycler']) {
      expect(registry.getPrimitive(id)!.perfClass).toBe('continuous')
      expect(registry.getPrimitive(id)!.renderer).toBe('javascript')
    }
    expect(registry.getPrimitive('typewriter')!.repeatable).toBe(true)
    expect(registry.getPrimitive('scramble-text')!.repeatable).toBe(true)
    expect(registry.getPrimitive('word-cycler')!.repeatable).toBeUndefined()
  })

  it('swaps the clip for translate, rotate and opacity when the erase scatters', () => {
    const variant = registry.getPrimitive('typewriter')!.variantFor!
    expect(TYPEWRITER_SCATTER_CHANNELS).toEqual(['translate', 'rotate', 'opacity'])
    expect(variant({ params: { erase: 'scatter' } } as never, () => {})).toEqual({ channels: ['translate', 'rotate', 'opacity'] })
    expect(variant({ params: { erase: 'delete' } } as never, () => {})).toEqual({})
  })

  it('keeps the declared parameter order, and the registry namespaces only the delay', () => {
    expect(Object.keys(TYPEWRITER_DESCRIPTOR.parameters)).toEqual(['rhythm', 'erase', 'words', 'interval', 'step', 'loop', 'delay'])
    expect(cssProperties('typewriter')).toEqual({
      rhythm: '--kui-typewriter-rhythm',
      erase: '--kui-typewriter-erase',
      words: '--kui-words',
      interval: '--kui-interval',
      step: '--kui-step',
      loop: '--kui-loop',
      delay: '--kui-typewriter-delay',
    })
    expect(Object.keys(SCRAMBLE_TEXT_DESCRIPTOR.parameters)).toEqual(['step', 'delay', 'revealEvery', 'charset'])
    expect(cssProperties('scramble-text')).toEqual({
      step: '--kui-step',
      delay: '--kui-scramble-text-delay',
      revealEvery: '--kui-reveal-every',
      charset: '--kui-charset',
    })
    expect(Object.keys(WORD_CYCLER_DESCRIPTOR.parameters)).toEqual(['swap', 'from', 'step', 'words', 'interval', 'delay'])
    expect(cssProperties('word-cycler')).toEqual({
      swap: '--kui-word-swap',
      from: '--kui-resolve-order',
      step: '--kui-step',
      words: '--kui-words',
      interval: '--kui-interval',
      delay: '--kui-word-cycler-delay',
    })
    expect(registry.getPrimitive('typewriter')!.parameters.interval!.default).toBe('1500ms')
    expect(registry.getPrimitive('word-cycler')!.parameters.interval!.default).toBe('2200ms')
    expect(registry.getPrimitive('scramble-text')!.parameters.charset!.keywords).toEqual(['upper', 'binary', 'symbols'])
  })
})

describe('typing, scrambling and cycling presets', () => {
  const rows: Array<[string, string, Record<string, string> | undefined, boolean]> = [
    ['typewriter', 'typewriter', { loop: 'false' }, true],
    ['typewriter-loop', 'typewriter', { loop: 'true' }, true],
    ['scramble', 'scramble-text', { charset: 'upper' }, true],
    ['decode', 'scramble-text', { charset: 'binary' }, true],
    ['glitch', 'scramble-text', { charset: 'symbols' }, true],
    ['word-cycler', 'word-cycler', undefined, false],
  ]

  it('describes exactly these names in catalog order, as the last six JS presets', () => {
    expect(PLAYBACK_PRESET_DESCRIPTORS.map((preset) => preset.name)).toEqual(rows.map(([name]) => name))
    expect(TEXT_JS_PRESETS.slice(-rows.length).map((preset) => preset.name)).toEqual(rows.map(([name]) => name))
  })

  it.each(rows)('%s plays %s', (name, primitive, params, cloak) => {
    const descriptor = PLAYBACK_PRESET_DESCRIPTORS.find((candidate) => candidate.name === name)!
    expect(descriptor.track).toBeUndefined()
    const expected = { name, primitive, ...(params ? { params } : {}), ...(cloak ? { cloak: true } : {}) }
    expect(presetFromDescriptor(descriptor)).toEqual(expected)
    const registered = TEXT_JS_PRESETS.find((preset) => preset.name === name)!
    expect(registered).toEqual(
      name === 'word-cycler'
        ? { ...expected, transitions: [{ property: 'opacity', duration: '150ms', easing: 'ease-out' }] }
        : expected,
    )
  })

  it('keeps the cycler swap transition and the timer constants', () => {
    expect(WORD_CYCLER_TRANSITION).toEqual({ property: 'opacity', duration: '150ms', easing: 'ease-out' })
    expect([WORD_SWAP_MS, SCATTER_MS]).toEqual([150, 400])
  })
})

describe('nextTypeState', () => {
  it('types forward one grapheme a tick and stops at the end when not looping', () => {
    expect(nextTypeState({ index: 0, deleting: false }, 3, false)).toEqual({ index: 1, deleting: false, done: false })
    expect(nextTypeState({ index: 1, deleting: false }, 3, false)).toEqual({ index: 2, deleting: false, done: false })
    expect(nextTypeState({ index: 2, deleting: false }, 3, false)).toEqual({ index: 3, deleting: false, done: true })
  })

  it('turns around at the end when looping, deletes back to zero, then types again', () => {
    expect(nextTypeState({ index: 2, deleting: false }, 3, true)).toEqual({ index: 3, deleting: true, done: false })
    expect(nextTypeState({ index: 3, deleting: true }, 3, true)).toEqual({ index: 2, deleting: true, done: false })
    expect(nextTypeState({ index: 2, deleting: true }, 3, true)).toEqual({ index: 1, deleting: true, done: false })
    expect(nextTypeState({ index: 1, deleting: true }, 3, true)).toEqual({ index: 0, deleting: false, done: false })
    expect(nextTypeState({ index: 0, deleting: false }, 3, true)).toEqual({ index: 1, deleting: false, done: false })
  })

  it('finishes a one-grapheme string on its first tick', () => {
    expect(nextTypeState({ index: 0, deleting: false }, 1, false)).toEqual({ index: 1, deleting: false, done: true })
  })
})

describe('naturalTypeDelay', () => {
  const text = [...'Hi, there. ok!']

  it('lengthens after sentence and clause punctuation', () => {
    expect(naturalTypeDelay(text, 3, 55)).toBe(99)
    expect(naturalTypeDelay(text, 4, 55)).toBeCloseTo(61.05)
    expect(naturalTypeDelay(text, 10, 55)).toBe(165)
    expect(naturalTypeDelay(text, 14, 55)).toBe(165)
  })

  it('varies deterministically within five count residues otherwise', () => {
    expect([1, 2, 5, 6, 7].map((count) => naturalTypeDelay(text, count, 55))).toEqual([54.45, 67.65, 41.25, 54.45, 67.65])
    expect(naturalTypeDelay(text, 8, 55)).toBeCloseTo(47.85)
  })

  it('never drops below one millisecond, and treats a missing grapheme as plain', () => {
    expect(naturalTypeDelay(['a'], 1, 0)).toBe(1)
    expect(naturalTypeDelay(['.'], 1, 0)).toBe(1)
    expect(naturalTypeDelay([','], 1, 0)).toBe(1)
    expect(naturalTypeDelay([], 0, 100)).toBe(75)
  })
})

describe('scrambledFrame', () => {
  const sequence = (values: number[]): (() => number) => {
    let at = 0
    return () => values[at++ % values.length]!
  }

  it('draws unresolved graphemes from the injected random, exactly', () => {
    expect(scrambledFrame([...'ab cdef'], 1, 'XYZ', sequence([0, 0.5, 0.99, 0.25, 0.75, 0.1, 0.6]))).toBe('aX YZXZ')
    expect(scrambledFrame([...'abcd'], 1, '01', sequence([0, 0.5, 0.99, 0.25]), [2, 0, 1, 3])).toBe('0b11')
  })

  it('keeps resolved graphemes and whitespace, and falls back when the charset is empty', () => {
    expect(scrambledFrame([...'ab'], 2, 'XYZ', () => 0)).toBe('ab')
    expect(scrambledFrame(['a', ' ', 'b'], 0, 'XYZ', () => 0)).toBe('X X')
    expect(scrambledFrame([...'ab'], 0, '', () => 0)).toBe('ab')
  })

  it('defaults to Math.random', () => {
    const frame = scrambledFrame([...'abcdef'], 0, SCRAMBLE_CHARSETS.binary!)
    expect(frame).toMatch(/^[01]{6}$/)
  })

  it('has the three charsets the presets name', () => {
    expect(Object.keys(SCRAMBLE_CHARSETS)).toEqual(['upper', 'binary', 'symbols'])
    expect(SCRAMBLE_CHARSETS.symbols).toBe('!<>-_\\/[]{}=+*^?#~')
  })
})

describe('typewriterTick', () => {
  const start: TypewriterState = { index: 0, deleting: false, wordIndex: 0, rest: 0 }
  const run = (input: Parameters<typeof typewriterTick>[1], ticks: number): unknown[] => {
    let state = start
    return Array.from({ length: ticks }, () => {
      const tick = typewriterTick(state, input)
      state = tick.state
      return [state.index, state.deleting, state.wordIndex, state.rest, tick.render, tick.done]
    })
  }

  it('types one text through and is done on its last keystroke', () => {
    expect(run({ totals: [3], hasWords: false, loop: false, stepMs: 50, intervalMs: 0 }, 3)).toEqual([
      [1, false, 0, 0, true, false],
      [2, false, 0, 0, true, false],
      [3, false, 0, 0, true, true],
    ])
  })

  it('cycles a word list: holds each finished word for the interval, then erases into the next', () => {
    expect(run({ totals: [3, 2], hasWords: true, loop: true, stepMs: 50, intervalMs: 100 }, 14)).toEqual([
      [1, false, 0, 0, true, false],
      [2, false, 0, 0, true, false],
      [3, true, 0, 100, true, false],
      [3, true, 0, 50, false, false],
      [3, true, 0, 0, false, false],
      [2, true, 0, 0, true, false],
      [1, true, 0, 0, true, false],
      [0, false, 1, 0, true, false],
      [1, false, 1, 0, true, false],
      [2, true, 1, 100, true, false],
      [2, true, 1, 50, false, false],
      [2, true, 1, 0, false, false],
      [1, true, 1, 0, true, false],
      [0, false, 0, 0, true, false],
    ])
  })

  it('does not take a hold for a lone text that loops, and treats a missing total as empty', () => {
    expect(run({ totals: [2], hasWords: false, loop: true, stepMs: 50, intervalMs: 100 }, 3)).toEqual([
      [1, false, 0, 0, true, false],
      [2, true, 0, 0, true, false],
      [1, true, 0, 0, true, false],
    ])
    expect(typewriterTick(start, { totals: [], hasWords: false, loop: false, stepMs: 1, intervalMs: 0 }).done).toBe(true)
  })
})

describe('scrambleTick', () => {
  it('resolves one more grapheme every revealEvery ticks and reports when all are resolved', () => {
    let state: { ticks: number; resolved: number } = { ticks: 0, resolved: 0 }
    const seen = Array.from({ length: 4 }, () => {
      const step = scrambleTick(state, 2, 2)
      state = step
      return [step.ticks, step.resolved, step.done]
    })
    expect(seen).toEqual([
      [1, 0, false],
      [2, 1, false],
      [3, 1, false],
      [4, 2, true],
    ])
    expect(scrambleTick({ ticks: 0, resolved: 0 }, 1, 1)).toEqual({ ticks: 1, resolved: 1, done: true })
  })
})

describe('scrambleCycleTick', () => {
  it('resolves a word in, holds it, resolves it out and hands over to the next word', () => {
    let state: ScrambleCycleState = { index: 0, resolved: 0, outgoing: false, rest: 0 }
    const seen = Array.from({ length: 16 }, () => {
      const tick = scrambleCycleTick(state, [2, 3], 50, 100)
      state = tick.state
      return [state.index, state.resolved, state.outgoing, state.rest, tick.render, tick.wordChanged]
    })
    expect(seen).toEqual([
      [0, 1, false, 0, true, false],
      [0, 2, true, 100, true, false],
      [0, 2, true, 50, false, false],
      [0, 2, true, 0, false, false],
      [0, 1, true, 0, true, false],
      [0, 0, true, 0, true, false],
      [1, 0, false, 0, true, true],
      [1, 1, false, 0, true, false],
      [1, 2, false, 0, true, false],
      [1, 3, true, 100, true, false],
      [1, 3, true, 50, false, false],
      [1, 3, true, 0, false, false],
      [1, 2, true, 0, true, false],
      [1, 1, true, 0, true, false],
      [1, 0, true, 0, true, false],
      [0, 0, false, 0, true, true],
    ])
  })

  it('treats a missing count as nothing to resolve', () => {
    expect(scrambleCycleTick({ index: 0, resolved: 0, outgoing: false, rest: 0 }, [], 50, 10).state).toEqual({
      index: 0,
      resolved: 1,
      outgoing: true,
      rest: 10,
    })
  })
})

describe('nextWordIndex and scatterOffset', () => {
  it('wraps, and never divides by zero', () => {
    expect([nextWordIndex(0, 3), nextWordIndex(2, 3), nextWordIndex(0, 0), nextWordIndex(5, 1)]).toEqual([1, 0, 0, 0])
  })

  it('scatters deterministically', () => {
    expect([0, 1, 2, 3].map(scatterOffset)).toEqual([
      { x: -1.75, y: -1.8, rotate: -54 },
      { x: 0.35, y: 1.35, rotate: -27 },
      { x: -1.4, y: 0.45, rotate: 0 },
      { x: 0.7, y: -0.45, rotate: 27 },
    ])
    expect(scatterOffset(4).x).toBeCloseTo(-1.05)
    expect(SCATTER_PROPERTIES).toEqual({ x: '--kui-scatter-x', y: '--kui-scatter-y', rotate: '--kui-scatter-rotate' })
  })
})

describe('typewriter keyframes — generated in place', () => {
  const expected: Array<[string, string]> = [
    ['kui-typewriter-scatter', `  @keyframes kui-typewriter-scatter {
    to {
      translate: var(--kui-scatter-x) var(--kui-scatter-y);
      rotate: var(--kui-scatter-rotate);
      opacity: 0;
    }
  }`],
    ['kui-caret-blink', `  @keyframes kui-caret-blink {
    50% {
      opacity: 0;
    }
  }`],
  ]
  const target = (): Record<string, string> => generatedKeyframeTargets().find((target) => target.file === 'src/css/text.css')!.blocks

  it.each(expected)('%s renders to exactly the bytes text.css ships', (id, css) => {
    expect(target()[id]).toBe(css)
    expect(textCss.split(`@keyframes ${id} {`)).toHaveLength(2)
    expect(textCss).toContain(css)
  })

  it('renders both against the typewriter, neither reading a parameter', () => {
    const tracks = PLAYBACK_TRACK_SETS.flatMap(({ primitive, tracks: set }) => {
      expect(primitive).toBe(TYPEWRITER_DESCRIPTOR)
      return set.map((track) => trackKeyframesCss(track, primitive.parameters))
    })
    expect(tracks).toEqual(expected.map(([, css]) => css))
    expect(PLAYBACK_TRACK_SETS[0]!.tracks).toEqual([TYPEWRITER_SCATTER_TRACK, CARET_BLINK_TRACK])
  })
})
