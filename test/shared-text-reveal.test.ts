import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { presetFromDescriptor } from '../src/effects/catalog/descriptor-bindings.js'
import { splitRevealFinishMs as webFinishMs } from '../src/effects/catalog/text-shared.js'
import { TEXT_JS_PRESETS, TEXT_JS_PRIMITIVES } from '../src/effects/catalog/text.js'
import { generatedKeyframeTargets, trackKeyframesCss } from '../src/effects/catalog/track-css.js'
import {
  CHARS_STAGGER,
  LINES_STAGGER,
  SPLIT_PRESET_DESCRIPTORS,
  SPLIT_TEXT_DESCRIPTOR,
  SPLIT_TEXT_MOTION_DESCRIPTOR,
  SPLIT_TRACK_SETS,
  WORDS_STAGGER,
  splitRevealFinishMs,
} from '../src/shared/text/reveal.js'
import { catalogRegistry } from './support/registry.js'
import { createParams } from '../src/core/js-params.js'

const textCss = readFileSync(join(process.cwd(), 'src/css/text.css'), 'utf8')
const registry = catalogRegistry()

describe('split-text and split-text-motion descriptors', () => {
  it('describes the two primitives and registers them unchanged', () => {
    expect(SPLIT_TEXT_DESCRIPTOR.channels).toEqual(['opacity', 'translate', 'clip', 'content', 'subtree'])
    expect(SPLIT_TEXT_MOTION_DESCRIPTOR.channels).toEqual(['translate', 'rotate', 'content', 'subtree'])
    expect(SPLIT_TEXT_DESCRIPTOR.perfClass).toBeUndefined()
    expect(SPLIT_TEXT_MOTION_DESCRIPTOR.perfClass).toBe('continuous')

    const split = registry.getPrimitive('split-text')!
    expect(split.channels).toEqual(['opacity', 'translate', 'clip', 'content', 'subtree'])
    expect(split.renderer).toBe('javascript')
    expect(split.repeatable).toBe(true)
    expect(split.perfClass).toBe('dom-transform')
    const motion = registry.getPrimitive('split-text-motion')!
    expect(motion.channels).toEqual(['translate', 'rotate', 'content', 'subtree'])
    expect(motion.repeatable).toBeUndefined()
    expect(motion.perfClass).toBe('continuous')
  })

  it('keeps the declared parameter order, and the registry namespaces only the timing properties', () => {
    const split = registry.getPrimitive('split-text')!.parameters
    expect(Object.keys(SPLIT_TEXT_DESCRIPTOR.parameters)).toEqual(['hold', 'duration', 'delay', 'ease', 'stagger', 'unit', 'direction'])
    expect(Object.keys(split)).toEqual(Object.keys(SPLIT_TEXT_DESCRIPTOR.parameters))
    expect(Object.fromEntries(Object.entries(split).map(([name, spec]) => [name, spec.cssProperty]))).toEqual({
      hold: '--kui-split-hold',
      duration: '--kui-split-text-duration',
      delay: '--kui-split-text-delay',
      ease: '--kui-split-text-ease',
      stagger: '--kui-stagger',
      unit: '--kui-unit',
      direction: '--kui-direction',
    })
    expect(split.direction!.keywords).toEqual(['fade', 'up', 'down', 'mask', 'rise-mask'])
    expect(split.unit!.keywords).toEqual(['chars', 'words', 'lines'])

    const motion = registry.getPrimitive('split-text-motion')!.parameters
    expect(Object.keys(SPLIT_TEXT_MOTION_DESCRIPTOR.parameters)).toEqual(['stagger', 'delay', 'motion'])
    expect(Object.fromEntries(Object.entries(motion).map(([name, spec]) => [name, spec.cssProperty]))).toEqual({
      stagger: '--kui-stagger',
      delay: '--kui-split-text-motion-delay',
      motion: '--kui-motion',
    })
    expect(motion.stagger!.default).toBe('40ms')
    expect(motion.motion!.keywords).toEqual(['wave', 'jitter'])
  })

  it('is the primitive list the catalog hands the registry', () => {
    expect(TEXT_JS_PRIMITIVES.map((primitive) => primitive.id)).toEqual([
      'split-text',
      'split-text-motion',
      'typewriter',
      'scramble-text',
      'word-cycler',
    ])
  })
})

describe('split-text presets', () => {
  const rows: Array<[string, string, Record<string, string>, boolean]> = [
    ['split-chars', 'split-text', { unit: 'chars', direction: 'fade', stagger: '30ms' }, true],
    ['split-words', 'split-text', { unit: 'words', direction: 'fade', stagger: '90ms' }, true],
    ['split-lines', 'split-text', { unit: 'lines', direction: 'fade', stagger: '160ms' }, true],
    ['text-reveal-up', 'split-text', { unit: 'words', direction: 'up', stagger: '90ms' }, true],
    ['text-reveal-down', 'split-text', { unit: 'words', direction: 'down', stagger: '90ms' }, true],
    ['text-reveal-mask', 'split-text', { unit: 'lines', direction: 'mask', stagger: '160ms' }, true],
    ['text-wave', 'split-text-motion', { motion: 'wave' }, false],
    ['text-jitter', 'split-text-motion', { motion: 'jitter' }, false],
  ]

  it('describes exactly these names in catalog order and registers them as the first JS presets', () => {
    expect(SPLIT_PRESET_DESCRIPTORS.map((preset) => preset.name)).toEqual(rows.map(([name]) => name))
    expect(TEXT_JS_PRESETS.slice(0, rows.length).map((preset) => preset.name)).toEqual(rows.map(([name]) => name))
    expect(TEXT_JS_PRESETS.slice(rows.length).map((preset) => preset.name)).toEqual([
      'typewriter',
      'typewriter-loop',
      'scramble',
      'decode',
      'glitch',
      'word-cycler',
    ])
  })

  it.each(rows)('%s plays %s with its stagger and cloak', (name, primitive, params, cloak) => {
    const descriptor = SPLIT_PRESET_DESCRIPTORS.find((candidate) => candidate.name === name)!
    expect(descriptor.primitive).toBe(primitive)
    expect(descriptor.params).toEqual(params)
    expect(descriptor.track).toBeUndefined()
    const expected = { name, primitive, params, ...(cloak ? { cloak: true } : {}) }
    expect(presetFromDescriptor(descriptor)).toEqual(expected)
    expect(TEXT_JS_PRESETS.find((preset) => preset.name === name)).toEqual(expected)
  })

  it('exposes the three per-unit staggers', () => {
    expect([CHARS_STAGGER, WORDS_STAGGER, LINES_STAGGER]).toEqual(['30ms', '90ms', '160ms'])
  })
})

describe('splitRevealFinishMs', () => {
  const timing = { durationMs: 500, delayMs: 100, staggerMs: 30 }

  it('is zero when there is nothing to split', () => {
    expect(splitRevealFinishMs(timing, 0)).toBe(0)
  })

  it('is the delay plus the last item stagger plus its own duration', () => {
    expect(splitRevealFinishMs(timing, 1)).toBe(600)
    expect(splitRevealFinishMs(timing, 5)).toBe(720)
    expect(splitRevealFinishMs({ durationMs: 0, delayMs: 0, staggerMs: 0 }, 3)).toBe(0)
  })

  it('is what the web wrapper computes from resolved parameters', () => {
    expect(webFinishMs(createParams({}), 0)).toBe(0)
    expect(webFinishMs(createParams({}), 4)).toBe(0 + 3 * 30 + 500)
    expect(webFinishMs(createParams({ stagger: '100ms', duration: '1s', delay: '200ms' }), 3)).toBe(200 + 2 * 100 + 1000)
    expect(webFinishMs(createParams({ duration: '1s', delay: '200ms' }, { durationMs: 50, delayMs: 10 }), 2)).toBe(10 + 30 + 50)
  })
})

describe('split keyframes — generated in place', () => {
  const expected: Array<[string, string]> = [
    ['kui-split-reveal-fade', `  @keyframes kui-split-reveal-fade {
    from {
      opacity: 0;
    }
  }`],
    ['kui-split-reveal-up', `  @keyframes kui-split-reveal-up {
    from {
      opacity: 0;
      translate: 0 0.6em;
    }
  }`],
    ['kui-split-reveal-down', `  @keyframes kui-split-reveal-down {
    from {
      opacity: 0;
      translate: 0 -0.6em;
    }
  }`],
    ['kui-split-reveal-mask', `  @keyframes kui-split-reveal-mask {
    from {
      opacity: 0;
      clip-path: inset(0 0 100% 0);
    }
    to {
      clip-path: inset(0 0 0 0);
    }
  }`],
    ['kui-split-rise-mask', `  @keyframes kui-split-rise-mask {
    from {
      translate: 0 120%;
    }
    to {
      translate: 0 0;
    }
  }`],
    ['kui-split-wave', `  @keyframes kui-split-wave {
    0%,
    100% {
      translate: 0 0;
    }
    50% {
      translate: 0 -0.35em;
    }
  }`],
    ['kui-split-jitter', `  @keyframes kui-split-jitter {
    from {
      translate: 0 0;
      rotate: 0deg;
    }
    to {
      translate: 0 0.08em;
      rotate: 3deg;
    }
  }`],
  ]

  const target = (): Record<string, string> => generatedKeyframeTargets().find((target) => target.file === 'src/css/text.css')!.blocks

  it('appends the seven tracks to the text.css target after the styling tracks, then the typing ones', () => {
    expect(Object.keys(target()).slice(-9, -2)).toEqual(expected.map(([id]) => id))
    expect(Object.keys(target()).slice(-2)).toEqual(['kui-typewriter-scatter', 'kui-caret-blink'])
    expect(Object.keys(target())).toHaveLength(21)
  })

  it.each(expected)('%s renders to exactly the bytes text.css ships', (id, css) => {
    expect(target()[id]).toBe(css)
    expect(textCss.split(`@keyframes ${id} {`)).toHaveLength(2)
    expect(textCss).toContain(css)
  })

  it('renders every track against the primitive that plays it, none reading a parameter', () => {
    const tracks = SPLIT_TRACK_SETS.flatMap(({ primitive, tracks: set }) =>
      set.map((track) => trackKeyframesCss(track, primitive.parameters)),
    )
    expect(tracks).toEqual(expected.map(([, css]) => css))
    expect(tracks.join('')).not.toContain('var(')
  })
})
