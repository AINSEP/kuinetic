import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { presetFromDescriptor } from '../src/effects/catalog/descriptor-bindings.js'
import { generatedKeyframeTargets, trackKeyframesCompactCss } from '../src/effects/catalog/track-css.js'
import {
  KEN_BURNS_DESCRIPTOR,
  LIGHTBOX_DESCRIPTOR,
  MASK_EDGE_IMAGE,
  MASK_EDGE_SIZE,
  MASK_LEFT_PARAMETERS,
  MEDIA_GEOMETRY,
  MEDIA_MASK_DESCRIPTOR,
  MEDIA_TRACK_PRESETS,
  MEDIA_TRACK_SETS,
  PARALLAX_FRAME_DESCRIPTOR,
  overscanLength,
  overscanScale,
} from '../src/shared/motion/media.js'
import { WIPE_DESCRIPTOR } from '../src/shared/motion/reveals.js'
import { catalogRegistry } from './support/registry.js'

const mediaCss = readFileSync(join(process.cwd(), 'src/css/media.css'), 'utf8')
const registry = catalogRegistry()
const blocks = (): Record<string, string> => generatedKeyframeTargets().find((target) => target.file === 'src/css/media.css')!.blocks

const GATE = 'var(--kui-gate-distance, var(--kui-distance, 24px))'

describe('media tracks — registry parity', () => {
  // [name, primitive, track, cloak]
  const rows: Array<[string, string, string, boolean]> = [
    ['wipe-circle', 'media-wipe', 'kui-wipe-circle', true],
    ['wipe-diagonal', 'media-wipe', 'kui-wipe-diagonal', true],
    ['mask-reveal', 'media-mask', 'kui-mask-reveal', true],
    ['curtain-reveal', 'media-wipe', 'kui-curtain-reveal', true],
    ['ken-burns', 'media-ken-burns', 'kui-ken-burns', false],
    ['ken-burns-out', 'media-ken-burns', 'kui-ken-burns-out', false],
    ['image-parallax-frame', 'media-parallax-frame', 'kui-image-parallax-frame', false],
    ['before-after-wipe', 'media-wipe', 'kui-before-after-wipe', true],
    ['lightbox-open', 'media-lightbox', 'kui-lightbox-open', false],
  ]

  it('describes exactly these nine names, in this order', () => {
    expect(Object.keys(MEDIA_TRACK_PRESETS)).toEqual(rows.map(([name]) => name))
  })

  it.each(rows)('%s plays %s/%s and registers unchanged', (name, primitive, track, cloak) => {
    const descriptor = MEDIA_TRACK_PRESETS[name as keyof typeof MEDIA_TRACK_PRESETS]
    const expected = {
      name, primitive, keyframes: track,
      ...(cloak ? { cloak } : {}),
      ...(name === 'image-parallax-frame' ? { params: { ease: 'linear' } } : {}),
    }
    expect(presetFromDescriptor(descriptor)).toEqual(expected)
    expect(registry.resolve(name)!.preset).toEqual(expected)
  })

  it.each([
    [WIPE_DESCRIPTOR],
    [MEDIA_MASK_DESCRIPTOR],
    [KEN_BURNS_DESCRIPTOR],
    [PARALLAX_FRAME_DESCRIPTOR],
    [LIGHTBOX_DESCRIPTOR],
  ])('registers $id with the descriptor channels, timelines and namespaced parameters', (descriptor) => {
    const primitive = registry.getPrimitive(descriptor.id)!
    expect(primitive.channels).toEqual(descriptor.channels)
    expect(primitive.supportedTimelines).toEqual(descriptor.timelines ?? ['time'])
    expect(primitive.perfClass).toBe(descriptor.perfClass ?? 'compositor')
    for (const [name, spec] of Object.entries(descriptor.parameters)) {
      // The registry namespaces timing only; geometry keeps the descriptor's custom property.
      expect(primitive.parameters[name], name).toMatchObject(spec)
    }
    expect(primitive.parameters.duration!.cssProperty).toBe(`--kui-${descriptor.id}-duration`)
  })

  it('keeps the parallax and lightbox policies on their primitives', () => {
    const parallax = registry.getPrimitive('media-parallax-frame')!
    expect(parallax.supportedActivations).toEqual(['manual'])
    expect(parallax.reducedMotion).toBe('disable')
    expect(Object.keys(parallax.parameters)).toEqual(['duration', 'delay', 'ease', 'stagger', 'distance'])
    expect(Object.keys(MEDIA_GEOMETRY)).toEqual(['distance', 'scale'])
    expect(Object.keys(registry.getPrimitive('media-ken-burns')!.parameters)).toEqual([
      'duration',
      'delay',
      'ease',
      'stagger',
      'distance',
      'scale',
    ])
  })
})

describe('media tracks — wipe and mask variants', () => {
  it('keeps the direction:left parameters and the edges gradient the web variants use', () => {
    expect(MASK_LEFT_PARAMETERS).toEqual({
      'mask-from': { type: 'percentage', default: '0%', cssProperty: '--kui-mask-from' },
      'mask-to': { type: 'percentage', default: '100%', cssProperty: '--kui-mask-to' },
      'mask-angle': { type: 'angle', default: '270deg', cssProperty: '--kui-mask-angle' },
    })
    expect(MASK_EDGE_SIZE).toBe('100% 100%')
    expect(MASK_EDGE_IMAGE).toBe(
      'linear-gradient(90deg, transparent, #000 var(--kui-edge-start), #000 calc(100% - var(--kui-edge-end)), transparent)',
    )
    const primitive = registry.getPrimitive('media-mask')!
    const left = primitive.variantFor!({ params: { direction: 'left' } } as never, () => {})
    expect(left.params).toMatchObject({ 'mask-from': '0%', 'mask-to': '100%', 'mask-angle': '270deg' })
    expect(left.schema).toEqual(MASK_LEFT_PARAMETERS)
  })

  it('renders the unset mask track against the right-to-left defaults, not the left variant', () => {
    expect(blocks()['kui-mask-reveal']).toContain('var(--kui-mask-from, 100%) 0')
    expect(blocks()['kui-mask-reveal']).toContain('var(--kui-mask-to, 0%) 0')
  })

  it('keeps curtain-square and scroll-edges in the stylesheet, not the generated set', () => {
    expect(Object.keys(blocks())).not.toContain('kui-curtain-square')
    expect(Object.keys(blocks())).not.toContain('kui-scroll-edges')
    expect(mediaCss).toContain('@keyframes kui-curtain-square {')
    expect(mediaCss).toContain('@keyframes kui-scroll-edges {')
  })
})

describe('media tracks — exact CSS bytes', () => {
  const expected: Record<string, string> = {
    'kui-wipe-circle':
      '  @keyframes kui-wipe-circle { from { clip-path: circle(0 at 50% 50%); } to { clip-path: circle(75% at 50% 50%); } }',
    'kui-wipe-diagonal':
      '  @keyframes kui-wipe-diagonal {\n    from { clip-path: polygon(0 0, 0 0, 0 0); }\n' +
      '    to { clip-path: polygon(0 0, 200% 0, 0 200%); }\n  }',
    'kui-curtain-reveal':
      '  @keyframes kui-curtain-reveal { from { clip-path: inset(0 var(--kui-wipe-start-inset, 50%)); } to { clip-path: inset(0 0); } }',
    'kui-before-after-wipe':
      '  @keyframes kui-before-after-wipe { from { clip-path: inset(0 100% 0 0); } to { clip-path: inset(0 0 0 0); } }',
    'kui-mask-reveal':
      '  @keyframes kui-mask-reveal {\n    from { mask-position: var(--kui-mask-from, 100%) 0; }\n' +
      '    to { mask-position: var(--kui-mask-to, 0%) 0; }\n  }',
    'kui-ken-burns':
      '  @keyframes kui-ken-burns {\n    from { scale: 1; translate: 0 0; }\n' +
      `    to { scale: var(--kui-to-scale, 1.12); translate: ${GATE} calc(${GATE} * -0.5); }\n  }`,
    'kui-ken-burns-out':
      `  @keyframes kui-ken-burns-out {\n    from { scale: var(--kui-to-scale, 1.12); translate: calc(${GATE} * -1) 0; }\n` +
      '    to { scale: 1; translate: 0 0; }\n  }',
    'kui-image-parallax-frame':
      `  @keyframes kui-image-parallax-frame {\n    from { translate: 0 calc(${GATE} * -1); }\n` +
      `    to { translate: 0 ${GATE}; }\n  }`,
    'kui-lightbox-open':
      '  @keyframes kui-lightbox-open {\n    from { opacity: 0; scale: var(--kui-from-scale, 0.92); }\n' +
      '    to { opacity: 1; scale: 1; }\n  }',
  }

  it.each(Object.entries(expected))('renders %s to the bytes media.css ships', (id, css) => {
    expect(blocks()[id]).toBe(css)
    expect(mediaCss).toContain(`${css}\n`)
  })

  it('generates exactly these nine tracks, each against its own primitive', () => {
    const ids = MEDIA_TRACK_SETS.flatMap(({ tracks }) => tracks.map((track) => track.id))
    expect(new Set(ids)).toEqual(new Set(Object.keys(expected)))
    expect(ids).toHaveLength(9)
    const ken = MEDIA_TRACK_SETS.find(({ primitive }) => primitive === KEN_BURNS_DESCRIPTOR)!
    expect(trackKeyframesCompactCss(ken.tracks[0]!, ken.primitive.parameters)).toBe(expected['kui-ken-burns'])
  })

  it('moves only paint or compositor properties in the wipes, none of which can change layout', () => {
    const css = ['kui-wipe-circle', 'kui-wipe-diagonal', 'kui-curtain-reveal', 'kui-before-after-wipe'].map((id) => blocks()[id]).join('\n')
    expect(css).not.toMatch(/\b(width|height|margin|padding|translate|scale|transform|position)\b/)
  })
})

describe('parallax overscan arithmetic', () => {
  it.each([
    ['24px', 200, '24px'],
    ['-25%', 300, '-75px'],
    ['10%', 250, '25px'],
    ['calc(50% + 4px)', 200, 'calc(100px + 4px)'],
    ['max(2%, 8px)', 100, 'max(2px, 8px)'],
    ['.5%', 200, '1px'],
    ['0', 200, '0'],
  ])('turns %s of a %ipx image into %s', (distance, height, length) => {
    expect(overscanLength(distance, height)).toBe(length)
  })

  it('leaves a percentage glued to an identifier alone', () => {
    expect(overscanLength('var(--x-50%)', 200)).toBe('var(--x-50%)')
  })

  it('scales by twice the angle the slack subtends, and not at all without travel', () => {
    expect(overscanScale('24px', 200)).toBe('calc(1 + 2 * tan(atan2(max(24px, calc(-1 * (24px))), 200px)))')
    expect(overscanScale('-75px', 300)).toBe('calc(1 + 2 * tan(atan2(max(-75px, calc(-1 * (-75px))), 300px)))')
    expect(overscanScale('0', 200)).toBe('none')
  })
})
