import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { presetFromDescriptor } from '../src/effects/catalog/descriptor-bindings.js'
import { generatedKeyframeTargets } from '../src/effects/catalog/track-css.js'
import {
  SCROLL_PRESET_DESCRIPTORS,
  SCROLL_PROGRESS_RING_TRACK,
  SCROLL_TRACK_SETS,
  parallaxEndpoint,
} from '../src/shared/scroll/tracks.js'
import {
  SCROLL_RANGE,
  VIEW_RANGE,
  VIEW_RANGE_NAMES,
  defaultAnimationRange,
  formatAnimationRange,
  formatRangeEdge,
  formatViewInset,
  resolveAnimationRange,
} from '../src/shared/scroll/ranges.js'
import { catalogRegistry } from './support/registry.js'

const scrollCss = readFileSync(join(process.cwd(), 'src/css/scroll.css'), 'utf8')
const registry = catalogRegistry()
const target = generatedKeyframeTargets()[7]!

describe('scroll — the eleven names', () => {
  const rows: Array<[string, string, string, Record<string, string> | undefined]> = [
    ['parallax-y', 'parallax', 'kui-parallax-y', undefined],
    ['parallax-x', 'parallax', 'kui-parallax-x', undefined],
    ['parallax-scale', 'parallax-scale', 'kui-parallax-scale', undefined],
    ['parallax-rotate', 'parallax-rotate', 'kui-parallax-rotate', undefined],
    ['depth-layer', 'parallax', 'kui-parallax-y', { distance: '200px' }],
    ['scroll-fade', 'scroll-fade', 'kui-scroll-fade', undefined],
    ['scroll-desaturate', 'desaturate', 'kui-desaturate', undefined],
    ['scroll-skew', 'skew', 'kui-scroll-skew', undefined],
    ['scroll-progress-bar', 'progress', 'kui-progress-x', undefined],
    ['scroll-progress-bar-y', 'progress', 'kui-progress-y', undefined],
    ['scroll-progress-ring', 'progress-stroke', 'kui-progress-ring', undefined],
  ]

  it('describes exactly these names, in catalog order', () => {
    expect(SCROLL_PRESET_DESCRIPTORS.map((preset) => preset.name)).toEqual(rows.map(([name]) => name))
  })

  it.each(rows)('%s plays %s/%s and registers unchanged', (name, primitive, track, params) => {
    const expected = { name, primitive, keyframes: track, ...(params ? { params } : {}) }
    const descriptor = SCROLL_PRESET_DESCRIPTORS.find((candidate) => candidate.name === name)!
    expect(presetFromDescriptor(descriptor)).toEqual(expected)
    expect(registry.resolve(name)!.preset).toEqual(expected)
    expect(registry.resolve(name)!.primitive.id).toBe(primitive)
  })
})

describe('scroll — primitives', () => {
  const properties = (id: string): Record<string, string> =>
    Object.fromEntries(Object.entries(registry.getPrimitive(id)!.parameters).map(([name, spec]) => [name, spec.cssProperty]))
  const timing = (id: string) => ({
    duration: `--kui-${id}-duration`,
    delay: `--kui-${id}-delay`,
    ease: `--kui-${id}-ease`,
    stagger: '--kui-stagger',
  })

  it('registers each primitive with namespaced timing properties and its own custom properties', () => {
    expect(properties('parallax')).toEqual({ ...timing('parallax'), distance: '--kui-distance' })
    expect(properties('parallax-scale')).toEqual({ ...timing('parallax-scale'), to: '--kui-to-scale', from: '--kui-from-scale' })
    expect(properties('parallax-rotate')).toEqual({ ...timing('parallax-rotate'), to: '--kui-to-angle', from: '--kui-from-angle' })
    expect(properties('scroll-fade')).toEqual({ ...timing('scroll-fade'), opacity: '--kui-from-opacity' })
    expect(properties('desaturate')).toEqual({ ...timing('desaturate'), from: '--kui-from-grayscale', to: '--kui-to-grayscale' })
    expect(properties('skew')).toEqual({ ...timing('skew'), from: '--kui-from-skew', to: '--kui-to-skew' })
    expect(properties('progress')).toEqual(timing('progress'))
    expect(properties('progress-stroke')).toEqual({ ...timing('progress-stroke'), length: '--kui-path-length' })
  })

  it('registers channels, timelines, activations, perf class and reduced-motion policy', () => {
    const facts = (id: string) => {
      const primitive = registry.getPrimitive(id)!
      return [primitive.channels, primitive.supportedTimelines, primitive.supportedActivations, primitive.perfClass, primitive.reducedMotion]
    }
    const pinned = ['view', 'scroll', 'pin']
    expect(facts('parallax')).toEqual([['translate'], pinned, ['manual'], 'compositor', 'disable'])
    expect(facts('parallax-scale')).toEqual([['scale'], pinned, ['manual'], 'compositor', 'disable'])
    expect(facts('parallax-rotate')).toEqual([['rotate'], pinned, ['manual'], 'compositor', 'disable'])
    expect(facts('scroll-fade')).toEqual([['opacity'], pinned, ['manual'], 'compositor', 'disable'])
    expect(facts('desaturate')).toEqual([['filter'], pinned, ['manual'], 'paint', 'disable'])
    expect(facts('skew')).toEqual([['skew'], pinned, ['manual'], 'compositor', 'disable'])
    expect(facts('progress')).toEqual([['scale', 'transform-origin'], ['scroll', 'view'], ['manual'], 'compositor', 'disable'])
    expect(facts('progress-stroke')).toEqual([['stroke'], ['scroll', 'view'], ['manual'], 'paint', 'disable'])
  })

  it('keeps the legacy-endpoint variant on the two parallax primitives only', () => {
    const withVariant = ['parallax', 'parallax-scale', 'parallax-rotate', 'scroll-fade', 'desaturate', 'skew', 'progress', 'progress-stroke']
      .filter((id) => registry.getPrimitive(id)!.variantFor)
    expect(withVariant).toEqual(['parallax-scale', 'parallax-rotate'])
  })
})

describe('scroll — parallaxEndpoint', () => {
  it('leaves the authored parameters alone when the alias is not written', () => {
    expect(parallaxEndpoint('scale', {})).toBeUndefined()
    expect(parallaxEndpoint('angle', { to: '5deg' })).toBeUndefined()
  })

  it('folds the alias into to: and drops it', () => {
    expect(parallaxEndpoint('scale', { scale: '2' })).toEqual({ params: { to: '2' } })
  })

  it('lets to: win over a conflicting alias and says so, keeping other parameters', () => {
    expect(parallaxEndpoint('scale', { scale: '2', to: '3', x: '1' })).toEqual({
      params: { to: '3', x: '1' },
      conflict: '"scale:2" conflicts with "to:3" — to: wins',
    })
  })

  it('is silent when the alias and to: agree', () => {
    expect(parallaxEndpoint('angle', { angle: '5deg', to: '5deg' })).toEqual({ params: { to: '5deg' } })
  })

  it('reaches the registry as the web variant, warning only on a conflict', () => {
    const variantFor = registry.getPrimitive('parallax-scale')!.variantFor!
    const warnings: string[] = []
    const warn = (message: string) => {
      warnings.push(message)
    }
    expect(variantFor({ name: 'parallax-scale', params: {} } as never, warn)).toEqual({})
    expect(variantFor({ name: 'parallax-scale', params: { scale: '2', to: '3' } } as never, warn)).toEqual({ params: { to: '3' } })
    expect(warnings).toEqual(['"scale:2" conflicts with "to:3" — to: wins'])
  })
})

describe('scroll — range defaults', () => {
  it('gives a scroll timeline the scroller offset and every other the view range', () => {
    expect(defaultAnimationRange('scroll')).toBe('0% 100%')
    expect(defaultAnimationRange('view')).toBe('entry 0% cover 60%')
    expect(defaultAnimationRange('time')).toBe('entry 0% cover 60%')
    expect(defaultAnimationRange('pin')).toBe('entry 0% cover 60%')
    expect(defaultAnimationRange('pointer')).toBe('entry 0% cover 60%')
    expect([SCROLL_RANGE, VIEW_RANGE]).toEqual(['0% 100%', 'entry 0% cover 60%'])
  })

  it('prefers an authored range and treats an empty one as none', () => {
    expect(resolveAnimationRange('', 'scroll')).toBe('0% 100%')
    expect(resolveAnimationRange(undefined, 'view')).toBe('entry 0% cover 60%')
    expect(resolveAnimationRange('a b', 'scroll')).toBe('a b')
  })

  it('names the view ranges', () => {
    expect(VIEW_RANGE_NAMES).toEqual(['cover', 'contain', 'entry', 'exit', 'entry-crossing', 'exit-crossing'])
  })

  it('formats edges and ranges', () => {
    expect(formatRangeEdge({ percent: 40 })).toBe('40%')
    expect(formatRangeEdge({ name: 'entry', percent: 0 })).toBe('entry 0%')
    expect(formatAnimationRange({ name: 'entry', percent: 0 }, { name: 'cover', percent: 60 })).toBe('entry 0% cover 60%')
    expect(formatAnimationRange({ percent: 10 }, { percent: 90 })).toBe('10% 90%')
  })

  it('formats view insets', () => {
    expect(formatViewInset(undefined)).toBe('')
    expect(formatViewInset('', '5%')).toBe('')
    expect(formatViewInset('10%')).toBe('10%')
    expect(formatViewInset('10%', '20%')).toBe('10% 20%')
  })
})

describe('scroll — generated keyframes', () => {
  const css: Record<string, string> = {
    'kui-parallax-y': '  @keyframes kui-parallax-y {\n    from {\n      translate: 0 calc(var(--kui-gate-distance, var(--kui-distance, 100px)) * -1);\n    }\n    to {\n      translate: 0 var(--kui-gate-distance, var(--kui-distance, 100px));\n    }\n  }',
    'kui-parallax-x': '  @keyframes kui-parallax-x {\n    from {\n      translate: calc(var(--kui-gate-distance, var(--kui-distance, 100px)) * -1) 0;\n    }\n    to {\n      translate: var(--kui-gate-distance, var(--kui-distance, 100px)) 0;\n    }\n  }',
    'kui-parallax-scale': '  @keyframes kui-parallax-scale {\n    from {\n      scale: var(--kui-from-scale, 1);\n    }\n    to {\n      scale: var(--kui-to-scale, 1.2);\n    }\n  }',
    'kui-parallax-rotate': '  @keyframes kui-parallax-rotate {\n    from {\n      rotate: var(--kui-gate-from-angle, var(--kui-from-angle, 0deg));\n    }\n    to {\n      rotate: var(--kui-to-angle, 12deg);\n    }\n  }',
    'kui-scroll-fade': '  @keyframes kui-scroll-fade {\n    from {\n      opacity: var(--kui-from-opacity, 0);\n    }\n    to {\n      opacity: 1;\n    }\n  }',
    'kui-desaturate': '  @keyframes kui-desaturate {\n    from {\n      filter: grayscale(var(--kui-from-grayscale, 100%));\n    }\n    to {\n      filter: grayscale(var(--kui-to-grayscale, 0%));\n    }\n  }',
    'kui-scroll-skew': '  @keyframes kui-scroll-skew {\n    from {\n      transform: skewY(var(--kui-from-skew, 8deg));\n    }\n    to {\n      transform: skewY(var(--kui-to-skew, 0deg));\n    }\n  }',
    'kui-progress-x': '  @keyframes kui-progress-x {\n    from {\n      scale: 0 1;\n    }\n    to {\n      scale: 1 1;\n    }\n  }',
    'kui-progress-y': '  @keyframes kui-progress-y {\n    from {\n      scale: 1 0;\n    }\n    to {\n      scale: 1 1;\n    }\n  }',
    'kui-progress-ring': '  @keyframes kui-progress-ring {\n    from {\n      stroke-dashoffset: var(--kui-path-length, 100);\n    }\n    to {\n      stroke-dashoffset: 0;\n    }\n  }',
  }

  it('generates scroll.css last, with exactly the ten scroll tracks in order', () => {
    expect(generatedKeyframeTargets().at(-1)!.file).toBe('src/css/scroll.css')
    expect(target.file).toBe('src/css/scroll.css')
    expect(Object.keys(target.blocks)).toEqual(Object.keys(css))
    expect(SCROLL_TRACK_SETS.flatMap((set) => set.tracks.map((track) => track.id))).toEqual(Object.keys(css))
    expect(SCROLL_PROGRESS_RING_TRACK.id).toBe('kui-progress-ring')
  })

  it.each(Object.entries(css))('%s is written byte for byte, once, in scroll.css', (id, block) => {
    expect(target.blocks[id]).toBe(block)
    expect(scrollCss.split(`@keyframes ${id} {`).length).toBe(2)
    expect(scrollCss).toContain(block)
  })
})
