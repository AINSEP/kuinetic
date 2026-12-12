import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { presetFromDescriptor } from '../src/effects/catalog/descriptor-bindings.js'
import { AMBIENT_PRESETS } from '../src/effects/catalog/ambient.js'
import { generatedKeyframeTargets, trackKeyframesCss } from '../src/effects/catalog/track-css.js'
import {
  AMBIENT_DRIFT_PARAMETERS,
  AMBIENT_GRADIENT_DESCRIPTOR,
  AMBIENT_GRADIENT_RING_DESCRIPTOR,
  AMBIENT_PRESET_DESCRIPTORS,
  AMBIENT_PULSE_DESCRIPTOR,
  AMBIENT_PULSE_PARAMETERS,
  AMBIENT_TRACK_SETS,
} from '../src/shared/motion/ambient.js'
import { AMBIENT_TINT_DESCRIPTOR, LOOP_PRESETS } from '../src/shared/motion/loops.js'
import { catalogRegistry } from './support/registry.js'

const ambientCss = readFileSync(join(process.cwd(), 'src/css/ambient.css'), 'utf8')
const presetsCss = readFileSync(join(process.cwd(), 'src/css/presets.generated.css'), 'utf8')
const registry = catalogRegistry()

describe('ambient — the fifteen names', () => {
  // [name, primitive, track, period, preset params]
  const rows: Array<[string, string, string, string, Record<string, string> | undefined]> = [
    ['gradient-mesh', 'ambient-gradient', 'kui-gradient-mesh', '10s', undefined],
    ['aurora', 'ambient-gradient', 'kui-aurora', '10s', undefined],
    ['gradient-rotate-border', 'ambient-gradient-ring', 'kui-gradient-rotate-border', '6s', { duration: '6s', ease: 'linear' }],
    ['gradient-border', 'ambient-gradient-ring', 'kui-gradient-border', '6s', { duration: '6s', ease: 'linear' }],
    ['scanline', 'ambient-tint', 'kui-scanline', '3.5s', { duration: '3.5s', ease: 'linear' }],
    ['dot-grid-drift', 'ambient-tint', 'kui-dot-grid-drift', '16s', { duration: '16s', ease: 'linear' }],
    ['line-grid-drift', 'ambient-tint', 'kui-line-grid-drift', '16s', { duration: '16s', ease: 'linear' }],
    ['starfield', 'ambient-tint', 'kui-starfield', '40s', { duration: '40s', ease: 'linear' }],
    ['spotlight-follow', 'ambient-tint', 'kui-spotlight-follow', '9s', { duration: '9s' }],
    ['wave-blob', 'ambient-tint', 'kui-wave-blob', '12s', { duration: '12s' }],
    ['float', 'ambient-float', 'kui-float', '4s', undefined],
    ['bob', 'ambient-float', 'kui-bob', '2s', { duration: '2s', distance: '8px' }],
    ['floating-shapes', 'ambient-float', 'kui-floating-shapes', '6s', { duration: '6s', distance: '10px' }],
    ['orbit', 'ambient-orbit', 'kui-orbit', '3.5s', undefined],
    ['glow-pulse', 'ambient-pulse', 'kui-glow-pulse', '2.2s', undefined],
  ]

  it('describes exactly these names, in catalog order, and registers them in that order', () => {
    expect(AMBIENT_PRESET_DESCRIPTORS.map((preset) => preset.name)).toEqual(rows.map(([name]) => name))
    expect(AMBIENT_PRESETS.map((preset) => preset.name)).toEqual(rows.map(([name]) => name))
    expect(new Set(registry.names().filter((name) => rows.some(([row]) => row === name)))).toEqual(
      new Set(rows.map(([name]) => name)),
    )
  })

  it('reuses the four commit-11 loop descriptors by identity', () => {
    for (const loop of LOOP_PRESETS) expect(AMBIENT_PRESET_DESCRIPTORS).toContain(loop)
  })

  it.each(rows)('%s plays %s/%s over %s and registers unchanged', (...row) => {
    const [name, primitive, track, period, params] = row
    const descriptor = AMBIENT_PRESET_DESCRIPTORS.find((candidate) => candidate.name === name)!
    expect(descriptor).toMatchObject({ primitive, track, phase: 'idle', repeat: 'infinite' })
    expect(descriptor.params).toEqual(params)
    const expected = { name, primitive, keyframes: track, ...(params ? { params } : {}), phase: 'idle' }
    expect(presetFromDescriptor(descriptor)).toEqual(expected)
    expect(AMBIENT_PRESETS.find((preset) => preset.name === name)).toEqual(expected)
    expect(registry.resolve(name)!.preset).toEqual(expected)
    const resolved = registry.resolve(name)!
    expect(resolved.preset.params?.duration ?? resolved.primitive.parameters.duration!.default).toBe(period)
  })

  it.each(rows)('%s keeps its own per-name iterations rule and ships its period', (...row) => {
    const [name, primitive, , period] = row
    expect(ambientCss).toContain(`[data-kui-fx~='${name}'] {`)
    expect(ambientCss).toContain(`--kui-fx-${name}-iterations: infinite;`)
    const rule = presetsCss.slice(presetsCss.indexOf(`[data-kui-fx~='${name}'] {`))
    expect(rule.slice(0, rule.indexOf('}')), name).toContain(`--kui-${primitive}-duration: ${period};`)
  })
})

describe('ambient — primitives', () => {
  it.each([
    [AMBIENT_GRADIENT_DESCRIPTOR, ['background']],
    [AMBIENT_GRADIENT_RING_DESCRIPTOR, ['pseudo-before', 'position']],
    [AMBIENT_PULSE_DESCRIPTOR, ['scale', 'opacity']],
  ] as const)('registers a primitive with the descriptor channels and parameters', (descriptor, channels) => {
    expect(descriptor.channels).toEqual(channels)
    const primitive = registry.getPrimitive(descriptor.id)!
    expect(primitive.channels).toEqual(channels)
    expect(primitive.reducedMotion).toBe('disable')
    for (const [name, spec] of Object.entries(descriptor.parameters)) {
      // Timing properties are namespaced per primitive at registration, so compare the schema itself.
      expect(primitive.parameters[name], name).toMatchObject({ type: spec.type, default: spec.default })
    }
  })

  it('gives the colour primitives two stops and the tint primitive one', () => {
    expect(Object.keys(AMBIENT_DRIFT_PARAMETERS)).toEqual(['duration', 'ease', 'from', 'to'])
    expect(AMBIENT_GRADIENT_DESCRIPTOR.parameters).toBe(AMBIENT_DRIFT_PARAMETERS)
    expect(AMBIENT_GRADIENT_RING_DESCRIPTOR.parameters).toBe(AMBIENT_DRIFT_PARAMETERS)
    expect(Object.keys(AMBIENT_TINT_DESCRIPTOR.parameters)).toEqual(['duration', 'ease', 'from'])
  })

  it('pins the pulse scale and namespaces its timing', () => {
    expect(AMBIENT_PULSE_PARAMETERS.scale).toEqual({
      type: 'number',
      default: '1.15',
      cssProperty: '--kui-pulse-scale',
      finite: true,
      minimum: 1,
    })
    expect(registry.getPrimitive('ambient-pulse')!.parameters.duration).toMatchObject({
      default: '2.2s',
      cssProperty: '--kui-ambient-pulse-duration',
    })
    expect(registry.getPrimitive('ambient-gradient')!.parameters.duration).toMatchObject({
      default: '10s',
      cssProperty: '--kui-ambient-gradient-duration',
    })
    expect(registry.getPrimitive('ambient-gradient-ring')!.parameters.ease).toMatchObject({
      default: 'ease-in-out',
      cssProperty: '--kui-ambient-gradient-ring-ease',
    })
  })
})

describe('ambient — exact CSS bytes', () => {
  const D = 'var(--kui-gate-distance, var(--kui-distance, 10px))'
  const block = (id: string, ...stops: Array<[string, string[]]>): string =>
    [
      `  @keyframes ${id} {`,
      ...stops.flatMap(([selector, lines]) => [
        `    ${selector} {`,
        ...lines.map((line) => `      ${line}`),
        '    }',
      ]),
      '  }',
    ].join('\n')
  const wipe = (id: string, from: string, to: string): string =>
    block(id, ['from', [`background-position: ${from};`]], ['to', [`background-position: ${to};`]])
  const home = '0%,\n    100%'

  const expected: Record<string, string> = {
    'kui-gradient-mesh': block(
      'kui-gradient-mesh',
      [home, ['background-position: 0% 0%, 100% 0%, 50% 100%;']],
      ['50%', ['background-position: 25% 35%, 75% 30%, 35% 70%;']],
    ),
    'kui-aurora': block(
      'kui-aurora',
      [home, ['background-position: 0% 50%, 100% 50%, 50% 0%;']],
      ['50%', ['background-position: 60% 30%, 40% 70%, 55% 60%;']],
    ),
    'kui-gradient-rotate-border': block('kui-gradient-rotate-border', ['from', ['--kui-gradient-border-position: 0%;']], ['to', ['--kui-gradient-border-position: 300%;']]),
    'kui-gradient-border': block('kui-gradient-border', ['from', ['--kui-gradient-border-position: 0%;']], ['to', ['--kui-gradient-border-position: 300%;']]),
    'kui-scanline': wipe('kui-scanline', '0 -120%', '0 120%'),
    'kui-dot-grid-drift': wipe('kui-dot-grid-drift', '0 0', '22px 22px'),
    'kui-line-grid-drift': wipe('kui-line-grid-drift', '0 0, 0 0', '0 26px, 26px 0'),
    'kui-starfield': wipe(
      'kui-starfield',
      '0 0, 0 0, 0 0, 0 0, 0 0, 0 0, 0 0',
      '170px 170px, 380px 380px, 210px 210px, 230px 230px, 250px 250px, 540px 540px, 290px 290px',
    ),
    'kui-spotlight-follow': block(
      'kui-spotlight-follow',
      [home, ['background-position: 10% 15%;']],
      ['25%', ['background-position: 85% 20%;']],
      ['50%', ['background-position: 80% 80%;']],
      ['75%', ['background-position: 15% 75%;']],
    ),
    'kui-floating-shapes': block(
      'kui-floating-shapes',
      [home, ['translate: 0 0;']],
      ['33%', [`translate: calc(${D} * 0.6) calc(${D} * -1);`]],
      ['66%', [`translate: calc(${D} * -0.6) calc(${D} * -0.4);`]],
    ),
    'kui-glow-pulse': block(
      'kui-glow-pulse',
      [home, ['scale: 1;', 'opacity: 0.6;']],
      ['50%', ['scale: var(--kui-pulse-scale, 1.15);', 'opacity: 1;']],
    ),
  }

  it('moves exactly these eleven tracks, none of the hand-written ones', () => {
    const ids = AMBIENT_TRACK_SETS.flatMap(({ tracks }) => tracks.map((track) => track.id))
    expect(ids).toHaveLength(11)
    expect(new Set(ids)).toEqual(new Set(Object.keys(expected)))
    expect(ids).not.toContain('kui-noise-overlay')
    expect(ids).not.toContain('kui-cloak-release')
  })

  it.each(Object.entries(expected))('renders %s to the bytes ambient.css ships', (id, css) => {
    const rendered = AMBIENT_TRACK_SETS.flatMap(({ primitive, tracks }) =>
      tracks.map((track) => [track.id, trackKeyframesCss(track, primitive.parameters)] as const),
    )
    expect(Object.fromEntries(rendered)[id]).toBe(css)
    expect(generatedKeyframeTargets().find((target) => target.file === 'src/css/ambient.css')!.blocks[id]).toBe(css)
    expect(ambientCss).toContain(`${css}\n`)
    expect(ambientCss.split(`@keyframes ${id} {`)).toHaveLength(2)
  })

  it('leaves the noise-overlay block commented out and the generated set free of it', () => {
    expect(ambientCss).toContain('@keyframes kui-noise-overlay {')
    expect(Object.keys(generatedKeyframeTargets().find((target) => target.file === 'src/css/ambient.css')!.blocks)).not.toContain('kui-noise-overlay')
  })
})
