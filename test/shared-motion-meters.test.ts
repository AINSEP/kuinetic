import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { presetFromDescriptor } from '../src/effects/catalog/descriptor-bindings.js'
import { METER_PRESETS, METER_PRIMITIVES } from '../src/effects/catalog/numbers.js'
import { generatedKeyframeTargets } from '../src/effects/catalog/track-css.js'
import {
  METER_BAR_DESCRIPTOR,
  METER_PRESET_DESCRIPTORS,
  METER_TRACK_SETS,
  PROGRESS_RING_TRACK,
  STROKE_SWEEP_DESCRIPTOR,
} from '../src/shared/motion/meters.js'
import { catalogRegistry } from './support/registry.js'

const read = (file: string): string => readFileSync(join(process.cwd(), file), 'utf8')
const numbersCss = read('src/css/numbers.css')
const scrollCss = read('src/css/scroll.css')
const registry = catalogRegistry()
const blocks = generatedKeyframeTargets().find((target) => target.file === 'src/css/numbers.css')!.blocks

describe('meters — the seven names', () => {
  const rows: Array<[string, string, string, boolean]> = [
    ['progress-ring', 'stroke-sweep', 'kui-progress-ring', true],
    ['gauge-sweep', 'stroke-sweep', 'kui-gauge-sweep', true],
    ['donut-sweep', 'stroke-sweep', 'kui-donut-sweep', true],
    ['sparkline-draw', 'stroke-sweep', 'kui-sparkline-draw', true],
    ['progress-bar', 'meter-bar', 'kui-progress-bar', true],
    ['progress-segments', 'meter-segments', 'kui-progress-segments', false],
    ['star-rating-fill', 'meter-stars', 'kui-star-rating-fill', true],
  ]

  it('describes and registers exactly these names, in catalog order', () => {
    expect(METER_PRESET_DESCRIPTORS.map((preset) => preset.name)).toEqual(rows.map(([name]) => name))
    expect(METER_PRESETS.map((preset) => preset.name)).toEqual(rows.map(([name]) => name))
  })

  it.each(rows)('%s plays %s/%s and registers unchanged', (name, primitive, track, cloak) => {
    const expected = { name, primitive, keyframes: track, ...(cloak ? { cloak } : {}) }
    const descriptor = METER_PRESET_DESCRIPTORS.find((candidate) => candidate.name === name)!
    expect(presetFromDescriptor(descriptor)).toEqual(expected)
    expect(registry.resolve(name)!.preset).toEqual(expected)
    expect(registry.resolve(name)!.primitive.id).toBe(primitive)
  })
})

describe('meters — primitives', () => {
  it('registers each primitive with the descriptor channels and namespaced custom properties', () => {
    const expected: Record<string, [string[], Record<string, string>]> = {
      'stroke-sweep': [['stroke'], { duration: '--kui-stroke-sweep-duration', delay: '--kui-stroke-sweep-delay', ease: '--kui-stroke-sweep-ease', stagger: '--kui-stagger' }],
      'meter-bar': [['scale', 'transform-origin'], { duration: '--kui-meter-bar-duration', delay: '--kui-meter-bar-delay', ease: '--kui-meter-bar-ease', stagger: '--kui-stagger', from: '--kui-bar-from' }],
      'meter-segments': [['opacity'], { duration: '--kui-meter-segments-duration', delay: '--kui-meter-segments-delay', ease: '--kui-meter-segments-ease', stagger: '--kui-stagger' }],
      'meter-stars': [['clip'], { duration: '--kui-meter-stars-duration', delay: '--kui-meter-stars-delay', ease: '--kui-meter-stars-ease', stagger: '--kui-stagger' }],
    }
    expect(METER_PRIMITIVES.map((primitive) => primitive.id)).toEqual(Object.keys(expected))
    for (const [id, [channels, properties]] of Object.entries(expected)) {
      const primitive = registry.getPrimitive(id)!
      expect(primitive.channels, id).toEqual(channels)
      expect(
        Object.fromEntries(Object.entries(primitive.parameters).map(([name, spec]) => [name, spec.cssProperty])),
        id,
      ).toEqual(properties)
    }
    expect(STROKE_SWEEP_DESCRIPTOR.channels).toEqual(['stroke'])
    expect(METER_BAR_DESCRIPTOR.parameters.from).toMatchObject({ type: 'number', default: '0' })
  })

  it('keeps the stroke geometry variant on stroke-sweep only', () => {
    expect(METER_PRIMITIVES.filter((primitive) => primitive.variantFor).map((primitive) => primitive.id)).toEqual(['stroke-sweep'])
  })
})

describe('meters — generated keyframes', () => {
  const css: Record<string, string> = {
    'kui-progress-ring': '  @keyframes kui-progress-ring {\n    from { stroke-dashoffset: var(--kui-path-length, var(--kui-svg-path-length, 100)); }\n    to { stroke-dashoffset: 0; }\n  }',
    'kui-gauge-sweep': '  @keyframes kui-gauge-sweep {\n    from { stroke-dashoffset: var(--kui-path-length, var(--kui-svg-path-length, 100)); }\n    to { stroke-dashoffset: 0; }\n  }',
    'kui-donut-sweep': '  @keyframes kui-donut-sweep {\n    from { stroke-dashoffset: var(--kui-path-length, var(--kui-svg-path-length, 100)); }\n    to { stroke-dashoffset: 0; }\n  }',
    'kui-sparkline-draw': '  @keyframes kui-sparkline-draw {\n    from { stroke-dashoffset: var(--kui-path-length, var(--kui-svg-path-length, 1000)); }\n    to { stroke-dashoffset: 0; }\n  }',
    'kui-progress-bar': '  @keyframes kui-progress-bar {\n    from { scale: var(--kui-gate-bar-from, var(--kui-bar-from, 0)) 1; }\n    to { scale: 1 1; }\n  }',
    'kui-progress-segments': '  @keyframes kui-progress-segments {\n    from { opacity: 0.18; }\n    to { opacity: 1; }\n  }',
    'kui-star-rating-fill': '  @keyframes kui-star-rating-fill {\n    from { clip-path: inset(0 100% 0 0); }\n    to { clip-path: inset(0 calc(100% - var(--kui-fill, 100%)) 0 0); }\n  }',
  }

  it('generates numbers.css after the other stylesheets, with exactly the seven meter tracks in order', () => {
    expect(generatedKeyframeTargets().find((target) => target.file === 'src/css/numbers.css')!.file).toBe('src/css/numbers.css')
    expect(Object.keys(blocks)).toEqual(Object.keys(css))
    expect(METER_TRACK_SETS.flatMap((set) => set.tracks.map((track) => track.id))).toEqual(Object.keys(css))
  })

  it.each(Object.entries(css))('%s is written byte for byte, once, in numbers.css', (id, block) => {
    expect(blocks[id]).toBe(block)
    expect(numbersCss.split(`@keyframes ${id} {`).length).toBe(2)
    expect(numbersCss).toContain(block)
  })
})

describe('meters — the progress ring stays distinct from the scroll one', () => {
  it('shares only the keyframe ident, never a primitive, preset or block', () => {
    const meter = registry.resolve('progress-ring')!
    const scroll = registry.resolve('scroll-progress-ring')!
    expect(meter.preset.keyframes).toBe('kui-progress-ring')
    expect(scroll.preset.keyframes).toBe('kui-progress-ring')
    expect(meter.primitive.id).toBe('stroke-sweep')
    expect(scroll.primitive.id).toBe('progress-stroke')
    expect(meter.preset).not.toEqual(scroll.preset)
    expect(Object.keys(scroll.primitive.parameters)).toContain('length')
    expect(Object.keys(meter.primitive.parameters)).not.toContain('length')
  })

  it('keeps each block in its own stylesheet with its own body', () => {
    const scrollBlock = '  @keyframes kui-progress-ring {\n    from {\n      stroke-dashoffset: var(--kui-path-length, 100);\n    }'
    expect(scrollCss).toContain(scrollBlock)
    expect(numbersCss).not.toContain(scrollBlock)
    expect(scrollCss).not.toContain(blocks['kui-progress-ring']!)
    expect(PROGRESS_RING_TRACK.id).toBe('kui-progress-ring')
    expect(generatedKeyframeTargets().filter((target) => 'kui-progress-ring' in target.blocks).map((target) => target.file)).toEqual(['src/css/numbers.css', 'src/css/scroll.css'])
  })
})
