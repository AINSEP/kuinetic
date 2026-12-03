import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { Registry } from '../src/core/registry.js'
import { generatedKeyframeTargets } from '../src/effects/catalog/track-css.js'
import { registerInteraction } from '../src/effects/catalog/interaction.js'
import { registerGestures } from '../src/effects/gestures/index.js'
import {
  CONTINUOUS_BORDER_DESCRIPTOR,
  HOVER_COMPACT_TRACK_SETS,
  HOVER_DESCRIPTORS,
  HOVER_PRESET_DESCRIPTORS,
  SPLIT_FLAP_TRACK_SETS,
  TRAIL_TRACK_SETS,
  timingParameters,
} from '../src/shared/motion/hover.js'
import { GROUP_DESCRIPTORS, STATE_PRESET_DESCRIPTORS } from '../src/shared/motion/states.js'

const interactionCss = readFileSync(join(process.cwd(), 'src/css/interaction.css'), 'utf8')
const registry = registerInteraction(registerGestures(new Registry()))
const primitives = [...HOVER_DESCRIPTORS, CONTINUOUS_BORDER_DESCRIPTOR, ...GROUP_DESCRIPTORS]
const TIMING = ['duration', 'delay', 'ease']

describe('hover and state descriptors', () => {
  it('lists the thirteen hover names, the auto beam and the two group names in catalog order', () => {
    expect(primitives.map((descriptor) => descriptor.id)).toEqual([
      'lift', 'pop', 'lift-shadow', 'shine-sweep', 'split-flap', 'border-draw', 'border-glow', 'beam-border',
      'underline-slide', 'underline-center', 'icon-wiggle', 'icon-spin', 'icon-bounce', 'beam-border-auto',
      'group-dim', 'group-expand',
    ])
  })

  it.each(primitives.map((descriptor) => [descriptor.id, descriptor] as const))(
    'registers %s with the descriptor channels, schema and facts',
    (id, descriptor) => {
      const primitive = registry.getPrimitive(id)!
      expect(primitive.channels).toEqual(descriptor.channels)
      expect(Object.keys(primitive.parameters)).toEqual(Object.keys(descriptor.parameters))
      for (const [name, spec] of Object.entries(descriptor.parameters)) {
        // The registry namespaces the timing slots per primitive and leaves the others as declared.
        const cssProperty = TIMING.includes(name) ? `--kui-${id}-${name}` : spec.cssProperty
        expect(primitive.parameters[name], name).toEqual({ ...spec, cssProperty })
      }
      expect(primitive.supportedTimelines).toEqual(descriptor.timelines)
      expect(primitive.supportedActivations).toEqual(descriptor.activations)
      expect(primitive.defaultActivation).toBe('load')
      expect(primitive.perfClass).toBe(descriptor.perfClass)
      expect(primitive.reducedMotion).toBe(descriptor.reducedMotion)
    },
  )

  it('pins channels, facts and the timing each family honours', () => {
    const by = Object.fromEntries(primitives.map((descriptor) => [descriptor.id, descriptor]))
    expect(by['split-flap']!.channels).toEqual(['skew', 'discrete'])
    expect(by['beam-border']!.channels).toEqual(['border', 'pseudo-before'])
    expect(by['group-expand']!.channels).toEqual(['group', 'subtree', 'discrete'])
    expect(Object.keys(by['icon-spin']!.parameters)).toEqual(['duration', 'delay'])
    expect(Object.keys(by['beam-border-auto']!.parameters)).toEqual(['duration', 'color', 'outset', 'arc', 'softness'])
    expect(by['beam-border-auto']!.reducedMotion).toBe('disable')
    expect(by['group-expand']!.perfClass).toBe('layout')
    expect(by['group-dim']!.parameters.duration!.default).toBe('260ms')
    expect(by['group-expand']!.parameters.duration!.default).toBe('400ms')
    expect(by['lift']!.parameters.duration!.default).toBe('220ms')
  })

  it('builds the timing slots with the given default duration and easing', () => {
    expect(timingParameters('1s', 'linear')).toEqual({
      duration: { type: 'time', default: '1s', cssProperty: '--kui-duration' },
      delay: { type: 'time', default: '0ms', cssProperty: '--kui-delay' },
      ease: { type: 'easing', default: 'linear', cssProperty: '--kui-ease' },
    })
    expect(timingParameters('2s').ease!.default).toBe('ease-out')
  })

  it('names every preset, with the track the keyframed ones play', () => {
    expect(HOVER_PRESET_DESCRIPTORS.map((preset) => [preset.name, preset.primitive, preset.track ?? null])).toEqual(
      [["lift","lift",null],["pop","pop",null],["lift-shadow","lift-shadow",null],["shine-sweep","shine-sweep","kui-shine-sweep"],["split-flap","split-flap","kui-split-flap"],["border-draw","border-draw",null],["border-glow","border-glow",null],["beam-border","beam-border","kui-beam-rotate"],["underline-slide","underline-slide",null],["underline-center","underline-center",null],["icon-wiggle","icon-wiggle","kui-icon-wiggle"],["icon-spin","icon-spin","kui-icon-spin"],["icon-bounce","icon-bounce","kui-icon-bounce"],["beam-border-auto","beam-border-auto","kui-beam-rotate"]],
    )
    expect(STATE_PRESET_DESCRIPTORS).toEqual([
      { name: 'press-depth', primitive: 'press' },
      { name: 'group-dim', primitive: 'group-dim', phase: 'state' },
      { name: 'group-expand', primitive: 'group-expand', phase: 'state' },
    ])
    for (const { name, primitive } of [...HOVER_PRESET_DESCRIPTORS, ...STATE_PRESET_DESCRIPTORS]) {
      expect(registry.resolve(name)!.preset, name).toMatchObject({ name, primitive })
    }
    expect(registry.resolve('group-dim')!.preset.phase).toBe('state')
    expect(registry.resolve('split-flap')!.preset.delivery).toBe('stylesheet-animation')
  })
})

describe('interaction.css keyframes', () => {
  const expected: Record<string, string> = {
    'kui-shine-sweep': [
      '  @keyframes kui-shine-sweep {',
      '    from { background-position: 120% 0; }',
      '    to { background-position: -20% 0; }',
      '  }',
    ].join('\n'),
    'kui-beam-rotate': [
      '  @keyframes kui-beam-rotate {',
      '    to { --kui-border-angle: 360deg; }',
      '  }',
    ].join('\n'),
    'kui-icon-wiggle': [
      '  @keyframes kui-icon-wiggle {',
      '    0%, 100% { rotate: 0deg; }',
      '    20% { rotate: -12deg; }',
      '    40% { rotate: 10deg; }',
      '    60% { rotate: -6deg; }',
      '    80% { rotate: 4deg; }',
      '  }',
    ].join('\n'),
    'kui-icon-spin': [
      '  @keyframes kui-icon-spin {',
      '    from { rotate: 0deg; }',
      '    to { rotate: 360deg; }',
      '  }',
    ].join('\n'),
    'kui-icon-bounce': [
      '  @keyframes kui-icon-bounce {',
      '    0%, 100% { translate: 0 0; }',
      '    30% { translate: 0 -7px; }',
      '    55% { translate: 0 1px; }',
      '    75% { translate: 0 -3px; }',
      '  }',
    ].join('\n'),
    'kui-split-flap': [
      '  @keyframes kui-split-flap {',
      '    0%,',
      '    100% {',
      '      transform: perspective(var(--kui-split-flap-perspective, 600px)) translateZ(0) rotateX(0deg);',
      '    }',
      '    50% {',
      '      transform: perspective(var(--kui-split-flap-perspective, 600px))',
      '        translateZ(calc(var(--kui-split-flap-perspective, 600px) * 0.16)) rotateX(-32deg);',
      '    }',
      '  }',
    ].join('\n'),
    'kui-trail-photo': [
      '  @keyframes kui-trail-photo {',
      '    0% {',
      '      opacity: 0;',
      '      scale: 0.7;',
      '    }',
      '    15%, 55% {',
      '      opacity: 1;',
      '      scale: 1;',
      '    }',
      '    100% {',
      '      opacity: 0;',
      '      scale: 0.9;',
      '    }',
      '  }',
    ].join('\n'),
  }

  it('is the interaction.css target, holding exactly the seven tracks', () => {
    const target = generatedKeyframeTargets().find((target) => target.file === 'src/css/interaction.css')!
    expect(target.file).toBe('src/css/interaction.css')
    expect(Object.keys(target.blocks)).toEqual(Object.keys(expected))
    const sets = [...HOVER_COMPACT_TRACK_SETS, ...SPLIT_FLAP_TRACK_SETS, ...TRAIL_TRACK_SETS]
    expect(sets.flatMap((set) => set.tracks.map((track) => track.id))).toEqual(Object.keys(expected))
  })

  it.each(Object.entries(expected))('renders %s to the bytes interaction.css ships', (id, css) => {
    expect(generatedKeyframeTargets().find((target) => target.file === 'src/css/interaction.css')!.blocks[id]).toBe(css)
    expect(interactionCss.split(`@keyframes ${id} {`)).toHaveLength(2)
    expect(interactionCss).toContain(`${css}\n`)
  })
})
