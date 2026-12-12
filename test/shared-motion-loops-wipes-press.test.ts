import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { compile } from '../src/core/compile.js'
import { parse } from '../src/core/parse.js'
import { presetFromDescriptor } from '../src/effects/catalog/descriptor-bindings.js'
import {
  generatedKeyframeBlocks,
  generatedKeyframeTargets,
  trackKeyframesCss,
  trackKeyframesInlineCss,
} from '../src/effects/catalog/track-css.js'
import type { PresetDescriptor, TrackDescriptor } from '../src/shared/motion/descriptors.js'
import {
  AMBIENT_FLOAT_DESCRIPTOR,
  AMBIENT_ORBIT_DESCRIPTOR,
  AMBIENT_TINT_DESCRIPTOR,
  LOOP_PRESETS,
  LOOP_TRACK_SETS,
} from '../src/shared/motion/loops.js'
import { PRESS_DESCRIPTOR, PRESS_PARAMETERS, PRESS_PRESET_NAME, PRESS_TIMING } from '../src/shared/motion/press.js'
import { WIPE_DESCRIPTOR, WIPE_PRESETS, WIPE_TRACK_SETS } from '../src/shared/motion/reveals.js'
import { catalogRegistry } from './support/registry.js'

const read = (file: string): string => readFileSync(join(process.cwd(), file), 'utf8')
const ambientCss = read('src/css/ambient.css')
const mediaCss = read('src/css/media.css')
const interactionCss = read('src/css/interaction.css')
const presetsCss = read('src/css/presets.generated.css')
const registry = catalogRegistry()
const run = (source: string) => compile(parse(source), registry, 'time')

const GATE = 'var(--kui-gate-distance, var(--kui-distance'
const hold = (id: string, lines: string[]): string =>
  [`  @keyframes ${id} {`, '    0%,', '    100% {', '      translate: 0 0;', '    }', '    50% {', ...lines, '    }', '  }'].join('\n')

describe('loops — the four ambient names', () => {
  // [name, primitive, track, period (the `duration` the name plays at), preset params]
  const rows: Array<[string, string, string, string, Record<string, string> | undefined]> = [
    ['wave-blob', 'ambient-tint', 'kui-wave-blob', '12s', { duration: '12s' }],
    ['float', 'ambient-float', 'kui-float', '4s', undefined],
    ['bob', 'ambient-float', 'kui-bob', '2s', { duration: '2s', distance: '8px' }],
    ['orbit', 'ambient-orbit', 'kui-orbit', '3.5s', undefined],
  ]

  it('describes exactly these four, in catalog order', () => {
    expect(LOOP_PRESETS.map((preset) => preset.name)).toEqual(rows.map(([name]) => name))
  })

  it.each(rows)('%s plays %s/%s with a %s period and registers unchanged', (...row) => {
    const [name, primitive, track, period, params] = row
    const descriptor = LOOP_PRESETS.find((candidate) => candidate.name === name)!
    expect(descriptor).toMatchObject({ primitive, track, phase: 'idle', repeat: 'infinite' })
    expect(descriptor.params).toEqual(params)
    const expected = { name, primitive, keyframes: track, ...(params ? { params } : {}), phase: 'idle' }
    expect(presetFromDescriptor(descriptor)).toEqual(expected)
    expect(registry.resolve(name)!.preset).toEqual(expected)
    // The period: the preset's own duration, else the primitive's default.
    const resolved = registry.resolve(name)!
    expect(resolved.preset.params?.duration ?? resolved.primitive.parameters.duration!.default).toBe(period)
  })

  it('ships each period as a generated rule', () => {
    for (const [name, primitive, , period] of rows) {
      const rule = presetsCss.slice(presetsCss.indexOf(`[data-kui-fx~='${name}'] {`))
      expect(rule.slice(0, rule.indexOf('}')), name).toContain(`--kui-${primitive}-duration: ${period};`)
    }
  })

  it('keeps bob a separate track from float, reading 8px where float reads 14px', () => {
    expect(LOOP_PRESETS.find((p) => p.name === 'float')!.track).not.toBe(LOOP_PRESETS.find((p) => p.name === 'bob')!.track)
    expect(generatedKeyframeTargets().find((target) => target.file === 'src/css/ambient.css')!.blocks['kui-float']).toContain(`${GATE}, 14px))`)
    expect(generatedKeyframeTargets().find((target) => target.file === 'src/css/ambient.css')!.blocks['kui-bob']).toContain(`${GATE}, 8px))`)
  })

  it('registers the three primitives with the descriptor channels and parameters', () => {
    for (const descriptor of [AMBIENT_TINT_DESCRIPTOR, AMBIENT_FLOAT_DESCRIPTOR, AMBIENT_ORBIT_DESCRIPTOR]) {
      const primitive = registry.getPrimitive(descriptor.id)!
      expect(primitive.channels).toEqual(descriptor.channels)
      for (const [name, spec] of Object.entries(descriptor.parameters)) {
        // The registry namespaces each primitive's custom property, so compare the schema itself.
        expect(primitive.parameters[name], name).toMatchObject({ type: spec.type, default: spec.default })
      }
    }
    expect(AMBIENT_ORBIT_DESCRIPTOR.parameters.ease!.default).toBe('linear')
    expect(AMBIENT_TINT_DESCRIPTOR.parameters.from!.default).toBe('')
  })
})

describe('loops — repeat stays on the preset, not the track', () => {
  it('turns on infinite per name in ambient.css', () => {
    for (const { name } of LOOP_PRESETS) {
      expect(ambientCss).toContain(`[data-kui-fx~='${name}'] {`)
      expect(ambientCss).toContain(`--kui-fx-${name}-iterations: infinite;`)
    }
  })

  it('gives a composed one-shot track its own count, with no repeat leaking across', () => {
    for (const loop of LOOP_PRESETS) {
      // wipe-up reveals with a mask, so it composes with every loop.
      expect(run(`${loop.name}, wipe-up`).declarations['animation-iteration-count']).toBe(
        `var(--kui-fx-${loop.name}-iterations, 1), var(--kui-fx-wipe-up-iterations, 1)`,
      )
    }
  })

  it.each(['wave-blob', 'orbit'])('composes %s with fade-up using separate iteration counts', (loop) => {
    const plan = run(`${loop}, fade-up`)
    expect(plan.fxNames).toEqual([loop, 'fade-up'])
    expect(plan.declarations['animation-iteration-count']).toBe(
      `var(--kui-fx-${loop}-iterations, 1), var(--kui-fx-fade-up-iterations, 1)`,
    )
  })

  it.each(['float', 'bob'])('keeps %s and refuses fade-up when both write translate', (loop) => {
    const plan = run(`${loop}, fade-up`)
    expect(plan.fxNames).toEqual([loop])
    expect(plan.warnings).toContain(
      `cannot compose: "${loop}" and "fade-up" both animate translate. ` +
      `Dropped "fade-up" — only "${loop}" will run. Apply them to nested elements, or register a combined effect.`,
    )
  })

  it('lets an authored repeat win over the stylesheet', () => {
    expect(run('orbit repeat:2').declarations['animation-iteration-count']).toBe('2')
  })

  it('does not carry the repeat into the registered preset row', () => {
    for (const loop of LOOP_PRESETS) expect(presetFromDescriptor(loop)).not.toHaveProperty('repeat')
  })
})

describe('loops — exact CSS bytes', () => {
  const expected: Record<string, string> = {
    'kui-wave-blob': [
      '  @keyframes kui-wave-blob {',
      '    0%,',
      '    100% {',
      '      background-position: 20% 30%;',
      '      background-size: 140% 140%;',
      '    }',
      '    33% {',
      '      background-position: 70% 20%;',
      '      background-size: 160% 160%;',
      '    }',
      '    66% {',
      '      background-position: 50% 75%;',
      '      background-size: 120% 120%;',
      '    }',
      '  }',
    ].join('\n'),
    'kui-float': hold('kui-float', [`      translate: 0 calc(${GATE}, 14px)) * -1);`]),
    'kui-bob': hold('kui-bob', [`      translate: 0 calc(${GATE}, 8px)) * -1);`]),
    'kui-orbit': ['  @keyframes kui-orbit {', '    to {', '      rotate: var(--kui-to-angle, 360deg);', '    }', '  }'].join('\n'),
  }

  it.each(Object.entries(expected))('renders %s to the bytes ambient.css ships', (id, css) => {
    const rendered = LOOP_TRACK_SETS.flatMap(({ primitive, tracks }) =>
      tracks.map((track) => [track.id, trackKeyframesCss(track, primitive.parameters)] as const),
    )
    expect(Object.fromEntries(rendered)[id]).toBe(css)
    expect(generatedKeyframeTargets().find((target) => target.file === 'src/css/ambient.css')!.blocks[id]).toBe(css)
    expect(ambientCss).toContain(`${css}\n`)
  })

  it('stops wave-blob at exactly 0%/100%, 33% and 66%', () => {
    const stops = LOOP_TRACK_SETS[0]!.tracks[0]!.stops.map((stop) => stop.at)
    expect(stops).toEqual([[0, 100], 33, 66])
  })
})

describe('wipes — the four rectangular names', () => {
  const rows: Array<[string, string, string]> = [
    ['wipe-up', 'kui-wipe-up', 'top'],
    ['wipe-down', 'kui-wipe-down', 'bottom'],
    ['wipe-left', 'kui-wipe-left', 'left'],
    ['wipe-right', 'kui-wipe-right', 'right'],
  ]

  it('describes exactly these four, in catalog order', () => {
    expect(WIPE_PRESETS.map((preset) => preset.name)).toEqual(rows.map(([name]) => name))
  })

  it.each(rows)('%s plays %s towards %s and registers unchanged', (name, track, direction) => {
    const expected = { name, primitive: 'media-wipe', keyframes: track, cloak: true }
    expect(presetFromDescriptor(WIPE_PRESETS.find((preset) => preset.name === name)!)).toEqual(expected)
    expect(registry.resolve(name)!.preset).toEqual(expected)
    const css = `  @keyframes ${track} { from { --kui-wipe-progress: 0%; } to { --kui-wipe-progress: 100%; } }`
    expect(generatedKeyframeTargets().find((target) => target.file === 'src/css/media.css')!.blocks[track]).toBe(css)
    expect(mediaCss).toContain(`${css}\n`)
    expect(mediaCss).toContain(
      `[data-kui-fx~='${name}'] {\n    mask-image: linear-gradient(to ${direction}, #000 var(--kui-wipe-progress), transparent 0);`,
    )
  })

  it('animates only the mask edge', () => {
    expect(run('wipe-up').channels).toEqual(['clip', 'mask'])
    expect(run('wipe-up, mask-reveal').warnings.join()).toContain('both animate mask')
    for (const { tracks } of WIPE_TRACK_SETS) {
      for (const track of tracks) {
        const properties = track.stops.flatMap((stop) => stop.declarations.map((declaration) => declaration.property))
        expect(properties, track.id).toEqual(['--kui-wipe-progress', '--kui-wipe-progress'])
      }
    }
    const blocks = generatedKeyframeTargets().find((target) => target.file === 'src/css/media.css')!.blocks
    const css = WIPE_TRACK_SETS.flatMap(({ tracks }) => tracks.map((track) => blocks[track.id])).join('\n')
    expect(css).not.toMatch(/\b(width|height|margin|padding|translate|scale|transform|position)\b/)
  })

  it('registers media-wipe with the descriptor timelines and parameters, and keeps its web variant', () => {
    const primitive = registry.getPrimitive('media-wipe')!
    expect(primitive.supportedTimelines).toEqual(['time', 'view', 'scroll', 'pin'])
    expect(primitive.channels).toEqual(['clip'])
    expect(WIPE_DESCRIPTOR.parameters['start-inset']!.default).toBe('50%')
    for (const [name, spec] of Object.entries(WIPE_DESCRIPTOR.parameters)) {
      expect(primitive.parameters[name], name).toMatchObject(spec)
    }
    expect(primitive.variantFor).toBeTypeOf('function')
  })
})

describe('press depth — scale and timing', () => {
  const primitive = registry.getPrimitive('press')!

  it('pins the name, primitive and channels', () => {
    expect(PRESS_PRESET_NAME).toBe('press-depth')
    expect(registry.resolve(PRESS_PRESET_NAME)!.preset).toMatchObject({ name: 'press-depth', primitive: PRESS_DESCRIPTOR.id })
    expect(PRESS_DESCRIPTOR.channels).toEqual(['scale', 'shadow'])
    expect(primitive.channels).toEqual(['scale', 'shadow'])
  })

  it('shares the scale parameter and the 120ms ease-out timing with the registered primitive', () => {
    expect(PRESS_PARAMETERS.scale).toEqual({
      type: 'number',
      default: '0.96',
      cssProperty: '--kui-press-scale',
      finite: true,
      minimum: 0,
    })
    expect(primitive.parameters.scale).toMatchObject(PRESS_PARAMETERS.scale)
    expect(PRESS_TIMING).toEqual({ duration: '120ms', ease: 'ease-out' })
    expect(primitive.parameters.duration).toMatchObject({ default: PRESS_TIMING.duration, cssProperty: '--kui-press-duration' })
    expect(primitive.parameters.ease).toMatchObject({ default: PRESS_TIMING.ease, cssProperty: '--kui-press-ease' })
  })

  it('shares the registered shadow depth and color settings in parameter order', () => {
    expect(Object.keys(primitive.parameters)).toEqual(['duration', 'delay', 'ease', 'scale', 'depth', 'color'])
    expect(Object.keys(PRESS_DESCRIPTOR.parameters)).toEqual(['scale', 'depth', 'color'])
    expect(primitive.parameters.depth).toEqual({ type: 'length', default: '2px', cssProperty: '--kui-press-shadow-depth' })
    expect(primitive.parameters.color).toEqual({ type: 'color', default: '', cssProperty: '--kui-press-shadow-color' })
    expect(PRESS_DESCRIPTOR.parameters.depth).toEqual(primitive.parameters.depth)
    expect(PRESS_DESCRIPTOR.parameters.color).toEqual(primitive.parameters.color)
  })

  it('leaves the other state families on their own duration and ease-out', () => {
    expect(registry.getPrimitive('group-dim')!.parameters.duration).toMatchObject({ default: '260ms' })
    expect(registry.getPrimitive('group-dim')!.parameters.ease).toMatchObject({ default: 'ease-out' })
    expect(registry.getPrimitive('group-expand')!.parameters.duration).toMatchObject({ default: '400ms' })
  })

  it('keeps the :active selector, the scale read and the shadow in web CSS', () => {
    expect(interactionCss).toContain("[data-kui-fx~='press-depth']:active {")
    expect(interactionCss).toContain('scale: var(--kui-press-scale, 0.96);')
    expect(registry.resolve(PRESS_PRESET_NAME)!.preset.transitions).toEqual([{ property: 'scale' }, { property: 'box-shadow' }])
  })
})

describe('track rendering — stop lists and the single-line form', () => {
  const track: TrackDescriptor = {
    id: 'kui-probe',
    stops: [
      { at: [0, 100], declarations: [{ property: 'opacity', values: [{ literal: '1' }] }] },
      {
        at: 'to',
        declarations: [
          { property: 'clip-path', values: [{ literal: 'inset(0)' }] },
          { property: 'translate', values: [{ literal: '0' }, { param: 'distance' }] },
        ],
      },
    ],
  }
  const parameters = { distance: { type: 'length', default: '9px', cssProperty: '--kui-distance' } } as const

  it('writes a stop list one percentage per line', () => {
    expect(trackKeyframesCss(track, parameters)).toBe(
      [
        '  @keyframes kui-probe {',
        '    0%,',
        '    100% {',
        '      opacity: 1;',
        '    }',
        '    to {',
        '      clip-path: inset(0);',
        `      translate: 0 var(--kui-gate-distance, var(--kui-distance, 9px));`,
        '    }',
        '  }',
      ].join('\n'),
    )
  })

  it('writes the single-line form with every declaration of a stop', () => {
    expect(trackKeyframesInlineCss(track, parameters)).toBe(
      '  @keyframes kui-probe { 0%,\n    100% { opacity: 1; } to { clip-path: inset(0); ' +
        'translate: 0 var(--kui-gate-distance, var(--kui-distance, 9px)); } }',
    )
  })
})

describe('generated keyframe targets', () => {
  it('names each stylesheet once, entrance first, and splices into files that already hold the blocks', () => {
    const targets = generatedKeyframeTargets()
    expect(targets.map((target) => target.file)).toEqual(['src/css/entrance.css', 'src/css/ambient.css', 'src/css/media.css', 'src/css/tween.css', 'src/css/feedback.css', 'src/css/text.css', 'src/css/numbers.css', 'src/css/scroll.css', 'src/css/interaction.css', 'src/css/forms.css', 'src/css/navigation.css', 'src/css/svg.css', 'src/css/view-transitions.css', 'src/css/curtains.css', 'src/showcase/showcase.css', 'src/css/three-d.css', 'src/css/motion-path.css'])
    expect(targets[0]!.blocks).toEqual(generatedKeyframeBlocks())
    expect(Object.keys(targets[1]!.blocks)).toEqual([
      'kui-wave-blob',
      'kui-float',
      'kui-bob',
      'kui-orbit',
      'kui-gradient-mesh',
      'kui-aurora',
      'kui-gradient-rotate-border',
      'kui-gradient-border',
      'kui-scanline',
      'kui-dot-grid-drift',
      'kui-line-grid-drift',
      'kui-starfield',
      'kui-spotlight-follow',
      'kui-floating-shapes',
      'kui-glow-pulse',
    ])
    expect(Object.keys(targets[2]!.blocks)).toEqual([
      'kui-wipe-up',
      'kui-wipe-down',
      'kui-wipe-left',
      'kui-wipe-right',
      'kui-blur-up',
      'kui-duotone-hover',
      'kui-grayscale-hover',
      'kui-saturate-hover',
      'kui-wipe-circle',
      'kui-wipe-diagonal',
      'kui-curtain-reveal',
      'kui-before-after-wipe',
      'kui-mask-reveal',
      'kui-ken-burns',
      'kui-ken-burns-out',
      'kui-image-parallax-frame',
      'kui-lightbox-open',
    ])
    for (const { file, blocks } of targets) {
      const css = read(file)
      for (const [id, block] of Object.entries(blocks)) {
        expect(css.split(`@keyframes ${id} {`).length, id).toBe(2)
        expect(css, id).toContain(block)
      }
    }
  })

  it('counts nine names across the three moves', () => {
    const names: PresetDescriptor['name'][] = [...LOOP_PRESETS, ...WIPE_PRESETS].map((preset) => preset.name)
    expect([...names, PRESS_PRESET_NAME]).toHaveLength(9)
    expect(new Set(names).size).toBe(8)
  })
})
