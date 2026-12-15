import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { AUTOPLAY_PARAM, HOVER_PARAM, PAUSE_PARAM } from '../src/effects/auto-motion.js'
import { generatedKeyframeTargets, trackKeyframesCss } from '../src/effects/catalog/track-css.js'
import { FORMS_PRESETS, clampStep, nextStep, prevStep } from '../src/effects/forms/index.js'
import { DECK_LIGHTBOX_PARAM } from '../src/core/deck-viewer.js'
import { SCOPE_PARAM } from '../src/core/target.js'
import { DECK_CONTROLS_PARAM } from '../src/effects/step-index.js'
import {
  FORMS_PRESET_DESCRIPTORS,
  FORMS_PRIMITIVE_DESCRIPTORS,
  FORMS_TRACK_SETS,
  STEP_PROGRESS_DESCRIPTOR,
} from '../src/shared/forms/descriptors.js'
import {
  computeStrength,
  nextSubmitStage,
  rangeFill,
  rangePercent,
  rangeValueAt,
  snapRangeValue,
} from '../src/shared/forms/logic.js'
import { catalogRegistry } from './support/registry.js'

const formsCss = readFileSync(join(process.cwd(), 'src/css/forms.css'), 'utf8')
const registry = catalogRegistry()
const TIMING = ['duration', 'delay', 'ease']

describe('password strength', () => {
  it.each([
    ['', 0],
    ['abcde', 0],
    ['abcdef', 1],
    ['abcdefghij', 2],
    ['abCD', 1],
    ['1', 1],
    ['!', 1],
    ['abcdefghi', 1],
    ['abcdefghijAB1!', 4],
  ])('scores %j as %i', (value, score) => {
    expect(computeStrength(value)).toBe(score)
  })
})

describe('submit stages', () => {
  it('walks idle, loading, done and back to idle', () => {
    expect((['idle', 'loading', 'done'] as const).map(nextSubmitStage)).toEqual(['loading', 'done', 'idle'])
  })
})

describe('range math', () => {
  it.each([
    [[50, 0, 100], 50, '50.00%'],
    [[25, 0, 200], 12.5, '12.50%'],
    [[5, 5, 5], 0, '0.00%'],
    [[7, 10, 5], 0, '0.00%'],
    [[-10, 0, 100], -10, '-10.00%'],
    [[0, -50, 50], 50, '50.00%'],
    [[1, 0, 3], 33.33333333333333, '33.33%'],
  ] as const)('reads %j as %d percent', ([value, min, max], percent, fill) => {
    expect(rangePercent(value, min, max)).toBe(percent)
    expect(rangeFill(value, min, max)).toBe(fill)
  })

  it.each([
    [[7, 0, 100, 5], 5],
    [[8, 0, 100, 5], 10],
    [[-5, 0, 100, 5], 0],
    [[500, 0, 100, 5], 100],
    [[99, 0, 100, 7], 98],
    [[13, 0, 100, 0], 13],
    [[13, 0, 100, NaN], 13],
    [[3, 5, 5, 1], 5],
    [[10, 1, 10, 2], 9],
    [[3, 1, 10, 2], 3],
  ] as const)('snaps %j to %d', ([value, min, max, step], expected) => {
    expect(snapRangeValue(value, min, max, step)).toBe(expected)
  })

  it.each([
    [[50, 0, 100, 1], 50],
    [[50, 0, 200, 10], 100],
    [[25, 10, 20, 0], 12.5],
    [[-20, 0, 100, 5], 0],
    [[140, 0, 100, 5], 100],
    [[33, 0, 100, 5], 35],
    [[50, 5, 5, 1], 5],
    [[0, -50, 50, 1], -50],
    [[62.5, 0, 8, 0.25], 5],
  ] as const)('puts %j at value %d', ([percent, min, max, step], expected) => {
    expect(rangeValueAt(percent, min, max, step)).toBe(expected)
  })
})

describe('step progress', () => {
  it('wraps the index with the carousel helpers the forms entry re-exports', () => {
    expect([nextStep(0, 4), nextStep(3, 4), nextStep(2, 0)]).toEqual([1, 0, 0])
    expect([prevStep(0, 4), prevStep(1, 4), prevStep(0, 0)]).toEqual([3, 0, 0])
    expect([clampStep(6, 4), clampStep(-1, 4), clampStep(2, 0)]).toEqual([2, 3, 0])
  })

  it('keeps carousel as step-progress with scope:self, without the own-subtree flag', () => {
    expect(FORMS_PRESET_DESCRIPTORS.find((preset) => preset.name === 'carousel')).toEqual({
      name: 'carousel',
      primitive: 'step-progress',
      phase: 'state',
      params: { scope: 'self' },
    })
    expect(registry.resolve('carousel')!.preset).toEqual({
      name: 'carousel',
      primitive: 'step-progress',
      params: { scope: 'self' },
      phase: 'state',
    })
  })

  it('declares the deck knobs the web shares, identically', () => {
    const { parameters } = STEP_PROGRESS_DESCRIPTOR
    expect(parameters.controls).toEqual(DECK_CONTROLS_PARAM)
    expect(parameters.autoplay).toEqual(AUTOPLAY_PARAM)
    expect(parameters.pause).toEqual(PAUSE_PARAM)
    expect(parameters.hover).toEqual(HOVER_PARAM)
    expect(parameters.lightbox).toEqual(DECK_LIGHTBOX_PARAM)
    expect(parameters.scope).toEqual(SCOPE_PARAM)
  })
})

describe('forms descriptors and the registry', () => {
  it('lists the ten primitives in catalog order', () => {
    expect(FORMS_PRIMITIVE_DESCRIPTORS.map((descriptor) => descriptor.id)).toEqual([
      'native-state', 'focus-ring', 'validate-shake', 'validate-check', 'strength-meter', 'toggle-morph',
      'radio-fill', 'range-fill', 'step-progress', 'submit-flow',
    ])
  })

  it.each(FORMS_PRIMITIVE_DESCRIPTORS.map((descriptor) => [descriptor.id, descriptor] as const))(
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
      expect(primitive.supportedTimelines).toEqual(descriptor.timelines ?? ['time'])
      expect(primitive.supportedActivations).toEqual(descriptor.activations)
      expect(primitive.perfClass).toBe('compositor')
      expect(primitive.reducedMotion).toBe(descriptor.reducedMotion ?? 'shorten')
    },
  )

  it('pins the renderer and default activation of each name', () => {
    const facts = FORMS_PRIMITIVE_DESCRIPTORS.map((descriptor) => {
      const primitive = registry.getPrimitive(descriptor.id)!
      return [descriptor.id, primitive.renderer, primitive.defaultActivation, primitive.reducedMotion]
    })
    expect(facts).toEqual([
      ['native-state', 'javascript', 'load', 'disable'],
      ['focus-ring', 'css-keyframes', 'focus/blur', 'shorten'],
      ['validate-shake', 'css-keyframes', 'click', 'shorten'],
      ['validate-check', 'css-keyframes', 'click', 'shorten'],
      ['strength-meter', 'javascript', 'load', 'disable'],
      ['toggle-morph', 'javascript', 'load', 'disable'],
      ['radio-fill', 'javascript', 'load', 'disable'],
      ['range-fill', 'javascript', 'load', 'disable'],
      ['step-progress', 'javascript', 'load', 'shorten'],
      ['submit-flow', 'javascript', 'load', 'disable'],
    ])
  })

  it('names every preset in order and registers the same rows', () => {
    expect(FORMS_PRESET_DESCRIPTORS.map((preset) => [preset.name, preset.primitive, preset.track ?? null, preset.phase ?? null])).toEqual([
      ['label-float', 'native-state', null, 'state'],
      ['input-underline-grow', 'native-state', null, 'state'],
      ['focus-ring-grow', 'focus-ring', 'kui-focus-ring-grow', null],
      ['validate-shake', 'validate-shake', 'kui-validate-shake', null],
      ['validate-check', 'validate-check', 'kui-validate-check', null],
      ['strength-meter', 'strength-meter', null, 'state'],
      ['toggle-morph', 'toggle-morph', null, 'state'],
      ['checkbox-draw', 'native-state', null, 'state'],
      ['radio-fill', 'radio-fill', null, 'state'],
      ['range-fill', 'range-fill', null, 'state'],
      ['submit-to-spinner-to-check', 'submit-flow', null, 'state'],
      ['step-progress', 'step-progress', null, 'state'],
      ['carousel', 'step-progress', null, 'state'],
    ])
    expect(FORMS_PRESETS.map((preset) => [preset.name, preset.requiresOwnSubtree ?? false])).toEqual([
      ['label-float', true], ['input-underline-grow', true], ['focus-ring-grow', false], ['validate-shake', false],
      ['validate-check', false], ['strength-meter', true], ['toggle-morph', true], ['checkbox-draw', true],
      ['radio-fill', true], ['range-fill', false], ['submit-to-spinner-to-check', true], ['step-progress', true],
      ['carousel', false],
    ])
  })
})

describe('forms.css keyframes', () => {
  const target = generatedKeyframeTargets().find((entry) => entry.file === 'src/css/forms.css')!

  it('generates the four tracks, found by file, in stylesheet order', () => {
    expect(Object.keys(target.blocks)).toEqual(['kui-focus-ring-grow', 'kui-validate-shake', 'kui-validate-check', 'kui-spin'])
  })

  it.each([
    ['kui-focus-ring-grow', '  @keyframes kui-focus-ring-grow {\n    from {\n      box-shadow: 0 0 0 0 var(--kui-ring-color, rgb(210 105 30 / 0.55));\n    }\n    to {\n      box-shadow: 0 0 0 5px var(--kui-ring-color, rgb(210 105 30 / 0.55));\n    }\n  }'],
    ['kui-validate-shake', '  @keyframes kui-validate-shake {\n    10%,\n    90% {\n      translate: -1px 0;\n    }\n    20%,\n    80% {\n      translate: 2px 0;\n    }\n    30%,\n    50%,\n    70% {\n      translate: -4px 0;\n    }\n    40%,\n    60% {\n      translate: 4px 0;\n    }\n  }'],
    ['kui-validate-check', '  @keyframes kui-validate-check {\n    to {\n      stroke-dashoffset: 0;\n    }\n  }'],
    ['kui-spin', '  @keyframes kui-spin {\n    to {\n      rotate: 360deg;\n    }\n  }'],
  ])('writes %s byte for byte, as forms.css ships it', (id, css) => {
    const { primitive, tracks } = FORMS_TRACK_SETS.find((set) => set.tracks.some((track) => track.id === id))!
    expect(trackKeyframesCss(tracks.find((track) => track.id === id)!, primitive.parameters)).toBe(css)
    expect(target.blocks[id]).toBe(css)
    expect(formsCss).toContain(`${css}\n`)
  })
})
