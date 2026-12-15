import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { presetFromDescriptor, primitiveFromDescriptor } from '../src/effects/catalog/descriptor-bindings.js'
import { generatedKeyframeBlocks, trackKeyframesCss } from '../src/effects/catalog/track-css.js'
import type { PresetDescriptor, PrimitiveDescriptor, TrackDescriptor } from '../src/shared/motion/descriptors.js'
import {
  DISTANCE_PARAMETERS,
  ENTRANCE_PRESET_DESCRIPTORS,
  FADE_PRESETS,
  FADE_UP,
  IN_UP_TRACK,
  LOGICAL_PRESETS,
  REVEAL_DESCRIPTOR,
  REVEAL_ONCE,
  REVEAL_TRACKS,
  SLIDE_PRESETS,
} from '../src/shared/motion/entrances.js'
import { ZOOM_PRESETS } from '../src/shared/motion/scale.js'
import { catalogRegistry } from './support/registry.js'

const entranceCss = readFileSync(fileURLToPath(new URL('../src/css/entrance.css', import.meta.url)), 'utf8')

describe('shared tracks — generated CSS matches the hand-written stylesheet', () => {
  it('renders every pilot track to the exact block entrance.css already holds', () => {
    const blocks = generatedKeyframeBlocks()
    expect(Object.keys(blocks)).toEqual(expect.arrayContaining(REVEAL_TRACKS.map((track) => track.id)))
    for (const block of Object.values(blocks)) {
      expect(entranceCss).toContain(`${block}\n`)
    }
  })

  it('keeps the gate fallback and omits the implicit resting endpoint', () => {
    const css = trackKeyframesCss(IN_UP_TRACK, REVEAL_DESCRIPTOR.parameters)
    expect(css).toContain('translate: 0 var(--kui-gate-distance, var(--kui-distance, 24px));')
    expect(css).not.toContain('to {')
  })
})

describe('shared tracks — rendering rules', () => {
  const track: TrackDescriptor = {
    id: 'kui-test',
    stops: [
      { at: 50, declarations: [{ property: 'translate', values: [{ param: 'distance', negate: true }, { literal: '0' }] }] },
      { at: 'to', declarations: [{ property: 'opacity', values: [{ literal: '1' }] }] },
    ],
  }

  it('writes a numeric stop as a percentage, a negated distance as calc(), and a literal as is', () => {
    expect(trackKeyframesCss(track, DISTANCE_PARAMETERS)).toBe(
      [
        '  @keyframes kui-test {',
        '    50% {',
        '      translate: calc(var(--kui-gate-distance, var(--kui-distance, 24px)) * -1) 0;',
        '    }',
        '    to {',
        '      opacity: 1;',
        '    }',
        '  }',
      ].join('\n'),
    )
  })

  it('refuses a parameter the primitive does not declare', () => {
    expect(() => trackKeyframesCss(IN_UP_TRACK, {})).toThrow('unknown parameter "opacity"')
  })
})

describe('shared descriptors — web bindings rebuild the registered rows', () => {
  const registry = catalogRegistry()

  it('rebuilds the pilot presets exactly', () => {
    for (const descriptor of ENTRANCE_PRESET_DESCRIPTORS) {
      expect(registry.resolve(descriptor.name)!.preset).toEqual(presetFromDescriptor(descriptor))
    }
  })

  it('lets an alias share a track and differ only in params', () => {
    const zoomIn = ZOOM_PRESETS.find((preset) => preset.name === 'zoom-in')!
    const popIn = ZOOM_PRESETS.find((preset) => preset.name === 'pop-in')!
    expect(popIn.track).toBe(zoomIn.track)
    expect(popIn.track).toBe('kui-zoom-in')
    expect(FADE_UP.params).toBeUndefined()
    expect(presetFromDescriptor(popIn).params).toEqual({ scale: '0.6', ease: 'back-out' })
  })

  it('rebuilds the registered primitives from their descriptors', () => {
    // The registry namespaces timing parameters on registration, so compare the descriptor's own facts.
    const built = primitiveFromDescriptor(REVEAL_DESCRIPTOR)
    expect(registry.getPrimitive('reveal')).toMatchObject({
      id: built.id,
      channels: built.channels,
      supportedTimelines: built.supportedTimelines,
      supportedActivations: built.supportedActivations,
    })
  })

  it('passes optional primitive facts through only when the descriptor states them', () => {
    const full: PrimitiveDescriptor = {
      id: 'probe',
      channels: ['opacity'],
      parameters: {},
      activations: ['manual'],
      reducedMotion: 'disable',
      perfClass: 'paint',
    }
    const built = primitiveFromDescriptor(full)
    expect(built.supportedActivations).toEqual(['manual'])
    expect(built.reducedMotion).toBe('disable')
    expect(built.perfClass).toBe('paint')
    const bare = primitiveFromDescriptor({ id: 'bare', channels: [], parameters: {} })
    expect(bare.supportedTimelines).toEqual(['time'])
  })

  it('omits cloak and phase from a preset that declares neither', () => {
    const plain: PresetDescriptor = { name: 'probe', primitive: 'reveal', track: 'kui-in' }
    expect(presetFromDescriptor(plain)).toEqual({ name: 'probe', primitive: 'reveal', keyframes: 'kui-in' })
  })
})

const DIST = 'var(--kui-gate-distance, var(--kui-distance, 24px))'
const DIR = 'var(--kui-dir, 1)'
const block = (id: string, at: 'from' | 'to', lines: string[]): string =>
  [`  @keyframes ${id} {`, `    ${at} {`, ...lines.map((line) => `      ${line};`), '    }', '  }'].join('\n')
const FROM = 'opacity: var(--kui-from-opacity, 0)'

describe('shared entrances — fades, slides, logical slides and reveal-once', () => {
  // [name, track, phase, params] — the left/right names map by origin, so they use the opposite track.
  const slide = { distance: '100px', opacity: '1' }
  const rows: Array<[string, string, 'entrance' | 'exit', Record<string, string> | undefined]> = [
    ['fade-in', 'kui-in', 'entrance', undefined],
    ['fade-out', 'kui-out', 'exit', undefined],
    ['fade-up', 'kui-in-up', 'entrance', undefined],
    ['fade-up-right', 'kui-in-up-right', 'entrance', undefined],
    ['fade-down', 'kui-in-down', 'entrance', undefined],
    ['fade-left', 'kui-in-right', 'entrance', undefined],
    ['fade-right', 'kui-in-left', 'entrance', undefined],
    ['fade-out-up', 'kui-out-up', 'exit', undefined],
    ['fade-out-down', 'kui-out-down', 'exit', undefined],
    ['fade-out-left', 'kui-out-left', 'exit', undefined],
    ['fade-out-right', 'kui-out-right', 'exit', undefined],
    ['slide-up', 'kui-in-up', 'entrance', slide],
    ['slide-down', 'kui-in-down', 'entrance', slide],
    ['slide-left', 'kui-in-right', 'entrance', slide],
    ['slide-right', 'kui-in-left', 'entrance', slide],
    ['slide-out-up', 'kui-out-up', 'exit', slide],
    ['slide-out-down', 'kui-out-down', 'exit', slide],
    ['slide-out-left', 'kui-out-left', 'exit', slide],
    ['slide-out-right', 'kui-out-right', 'exit', slide],
    ['slide-inline-start', 'kui-in-inline-end', 'entrance', slide],
    ['slide-inline-end', 'kui-in-inline-start', 'entrance', slide],
    ['slide-block-start', 'kui-in-up', 'entrance', slide],
    ['slide-block-end', 'kui-in-down', 'entrance', slide],
    ['reveal-once', 'kui-in-up', 'entrance', undefined],
  ]
  const descriptors = [...FADE_PRESETS, ...SLIDE_PRESETS, ...LOGICAL_PRESETS, REVEAL_ONCE]
  const registry = catalogRegistry()

  it.each(rows)('%s plays %s as %s and registers unchanged', (name, track, phase, params) => {
    const descriptor = descriptors.find((candidate) => candidate.name === name)!
    expect(descriptor).toMatchObject({ primitive: 'reveal', track, phase })
    expect(descriptor.params).toEqual(params)
    expect(descriptor.cloak).toBe(phase === 'entrance' ? true : undefined)
    expect(registry.resolve(name)!.preset).toEqual({
      name,
      primitive: 'reveal',
      keyframes: track,
      ...(params ? { params } : {}),
      ...(phase === 'entrance' ? { cloak: true } : {}),
      phase,
    })
  })

  it('describes exactly the listed names, each once', () => {
    expect(descriptors.map((descriptor) => descriptor.name)).toEqual(rows.map(([name]) => name))
    expect(ENTRANCE_PRESET_DESCRIPTORS.map((descriptor) => descriptor.name)).toEqual(
      expect.arrayContaining(rows.map(([name]) => name)),
    )
  })

  it('keeps aliases on the same track with their own defaults', () => {
    expect(descriptors.find((d) => d.name === 'slide-up')!.track).toBe('kui-in-up')
    expect(REVEAL_ONCE.track).toBe(FADE_UP.track)
    expect(REVEAL_ONCE.params).toBeUndefined()
  })

  it('renders every reveal track to the exact bytes entrance.css ships', () => {
    const expected: Record<string, string> = {
      'kui-in': block('kui-in', 'from', [FROM]),
      'kui-out': block('kui-out', 'to', ['opacity: 0']),
      'kui-in-up': block('kui-in-up', 'from', [FROM, `translate: 0 ${DIST}`]),
      'kui-in-down': block('kui-in-down', 'from', [FROM, `translate: 0 calc(${DIST} * -1)`]),
      'kui-in-left': block('kui-in-left', 'from', [FROM, `translate: ${DIST} 0`]),
      'kui-in-right': block('kui-in-right', 'from', [FROM, `translate: calc(${DIST} * -1) 0`]),
      'kui-out-up': block('kui-out-up', 'to', ['opacity: 0', `translate: 0 calc(${DIST} * -1)`]),
      'kui-out-down': block('kui-out-down', 'to', ['opacity: 0', `translate: 0 ${DIST}`]),
      'kui-out-left': block('kui-out-left', 'to', ['opacity: 0', `translate: calc(${DIST} * -1) 0`]),
      'kui-out-right': block('kui-out-right', 'to', ['opacity: 0', `translate: ${DIST} 0`]),
      'kui-in-inline-start': block('kui-in-inline-start', 'from', [FROM, `translate: calc(${DIST} * ${DIR}) 0`]),
      'kui-in-inline-end': block('kui-in-inline-end', 'from', [FROM, `translate: calc(${DIST} * ${DIR} * -1) 0`]),
      'kui-in-up-right': block('kui-in-up-right', 'from', [FROM, `translate: ${DIST} ${DIST}`]),
    }
    const blocks = generatedKeyframeBlocks()
    for (const [id, css] of Object.entries(expected)) {
      expect(blocks[id]).toBe(css)
      expect(entranceCss).toContain(`${css}\n`)
    }
    expect(Object.keys(blocks).slice(0, Object.keys(expected).length)).toEqual(Object.keys(expected))
  })

  it('leaves every entrance with no `to` stop and every exit with no `from` stop', () => {
    for (const [name, track, phase] of rows) {
      const css = generatedKeyframeBlocks()[track]!
      expect(css, name).not.toContain(phase === 'entrance' ? '    to {' : '    from {')
    }
  })
})
