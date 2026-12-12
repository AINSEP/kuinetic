import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { TEXT_CSS_PRESETS, TEXT_CSS_PRIMITIVES } from '../src/effects/catalog/text.js'
import { presetFromDescriptor } from '../src/effects/catalog/descriptor-bindings.js'
import { generatedKeyframeTargets, trackKeyframesCss } from '../src/effects/catalog/track-css.js'
import {
  TEXT_PRESET_DESCRIPTORS,
  TEXT_PRIMITIVE_DESCRIPTORS,
  TEXT_TRACK_SETS,
  gradientSweepVariant,
  varAxisParams,
  varAxisVariant,
} from '../src/shared/text/tracks.js'
import { PLAYBACK_TRACK_SETS } from '../src/shared/text/playback.js'
import { SPLIT_TRACK_SETS } from '../src/shared/text/reveal.js'
import { catalogRegistry } from './support/registry.js'

const textCss = readFileSync(join(process.cwd(), 'src/css/text.css'), 'utf8')
const presetsCss = readFileSync(join(process.cwd(), 'src/css/presets.generated.css'), 'utf8')
const registry = catalogRegistry()

describe('text styling — the thirteen CSS-tier names', () => {
  // [name, primitive, track, preset params, phase, cloak]
  const rows: Array<[string, string, string, Record<string, string> | undefined, string | undefined, boolean]> = [
    ['gradient-shimmer', 'text-shimmer', 'kui-gradient-shimmer', undefined, 'idle', false],
    ['gradient-sweep', 'text-gradient-sweep', 'kui-gradient-sweep', undefined, undefined, false],
    ['highlight-sweep', 'text-sweep', 'kui-highlight-sweep', { color: 'gold' }, undefined, false],
    ['underline-draw', 'text-sweep', 'kui-underline-draw', undefined, undefined, false],
    ['text-outline-fill', 'text-outline-fill', 'kui-text-outline-fill', undefined, undefined, false],
    ['var-weight', 'var-weight', 'kui-var-weight', undefined, undefined, false],
    ['var-width', 'var-width', 'kui-var-width', undefined, undefined, false],
    ['var-slant', 'var-slant', 'kui-var-slant', undefined, undefined, false],
    ['var-axis', 'var-axis', 'kui-var-axis', undefined, undefined, false],
    ['marquee', 'text-marquee', 'kui-marquee', undefined, 'idle', false],
    ['marquee-scroll-linked', 'text-marquee', 'kui-marquee', { ease: 'linear' }, undefined, false],
    ['redaction-reveal', 'redaction-reveal', 'kui-redaction-reveal', undefined, undefined, false],
    ['text-3d-extrude', 'text-3d-extrude', 'kui-text-3d-extrude', undefined, undefined, true],
  ]

  it('describes exactly these names in catalog order and registers them unchanged', () => {
    expect(TEXT_PRESET_DESCRIPTORS.map((preset) => preset.name)).toEqual(rows.map(([name]) => name))
    expect(TEXT_CSS_PRESETS.map((preset) => preset.name)).toEqual(rows.map(([name]) => name))
  })

  it.each(rows)('%s plays %s/%s', (...row) => {
    const [name, primitive, track, params, phase, cloak] = row
    const descriptor = TEXT_PRESET_DESCRIPTORS.find((candidate) => candidate.name === name)!
    expect(descriptor).toMatchObject({ primitive, track })
    expect(descriptor.params).toEqual(params)
    expect(descriptor.phase).toBe(phase)
    expect(descriptor.cloak).toBe(cloak ? true : undefined)
    expect(descriptor.repeat).toBeUndefined()
    const expected = {
      name,
      primitive,
      keyframes: track,
      ...(params ? { params } : {}),
      ...(cloak ? { cloak: true } : {}),
      ...(phase ? { phase } : {}),
    }
    expect(presetFromDescriptor(descriptor)).toEqual(expected)
    expect(TEXT_CSS_PRESETS.find((preset) => preset.name === name)).toEqual(expected)
    expect(registry.resolve(name)!.preset).toEqual(expected)
  })

  it.each(rows)('%s ships its generated rule with the namespaced primitive timing', (...row) => {
    const [name, primitive, , params] = row
    const rule = presetsCss.slice(presetsCss.indexOf(`[data-kui-fx~='${name}'] {`))
    const body = rule.slice(0, rule.indexOf('}'))
    expect(body, name).toContain(
      `--kui-${primitive}-duration: ${params?.duration ?? registry.getPrimitive(primitive)!.parameters.duration!.default};`,
    )
  })
})

describe('text styling — primitives', () => {
  // [id, channels, reduced motion, timelines, default activation, parameters beyond timing with their properties]
  const rows = [
    ['text-shimmer', ['background', 'color'], 'disable', ['time'], undefined, {}],
    ['text-gradient-sweep', ['background', 'color'], 'shorten', ['time'], undefined, { color: '--kui-sweep-color', fill: '--kui-sweep-fill' }],
    ['text-sweep', ['background'], 'shorten', ['time'], undefined, { color: '--kui-sweep-color', position: '--kui-sweep-position' }],
    ['text-outline-fill', ['stroke', 'color'], 'shorten', ['time'], undefined, {}],
    ['var-weight', ['font'], 'shorten', ['time'], undefined, { from: '--kui-from-weight', to: '--kui-to-weight' }],
    ['var-width', ['font'], 'shorten', ['time'], undefined, { from: '--kui-from-width', to: '--kui-to-width' }],
    ['var-slant', ['font'], 'shorten', ['time'], undefined, { from: '--kui-from-slant', to: '--kui-to-slant' }],
    ['var-axis', ['font'], 'shorten', ['time'], undefined, { axis: '--kui-axis', from: '--kui-from-axis', to: '--kui-to-axis' }],
    ['text-marquee', ['translate', 'discrete'], 'disable', ['time', 'scroll'], 'load', { speed: '--kui-marquee-speed' }],
    ['redaction-reveal', ['clip', 'discrete', 'pseudo-before'], 'shorten', ['time'], undefined, {}],
    ['text-3d-extrude', ['rotate', 'translate', 'text-shadow', 'discrete'], 'shorten', ['time'], undefined, { angle: '--kui-from-angle', distance: '--kui-distance' }],
  ] as const

  it('describes these eleven primitives in order and registers them in the same order', () => {
    expect(TEXT_PRIMITIVE_DESCRIPTORS.map((descriptor) => descriptor.id)).toEqual(rows.map(([id]) => id))
    expect(TEXT_CSS_PRIMITIVES.map((primitive) => primitive.id)).toEqual(rows.map(([id]) => id))
  })

  it.each(rows)('%s registers with the descriptor channels, policy and parameters', (...row) => {
    const [id, channels, reducedMotion, timelines, activation, extra] = row
    const descriptor = TEXT_PRIMITIVE_DESCRIPTORS.find((candidate) => candidate.id === id)!
    expect(descriptor.channels).toEqual(channels)
    const primitive = registry.getPrimitive(id)!
    expect(primitive.channels).toEqual(channels)
    expect(primitive.reducedMotion).toBe(reducedMotion)
    expect(primitive.supportedTimelines).toEqual(timelines)
    expect(primitive.defaultActivation).toBe(activation)
    for (const [name, spec] of Object.entries(descriptor.parameters)) {
      expect(primitive.parameters[name], name).toMatchObject({ type: spec.type, default: spec.default })
    }
    expect(Object.keys(descriptor.parameters)).toEqual(Object.keys(extra))
    for (const [name, cssProperty] of Object.entries(extra)) {
      expect(primitive.parameters[name]!.cssProperty, name).toBe(cssProperty)
    }
  })

  it('namespaces the timing properties per primitive', () => {
    expect(registry.getPrimitive('var-axis')!.parameters.duration!.cssProperty).toBe('--kui-var-axis-duration')
    expect(registry.getPrimitive('text-marquee')!.parameters.ease!.cssProperty).toBe('--kui-text-marquee-ease')
  })

  it('keeps the shared variants and gives marquee a speed setup variant', () => {
    expect(registry.getPrimitive('var-axis')!.variantFor).toBe(varAxisVariant)
    expect(registry.getPrimitive('text-gradient-sweep')!.variantFor).toBe(gradientSweepVariant)
    expect(registry.getPrimitive('text-marquee')!.variantFor).toBeTypeOf('function')
    const variants = ['var-axis', 'text-gradient-sweep', 'text-marquee']
    for (const [id] of rows.filter(([id]) => !variants.includes(id))) {
      expect(registry.getPrimitive(id)!.variantFor, id).toBeUndefined()
    }
  })

  it('declares the generic axis with a quoted default and an open, empty tag list', () => {
    expect(varAxisParams.axis).toMatchObject({ type: 'keyword', default: '"wght"', keywords: [] })
    expect(varAxisParams.from).toMatchObject({ default: '100', finite: true })
    expect(varAxisParams.to).toMatchObject({ default: '900', finite: true })
  })
})

describe('var-axis tag decision', () => {
  it('leaves a spec with no axis alone', () => {
    const warn = vi.fn()
    expect(varAxisVariant({ params: { from: '0' } }, warn)).toEqual({})
    expect(warn).not.toHaveBeenCalled()
  })

  it.each(['wght', 'GRAD', 'opsz', 'a1B2', '0000'])('quotes %s and accepts exactly that one tag', (tag) => {
    const warn = vi.fn()
    const spec = { params: { axis: tag, from: '0', to: '150' } }
    const variant = varAxisVariant(spec, warn)
    expect(variant.params).toEqual({ from: '0', to: '150', axis: `"${tag}"` })
    expect(variant.schema!.axis).toMatchObject({ type: 'keyword', cssProperty: '--kui-axis', keywords: [`"${tag}"`] })
    expect(warn).not.toHaveBeenCalled()
    expect(spec).toEqual({ params: { axis: tag, from: '0', to: '150' } })
  })

  it.each(['wg', 'wghtt', 'wg"t', 'w\\ht', 'wg t', '', 'ghté'])('drops the malformed tag %j with a warning, never the default', (tag) => {
    const warn = vi.fn()
    const variant = varAxisVariant({ params: { axis: tag, to: '5' } }, warn)
    expect(variant).toEqual({ params: { to: '5' } })
    expect(warn).toHaveBeenCalledTimes(1)
    expect(warn.mock.calls[0]![0]).toContain(`"axis:${tag}" is not an OpenType axis tag`)
  })

  it('never case-folds a tag', () => {
    expect(varAxisVariant({ params: { axis: 'grad' } }, vi.fn()).params!.axis).toBe('"grad"')
    expect(varAxisVariant({ params: { axis: 'GRAD' } }, vi.fn()).params!.axis).toBe('"GRAD"')
  })
})

describe('gradient-sweep fill decision', () => {
  it.each<Record<string, string>>([{}, { fill: 'false' }, { fill: 'maybe' }, { color: 'red' }])('leaves %j as declared', (params) => {
    expect(gradientSweepVariant({ params })).toEqual({})
  })

  it('adds the hard-edged paint, its travel and a schema for each when fill is true', () => {
    const variant = gradientSweepVariant({ params: { fill: 'true', color: 'red' } })
    expect(variant.params).toMatchObject({
      fill: 'true',
      color: 'red',
      'fill-start': '100%',
      'fill-end': '0%',
      'fill-size': '200%',
    })
    expect(variant.params!.paint).toContain('var(--kui-sweep-color, currentColor) 50%')
    expect(Object.keys(variant.schema!)).toEqual(['paint', 'fill-start', 'fill-end', 'fill-size'])
    expect(variant.schema!.paint).toMatchObject({ cssProperty: '--kui-sweep-paint', keywords: [variant.params!.paint] })
    expect(variant.schema!['fill-start']).toMatchObject({ cssProperty: '--kui-sweep-start', default: '100%' })
    expect(variant.schema!['fill-end']).toMatchObject({ cssProperty: '--kui-sweep-end', default: '0%' })
    expect(variant.schema!['fill-size']).toMatchObject({ cssProperty: '--kui-sweep-size', default: '200%' })
  })
})

describe('text styling — generated keyframes', () => {
  const expected: Array<[string, string]> = [
    ['kui-gradient-shimmer', `  @keyframes kui-gradient-shimmer {
    from {
      background-position: 200% 0;
    }
    to {
      background-position: -200% 0;
    }
  }`],
    ['kui-gradient-sweep', `  @keyframes kui-gradient-sweep {
    from {
      background-position: var(--kui-sweep-start, 220%) 0;
    }
    to {
      background-position: var(--kui-sweep-end, -60%) 0;
    }
  }`],
    ['kui-highlight-sweep', `  @keyframes kui-highlight-sweep {
    to {
      background-size: 100% 100%;
    }
  }`],
    ['kui-underline-draw', `  @keyframes kui-underline-draw {
    to {
      background-size: 100% 2px;
    }
  }`],
    ['kui-text-outline-fill', `  @keyframes kui-text-outline-fill {
    to {
      -webkit-text-fill-color: currentColor;
    }
  }`],
    ['kui-var-weight', `  @keyframes kui-var-weight {
    from {
      font-weight: var(--kui-from-weight, 100);
    }
    to {
      font-weight: var(--kui-to-weight, 800);
    }
  }`],
    ['kui-var-width', `  @keyframes kui-var-width {
    from {
      font-stretch: var(--kui-from-width, 75%);
    }
    to {
      font-stretch: var(--kui-to-width, 125%);
    }
  }`],
    ['kui-var-slant', `  @keyframes kui-var-slant {
    from {
      font-style: oblique var(--kui-from-slant, 0deg);
    }
    to {
      font-style: oblique var(--kui-to-slant, 10deg);
    }
  }`],
    ['kui-var-axis', `  @keyframes kui-var-axis {
    from {
      font-variation-settings: var(--kui-axis, "wght") var(--kui-from-axis, 100);
    }
    to {
      font-variation-settings: var(--kui-axis, "wght") var(--kui-to-axis, 900);
    }
  }`],
    ['kui-marquee', `  @keyframes kui-marquee {
    to {
      translate: -50% 0;
    }
  }`],
    ['kui-redaction-reveal', `  @keyframes kui-redaction-reveal {
    to {
      --kui-redaction-x: 100%;
    }
  }`],
    ['kui-text-3d-extrude', `  @keyframes kui-text-3d-extrude {
    from {
      rotate: var(--kui-gate-from-angle, var(--kui-from-angle, -20deg));
      translate: 0 var(--kui-gate-distance, var(--kui-distance, 32px));
    }
    to {
      rotate: 0deg;
      translate: 0 0;
    }
  }`],
  ]

  const target = (): Record<string, string> => generatedKeyframeTargets().find((target) => target.file === 'src/css/text.css')!.blocks

  it('is the sixth target, appended after the earlier stylesheets', () => {
    expect(generatedKeyframeTargets().find((target) => target.file === 'src/css/text.css')!.file).toBe('src/css/text.css')
    expect(Object.keys(target())).toEqual([...expected.map(([id]) => id), ...[...SPLIT_TRACK_SETS, ...PLAYBACK_TRACK_SETS].flatMap(({ tracks }) => tracks.map(({ id }) => id))])
  })

  it.each(expected)('%s renders to exactly the bytes text.css ships', (id, css) => {
    expect(target()[id]).toBe(css)
    expect(textCss.split(`@keyframes ${id} {`)).toHaveLength(2)
    expect(textCss).toContain(css)
  })

  it('renders every track against the primitive that plays it', () => {
    const tracks = TEXT_TRACK_SETS.flatMap(({ primitive, tracks: set }) =>
      set.map((track) => trackKeyframesCss(track, primitive.parameters)),
    )
    expect(tracks).toEqual(expected.map(([, css]) => css))
  })
})
