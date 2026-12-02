import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { presetFromDescriptor, primitiveFromDescriptor } from '../src/effects/catalog/descriptor-bindings.js'
import { generatedKeyframeBlocks, trackKeyframesCss } from '../src/effects/catalog/track-css.js'
import type { PresetDescriptor, PrimitiveDescriptor, TrackDescriptor } from '../src/shared/motion/descriptors.js'
import {
  DISTANCE_PARAMETERS,
  ENTRANCE_PRESET_DESCRIPTORS,
  ENTRANCE_TRACKS,
  FADE_UP,
  IN_UP_TRACK,
  POP_IN,
  REVEAL_DESCRIPTOR,
  ZOOM_IN,
  ZOOM_IN_TRACK,
} from '../src/shared/motion/entrances.js'
import { catalogRegistry } from './support/registry.js'

const entranceCss = readFileSync(fileURLToPath(new URL('../src/css/entrance.css', import.meta.url)), 'utf8')

describe('shared tracks — generated CSS matches the hand-written stylesheet', () => {
  it('renders every pilot track to the exact block entrance.css already holds', () => {
    const blocks = generatedKeyframeBlocks()
    expect(Object.keys(blocks)).toEqual(ENTRANCE_TRACKS.map((track) => track.id))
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
    expect(POP_IN.track).toBe(ZOOM_IN.track)
    expect(POP_IN.track).toBe(ZOOM_IN_TRACK.id)
    expect(FADE_UP.params).toBeUndefined()
    expect(presetFromDescriptor(POP_IN).params).toEqual({ scale: '0.6', ease: 'back-out' })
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
