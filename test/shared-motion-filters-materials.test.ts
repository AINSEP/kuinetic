import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { COMBOS, PRIMITIVES } from '../src/effects/catalog/core.js'
import { presetFromDescriptor, primitiveFromDescriptor } from '../src/effects/catalog/descriptor-bindings.js'
import { MATERIALS_PRESETS, MATERIALS_PRIMITIVES } from '../src/effects/catalog/materials.js'
import { TRANSFORMS_PRESETS, TRANSFORMS_PRIMITIVES } from '../src/effects/catalog/transforms.js'
import {
  generatedKeyframeBlocks,
  generatedKeyframeTargets,
  trackKeyframesCompactCss,
  trackKeyframesCss,
} from '../src/effects/catalog/track-css.js'
import {
  BLUR_DESCRIPTOR,
  BLUR_PRESETS,
  BLUR_TRACK_SETS,
  COMBO_DESCRIPTORS,
  MEDIA_BLUR_UP_DESCRIPTOR,
  MEDIA_FILTER_DESCRIPTOR,
  MEDIA_FILTER_PRESETS,
  MEDIA_FILTER_TRACK_SETS,
  REVEAL_BLUR_DESCRIPTOR,
} from '../src/shared/motion/filters.js'
import { GLASS_DESCRIPTOR, GLASS_PARAMETERS, GLASS_PRESET } from '../src/shared/motion/materials.js'
import { ANGLE_UNSET, ROTATE_STATIC_DESCRIPTOR, ROTATE_STATIC_PRESET } from '../src/shared/motion/transforms.js'
import { catalogRegistry } from './support/registry.js'

const read = (file: string): string => readFileSync(join(process.cwd(), file), 'utf8')
const entranceCss = read('src/css/entrance.css')
const mediaCss = read('src/css/media.css')

describe('shared filter presets — the blur entrances and combos', () => {
  const registry = catalogRegistry()
  const rows: Array<[string, string, string, 'entrance' | 'exit']> = [
    ['blur-in', 'blur', 'kui-blur-in', 'entrance'],
    ['blur-out', 'blur', 'kui-blur-out', 'exit'],
    ['fade-blur-up', 'reveal-blur', 'kui-fade-blur-up', 'entrance'],
    ['fade-blur-in', 'reveal-blur', 'kui-fade-blur-in', 'entrance'],
  ]

  it('describes exactly these four, in catalog order', () => {
    expect(BLUR_PRESETS.map((preset) => preset.name)).toEqual(rows.map(([name]) => name))
  })

  it.each(rows)('%s plays %s/%s as %s and registers unchanged', (name, primitive, track, phase) => {
    const expected = { name, primitive, keyframes: track, ...(phase === 'entrance' ? { cloak: true } : {}), phase }
    expect(presetFromDescriptor(BLUR_PRESETS.find((preset) => preset.name === name)!)).toEqual(expected)
    expect(registry.resolve(name)!.preset).toEqual(expected)
  })

  it('exposes the suggested combos, and each resolves to a registered preset', () => {
    expect(COMBO_DESCRIPTORS).toEqual([
      { names: ['fade-up', 'blur-in'], preset: 'fade-blur-up' },
      { names: ['fade-in', 'blur-in'], preset: 'fade-blur-in' },
      { names: ['fade-up', 'zoom-in-up'], preset: 'fade-zoom-rise' },
      { names: ['fade-up', 'slide-right'], preset: 'fade-up-right' },
      { names: ['fade-up', 'fade-right'], preset: 'fade-up-right' },
    ])
    expect(COMBOS).toEqual([
      [['fade-up', 'blur-in'], 'fade-blur-up'],
      [['fade-in', 'blur-in'], 'fade-blur-in'],
      [['fade-up', 'zoom-in-up'], 'fade-zoom-rise'],
      [['fade-up', 'slide-right'], 'fade-up-right'],
      [['fade-up', 'fade-right'], 'fade-up-right'],
    ])
    for (const [, preset] of COMBOS) expect(registry.resolve(preset)).toBeDefined()
  })

  it('registers the blur primitives with namespaced timing and the descriptor schema', () => {
    for (const descriptor of [BLUR_DESCRIPTOR, REVEAL_BLUR_DESCRIPTOR]) {
      const primitive = registry.getPrimitive(descriptor.id)!
      expect(primitive.channels).toEqual(descriptor.channels)
      expect(primitive.supportedTimelines).toEqual(['time', 'view', 'scroll', 'pin'])
      expect(primitive.parameters.duration!.cssProperty).toBe(`--kui-${descriptor.id}-duration`)
      for (const [name, spec] of Object.entries(descriptor.parameters)) {
        expect(primitive.parameters[name], name).toMatchObject(spec)
      }
    }
    expect(BLUR_DESCRIPTOR.channels).toEqual(['filter'])
    expect(REVEAL_BLUR_DESCRIPTOR.channels).toEqual(['opacity', 'translate', 'filter'])
    expect(Object.keys(REVEAL_BLUR_DESCRIPTOR.parameters)).toEqual(['distance', 'opacity', 'blur'])
    expect(PRIMITIVES.map((primitive) => primitive.id)).toEqual(
      expect.arrayContaining(['blur', 'reveal-blur']),
    )
  })
})

describe('shared filter tracks — exact CSS bytes', () => {
  const DIST = 'var(--kui-gate-distance, var(--kui-distance, 24px))'
  const BLUR = 'filter: blur(var(--kui-blur, 12px))'
  const entrance: Record<string, string> = {
    'kui-blur-in': `  @keyframes kui-blur-in {\n    from {\n      ${BLUR};\n    }\n  }`,
    'kui-blur-out': `  @keyframes kui-blur-out {\n    to {\n      ${BLUR};\n    }\n  }`,
    'kui-fade-blur-up':
      `  @keyframes kui-fade-blur-up {\n    from {\n      opacity: var(--kui-from-opacity, 0);\n` +
      `      translate: 0 ${DIST};\n      ${BLUR};\n    }\n  }`,
    'kui-fade-blur-in':
      `  @keyframes kui-fade-blur-in {\n    from {\n      opacity: var(--kui-from-opacity, 0);\n      ${BLUR};\n    }\n  }`,
  }
  const media: Record<string, string> = {
    'kui-blur-up':
      `  @keyframes kui-blur-up {\n    from { translate: 0 ${DIST}; filter: blur(var(--kui-blur, 16px)); }\n` +
      `    to { translate: 0 0; filter: blur(0); }\n  }`,
    'kui-duotone-hover':
      '  @keyframes kui-duotone-hover {\n    from { filter: grayscale(1) sepia(0.7) hue-rotate(330deg) saturate(2); }\n' +
      '    to { filter: none; }\n  }',
    'kui-grayscale-hover': '  @keyframes kui-grayscale-hover { from { filter: grayscale(1); } to { filter: grayscale(0); } }',
    'kui-saturate-hover': '  @keyframes kui-saturate-hover { from { filter: saturate(0.45); } to { filter: saturate(1.35); } }',
  }

  it.each(Object.entries(entrance))('renders %s to the bytes entrance.css ships', (id, css) => {
    expect(generatedKeyframeBlocks()[id]).toBe(css)
    expect(entranceCss).toContain(`${css}\n`)
  })

  it.each(Object.entries(media))('renders %s to the bytes media.css ships', (id, css) => {
    expect(generatedKeyframeTargets().find((target) => target.file === 'src/css/media.css')!.blocks[id]).toBe(css)
    expect(mediaCss).toContain(`${css}\n`)
  })

  it('renders each track against its own primitive, and exactly these eight exist', () => {
    const sets = [...BLUR_TRACK_SETS, ...MEDIA_FILTER_TRACK_SETS]
    expect(sets.flatMap(({ tracks }) => tracks.map((track) => track.id))).toEqual([
      ...Object.keys(entrance),
      ...Object.keys(media),
    ])
    for (const { primitive, tracks } of BLUR_TRACK_SETS) {
      for (const track of tracks) expect(trackKeyframesCss(track, primitive.parameters)).toBe(entrance[track.id])
    }
    const blurUp = MEDIA_FILTER_TRACK_SETS[0]!
    expect(trackKeyframesCompactCss(blurUp.tracks[0]!, blurUp.primitive.parameters)).toBe(media['kui-blur-up'])
  })

  it('leaves an entrance with no `to` stop and an exit with no `from` stop', () => {
    expect(entrance['kui-blur-in']).not.toContain('to {')
    expect(entrance['kui-blur-out']).not.toContain('from {')
  })
})

describe('shared media filter family', () => {
  const registry = catalogRegistry()

  it.each([
    ['blur-up', 'media-blur-up', 'kui-blur-up', true],
    ['duotone-hover', 'media-filter', 'kui-duotone-hover', false],
    ['grayscale-hover', 'media-filter', 'kui-grayscale-hover', false],
    ['saturate-hover', 'media-filter', 'kui-saturate-hover', false],
  ])('%s registers unchanged and stays unphased', (name, primitive, keyframes, cloak) => {
    const expected = { name, primitive, keyframes, ...(cloak ? { cloak } : {}) }
    expect(presetFromDescriptor(MEDIA_FILTER_PRESETS.find((preset) => preset.name === name)!)).toEqual(expected)
    expect(registry.resolve(name)!.preset).toEqual(expected)
  })

  it('keeps the hover default and paint class on media-filter, with no parameter of its own', () => {
    const filter = registry.getPrimitive('media-filter')!
    expect(filter).toMatchObject({ channels: ['filter'], defaultActivation: 'hover', perfClass: 'paint' })
    expect(filter.supportedTimelines).toEqual(['time'])
    expect(Object.keys(filter.parameters)).toEqual(['duration', 'delay', 'ease', 'stagger'])
    expect(MEDIA_FILTER_DESCRIPTOR.parameters).toEqual({})
    expect(primitiveFromDescriptor(MEDIA_FILTER_DESCRIPTOR).defaultActivation).toBeUndefined()
  })

  it('exposes distance and blur only on blur-up, so a scale parameter cannot sit inert', () => {
    const primitive = registry.getPrimitive('media-blur-up')!
    expect(primitive.channels).toEqual(['translate', 'filter'])
    expect(primitive.perfClass).toBe('paint')
    expect(Object.keys(MEDIA_BLUR_UP_DESCRIPTOR.parameters)).toEqual(['distance', 'blur'])
    expect(primitive.parameters.blur).toMatchObject({ default: '16px', cssProperty: '--kui-blur' })
    expect(primitive.parameters.scale).toBeUndefined()
    expect(primitive.parameters.ease!.cssProperty).toBe('--kui-media-blur-up-ease')
  })
})

describe('shared materials and static transforms', () => {
  const registry = catalogRegistry()

  it('describes the glass schema once and registers it unchanged', () => {
    expect(Object.keys(GLASS_PARAMETERS)).toEqual([
      'blur',
      'saturate',
      'opacity',
      'tint',
      'rim',
      'rim-width',
      'sheen',
      'radius',
    ])
    expect(GLASS_PARAMETERS.blur).toEqual({ type: 'length', default: '16px', cssProperty: '--kui-glass-blur' })
    expect(GLASS_PARAMETERS.opacity).toMatchObject({ default: '0.12', minimum: 0, maximum: 1, finite: true })
    expect(GLASS_PARAMETERS.sheen).toMatchObject({ default: '0.16', minimum: 0, maximum: 1 })
    expect(GLASS_PARAMETERS.saturate).toMatchObject({ default: '1.6', minimum: 0 })
    for (const name of ['tint', 'rim', 'radius']) expect(GLASS_PARAMETERS[name]!.default, name).toBe('')
    const primitive = registry.getPrimitive('glass')!
    expect(primitive.parameters).toEqual(GLASS_DESCRIPTOR.parameters)
    expect(MATERIALS_PRIMITIVES[0]).toMatchObject({
      id: 'glass',
      renderer: 'javascript',
      channels: ['background', 'backdrop'],
      supportedTimelines: ['time', 'view', 'scroll', 'pin'],
      supportedActivations: ['load', 'enter', 'manual'],
      defaultActivation: 'load',
      perfClass: 'paint',
      reducedMotion: 'shorten',
    })
    expect(MATERIALS_PRESETS).toEqual([{ name: 'glass', primitive: 'glass' }])
    expect(registry.resolve('glass')!.preset).toEqual({ name: 'glass', primitive: 'glass' })
  })

  it('describes rotate-static with an unset angle sentinel and registers it unchanged', () => {
    expect(ANGLE_UNSET).toBe('')
    expect(ROTATE_STATIC_DESCRIPTOR.parameters).toEqual({
      angle: { type: 'angle', default: '', cssProperty: '--kui-static-angle' },
    })
    expect(TRANSFORMS_PRIMITIVES[0]).toMatchObject({
      id: 'rotate-static',
      renderer: 'javascript',
      channels: ['rotate'],
      supportedTimelines: ['time', 'view', 'scroll', 'pin'],
      supportedActivations: ['load', 'enter', 'manual'],
      defaultActivation: 'load',
      perfClass: 'compositor',
      reducedMotion: 'shorten',
    })
    expect(registry.getPrimitive('rotate-static')!.parameters).toEqual(ROTATE_STATIC_DESCRIPTOR.parameters)
    expect(TRANSFORMS_PRESETS).toEqual([presetFromDescriptor(ROTATE_STATIC_PRESET)])
    expect(registry.resolve('rotate-static')!.preset).toEqual({ name: 'rotate-static', primitive: 'rotate-static' })
  })

  it('writes no track for either: neither animates', () => {
    expect(ROTATE_STATIC_PRESET.track).toBeUndefined()
    expect(GLASS_PRESET.track).toBeUndefined()
  })
})
