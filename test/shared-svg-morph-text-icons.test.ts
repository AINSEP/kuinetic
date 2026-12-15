import { describe, expect, it } from 'vitest'
import { createMorph } from '../src/core/path-morph.js'
import { presetFromDescriptor } from '../src/effects/catalog/descriptor-bindings.js'
import { ICON_TOGGLE_DESCRIPTOR, ICON_TOGGLE_NAMES, iconPose, iconSemantics } from '../src/shared/svg/icons.js'
import type { IconKind } from '../src/shared/svg/icons.js'
import {
  PATH_MORPH_DESCRIPTOR,
  PATH_MORPH_PRESET_DESCRIPTORS,
  loopColorFrames,
  loopMorphs,
  loopPosition,
} from '../src/shared/svg/morph.js'
import {
  MAX_CURVED_TEXT,
  TEXT_PATH_DESCRIPTOR,
  TEXT_PATH_PRESET_DESCRIPTORS,
  curveLayout,
  parseOffsetRange,
  startOffsetAt,
  startOffsetValues,
} from '../src/shared/svg/text-path.js'
import { catalogRegistry } from './support/registry.js'

const registry = catalogRegistry()
const linear = (t: number): number => t
const square = 'M0 0 L10 0 L10 10 L0 10 Z'
const triangle = 'M0 0 L10 0 L5 10 Z'
const big = 'M0 0 L20 0 L20 20 L0 20 Z'
const unsupported = 'M0 0 Q'
const unsupportedReason = 'arc and shorthand commands (A S Q T) are not supported'

describe('morph loop shape sequencing', () => {
  it('pairs each shape with the next and the last with the first', () => {
    const { morphs, reason } = loopMorphs([square, triangle, big])
    expect(reason).toBeUndefined()
    expect(morphs!.map((morph) => morph.at(0))).toEqual([
      'M0,0 C3.33,0 6.67,0 10,0 C10,3.33 10,6.67 10,10 C6.67,10 3.33,10 0,10 C0,6.67 0,3.33 0,0 Z',
      'M0,0 C3.33,0 6.67,0 10,0 C9.17,1.67 8.33,3.33 7.5,5 C6.67,6.67 5.83,8.33 5,10 C3.33,6.67 1.67,3.33 0,0 Z',
      'M0,0 C6.67,0 13.33,0 20,0 C20,6.67 20,13.33 20,20 C13.33,20 6.67,20 0,20 C0,13.33 0,6.67 0,0 Z',
    ])
    expect(morphs!.map((morph) => morph.at(1))).toEqual([
      'M0,0 C3.33,0 6.67,0 10,0 C9.17,1.67 8.33,3.33 7.5,5 C6.67,6.67 5.83,8.33 5,10 C3.33,6.67 1.67,3.33 0,0 Z',
      'M0,0 C6.67,0 13.33,0 20,0 C20,6.67 20,13.33 20,20 C13.33,20 6.67,20 0,20 C0,13.33 0,6.67 0,0 Z',
      'M0,0 C3.33,0 6.67,0 10,0 C10,3.33 10,6.67 10,10 C6.67,10 3.33,10 0,10 C0,6.67 0,3.33 0,0 Z',
    ])
    expect(morphs![0]!.at(0.5)).toBe('M0,0 C3.33,0 6.67,0 10,0 C9.58,2.5 9.17,5 8.75,7.5 C6.67,8.33 4.58,9.17 2.5,10 C1.67,6.67 0.83,3.33 0,0 Z')
  })

  it('is the shared normaliser, not a copy: a pair is what createMorph builds', () => {
    const pair = createMorph(square, triangle).morph!
    const [first] = loopMorphs([square, triangle]).morphs!
    expect(first!.at(0.5)).toBe(pair.at(0.5))
    expect(first!.segmentCount).toBe(pair.segmentCount)
  })

  it('wraps a two-shape loop back to the start', () => {
    const { morphs } = loopMorphs([square, triangle])
    expect(morphs).toHaveLength(2)
    expect(morphs![1]!.at(1)).toBe('M0,0 C3.33,0 6.67,0 10,0 C10,3.33 10,6.67 10,10 C6.67,10 3.33,10 0,10 C0,6.67 0,3.33 0,0 Z')
    expect(morphs![1]!.at(0)).toBe('M0,0 C3.33,0 6.67,0 10,0 C9.17,1.67 8.33,3.33 7.5,5 C6.67,6.67 5.83,8.33 5,10 C3.33,6.67 1.67,3.33 0,0 Z')
  })

  it('morphs a single shape to itself', () => {
    const { morphs } = loopMorphs([square])
    const flat = 'M0,0 C3.33,0 6.67,0 10,0 C10,3.33 10,6.67 10,10 C6.67,10 3.33,10 0,10 C0,6.67 0,3.33 0,0 Z'
    expect(morphs).toHaveLength(1)
    expect([0, 0.5, 1].map((t) => morphs![0]!.at(t))).toEqual([flat, flat, flat])
  })

  it('reports the first shape that cannot be normalised, whichever end it sits at', () => {
    expect(loopMorphs([square, unsupported, triangle])).toEqual({ reason: `end path: ${unsupportedReason}` })
    expect(loopMorphs([unsupported, square])).toEqual({ reason: `start path: ${unsupportedReason}` })
    expect(loopMorphs([square, triangle, unsupported])).toEqual({ reason: `end path: ${unsupportedReason}` })
  })
})

describe('morph loop position', () => {
  it('walks the shapes in turn and wraps after the last', () => {
    const at = (elapsed: number) => loopPosition(elapsed, 300, 3, linear)
    expect(at(0)).toEqual({ index: 0, progress: 0, colorTime: 0 })
    expect(at(250)).toEqual({ index: 0, progress: 0.8333333333333334, colorTime: 0.8333333333333334 })
    expect(at(300)).toEqual({ index: 1, progress: 0, colorTime: 1 })
    expect(at(750)).toEqual({ index: 2, progress: 0.5, colorTime: 2.5 })
    expect(at(900)).toEqual({ index: 0, progress: 0, colorTime: 0 })
    expect(at(1000)).toEqual({ index: 0, progress: 0.3333333333333335, colorTime: 0.3333333333333335 })
    expect(at(2700)).toEqual({ index: 0, progress: 0, colorTime: 0 })
    expect(at(3000)).toEqual({ index: 1, progress: 0, colorTime: 1 })
  })

  it('shapes progress with the easing and clamps it to 0..1', () => {
    expect(loopPosition(450, 300, 2, (t) => t * t)).toEqual({ index: 1, progress: 0.25, colorTime: 1.25 })
    expect(loopPosition(450, 300, 2, (t) => t * 2)).toEqual({ index: 1, progress: 1, colorTime: 2 })
    expect(loopPosition(450, 300, 2, (t) => -t)).toEqual({ index: 1, progress: 0, colorTime: 1 })
  })
})

describe('morph loop colours', () => {
  it('has no frames without colours', () => {
    expect(loopColorFrames('', 3)).toEqual({ frames: [] })
    expect(loopColorFrames(' | ', 2)).toEqual({ frames: [] })
  })

  it('lists one colour per shape and repeats the first at the end', () => {
    expect(loopColorFrames('red | green|blue', 3)).toEqual({ frames: ['red', 'green', 'blue', 'red'] })
    expect(loopColorFrames('red', 1)).toEqual({ frames: ['red', 'red'] })
  })

  it('drops blank entries before counting', () => {
    expect(loopColorFrames('red||blue', 2)).toEqual({ frames: ['red', 'blue', 'red'] })
  })

  it('refuses a count that does not match the shapes', () => {
    expect(loopColorFrames('red|green', 3)).toEqual({
      frames: [],
      reason: 'morph colors must contain one color per shape, including the starting shape',
    })
  })
})

describe('text-path offset mapping', () => {
  const percent = parseOffsetRange('0%', '100%')!

  it('reads two lengths that share a unit', () => {
    expect(percent).toEqual({ from: 0, to: 100, unit: '%' })
    expect(parseOffsetRange('-20px', '40px')).toEqual({ from: -20, to: 40, unit: 'px' })
    expect(parseOffsetRange('10', '20')).toEqual({ from: 10, to: 20, unit: '' })
    expect(parseOffsetRange('.5em', '1.5em')).toEqual({ from: 0.5, to: 1.5, unit: 'em' })
    expect(parseOffsetRange('+5%', '-5%')).toEqual({ from: 5, to: -5, unit: '%' })
  })

  it('refuses mixed units and non-numbers', () => {
    expect(parseOffsetRange('0%', '100px')).toBeUndefined()
    expect(parseOffsetRange('abc', '1')).toBeUndefined()
    expect(parseOffsetRange('0', 'x')).toBeUndefined()
  })

  it('maps progress 0, 1 and beyond, unclamped', () => {
    expect([0, 0.25, 0.5, 1, 1.5, -0.5].map((p) => startOffsetAt(percent, p))).toEqual([
      '0%', '25%', '50%', '100%', '150%', '-50%',
    ])
  })

  it('runs backwards for a reversed range', () => {
    const reverse = parseOffsetRange('100%', '0%')!
    expect([0, 0.5, 1, 2].map((p) => startOffsetAt(reverse, p))).toEqual(['100%', '50%', '0%', '-100%'])
  })

  it('maps a generated curve range from minus one advance to zero', () => {
    const generated = { from: -120.5, to: 0, unit: 'px' }
    expect([0, 0.5, 1].map((p) => startOffsetAt(generated, p))).toEqual(['-120.5px', '-60.25px', '0px'])
  })

  it('samples 33 eased values for the native animation', () => {
    const values = startOffsetValues(percent, linear)
    expect(values).toHaveLength(33)
    expect([values[0], values[1], values[16], values[31], values[32]]).toEqual(['0%', '3.125%', '50%', '96.875%', '100%'])
    expect(startOffsetValues(percent, (t) => t * t, 4).join(';')).toBe('0%;6.25%;25%;56.25%;100%')
    expect(startOffsetValues({ from: 0, to: 10, unit: 'px' }, (t) => 1 - t, 2).join(';')).toBe('10px;5px;0px')
  })
})

describe('curve layout', () => {
  const box = { x: 0, y: 0, width: 10, height: 10 }

  it('boxes the curve from the origin and repeats the label to fill it', () => {
    expect(curveLayout({ x: 10, y: 20, width: 100, height: 50 }, 200, 25, 8)).toEqual({ box: [0, 0, 110, 70], count: 9 })
    expect(curveLayout({ x: -10, y: -20, width: 5, height: 5 }, 100, 30, 8)).toEqual({ box: [-10, -20, 10, 20], count: 5 })
  })

  it('never lets the box shrink below 1', () => {
    expect(curveLayout({ x: 0, y: 0, width: 0, height: 0 }, 100, 30, 8)).toEqual({ box: [0, 0, 1, 1], count: 5 })
  })

  it('refuses a measurement that is not a positive finite number', () => {
    expect(curveLayout(box, 0, 30, 8)).toBeUndefined()
    expect(curveLayout(box, 100, 0, 8)).toBeUndefined()
    expect(curveLayout(box, NaN, 5, 8)).toBeUndefined()
    expect(curveLayout({ ...box, width: NaN }, 100, 5, 8)).toBeUndefined()
    expect(curveLayout({ ...box, width: Infinity }, 100, 5, 8)).toBeUndefined()
  })

  it('refuses text past the cap and accepts exactly the cap', () => {
    expect(MAX_CURVED_TEXT).toBe(16384)
    expect(curveLayout(box, 5, 5, 8192)).toEqual({ box: [0, 0, 10, 10], count: 2 })
    expect(curveLayout(box, 5, 5, 8193)).toBeUndefined()
    expect(curveLayout(box, 1000, 5, 82)).toBeUndefined()
  })
})

describe('icon toggle poses', () => {
  const poses: Record<IconKind, unknown[]> = {
    hamburger: [
      { state: 'aria-expanded' },
      { value: 'true', panelHidden: false },
      { value: 'false', panelHidden: true },
    ],
    plus: [
      { state: 'aria-expanded', labels: { off: 'Expand', on: 'Collapse' } },
      { value: 'true', label: 'Collapse', panelHidden: false },
      { value: 'false', label: 'Expand', panelHidden: true },
    ],
    play: [
      { state: 'aria-pressed', labels: { off: 'Play', on: 'Pause' } },
      { value: 'true', label: 'Pause', panelHidden: false },
      { value: 'false', label: 'Play', panelHidden: true },
    ],
  }

  it.each(Object.entries(poses))('%s names its state attribute, labels and both poses', (kind, expected) => {
    const icon = kind as IconKind
    expect([iconSemantics(icon), iconPose(icon, true), iconPose(icon, false)]).toEqual(expected)
  })

  it('leaves a hamburger unlabelled', () => {
    expect(iconPose('hamburger', true).label).toBeUndefined()
    expect(iconPose('hamburger', false).label).toBeUndefined()
  })

  it('names the three toggles in catalog order', () => {
    expect(ICON_TOGGLE_NAMES).toEqual({ hamburger: 'hamburger-to-x', play: 'play-to-pause', plus: 'plus-to-minus' })
    expect(Object.keys(ICON_TOGGLE_NAMES)).toEqual(['hamburger', 'play', 'plus'])
  })
})

describe('svg morph, text-path and icon names — registry parity', () => {
  const properties = (id: string) => Object.fromEntries(
    Object.entries(registry.getPrimitive(id)!.parameters).map(([name, spec]) => [name, spec.cssProperty]),
  )

  it('registers the three javascript primitives from their descriptors, in schema order', () => {
    for (const descriptor of [TEXT_PATH_DESCRIPTOR, PATH_MORPH_DESCRIPTOR, ICON_TOGGLE_DESCRIPTOR]) {
      const primitive = registry.getPrimitive(descriptor.id)!
      expect(primitive.renderer, descriptor.id).toBe('javascript')
      expect(primitive.channels, descriptor.id).toEqual(descriptor.channels)
      expect(primitive.supportedTimelines, descriptor.id).toEqual(descriptor.timelines)
      expect(primitive.supportedActivations, descriptor.id).toEqual(descriptor.activations)
      expect(primitive.defaultActivation, descriptor.id).toBe('load')
      expect(primitive.perfClass, descriptor.id).toBe(descriptor.perfClass)
      expect(primitive.reducedMotion, descriptor.id).toBe(descriptor.reducedMotion)
      expect(Object.keys(primitive.parameters), descriptor.id).toEqual(Object.keys(descriptor.parameters))
    }
  })

  it('namespaces the timing properties per primitive and keeps the rest as declared', () => {
    expect(properties('text-path')).toEqual({
      curve: '', from: '--kui-text-path-from', to: '--kui-text-path-to',
      duration: '--kui-text-path-duration', delay: '--kui-text-path-delay', ease: '--kui-text-path-ease',
      loop: '--kui-text-path-loop', distance: '--kui-distance',
    })
    expect(properties('path-morph')).toEqual({
      from: '--kui-path-from', to: '--kui-path-to', loop: '--kui-path-loop', colors: '--kui-path-colors', label: '',
      duration: '--kui-path-morph-duration', delay: '--kui-path-morph-delay', ease: '--kui-path-morph-ease',
    })
    expect(properties('icon-toggle')).toEqual({
      parts: '--kui-icon-parts', toggle: '',
      duration: '--kui-icon-toggle-duration', delay: '--kui-icon-toggle-delay', ease: '--kui-icon-toggle-ease',
    })
  })

  it('declares the channels each primitive writes', () => {
    expect(registry.getPrimitive('text-path')!.channels).toEqual(['attr:startOffset'])
    expect(registry.getPrimitive('path-morph')!.channels).toEqual(['path', 'attr:tabindex', 'attr:role', 'attr:aria-label'])
    expect(registry.getPrimitive('icon-toggle')!.channels).toEqual(['translate', 'rotate', 'scale', 'opacity', 'clip', 'subtree'])
  })

  it('describes exactly these preset names and registers them as described', () => {
    const descriptors = [...TEXT_PATH_PRESET_DESCRIPTORS, ...PATH_MORPH_PRESET_DESCRIPTORS]
    expect(descriptors.map((preset) => preset.name)).toEqual(['text-path', 'icon-morph', 'blob-morph'])
    for (const descriptor of descriptors) {
      expect(registry.resolve(descriptor.name)!.preset, descriptor.name).toEqual(presetFromDescriptor(descriptor))
    }
  })

  it('keeps each preset row in its key order', () => {
    const row = (name: string) => registry.resolve(name)!.preset
    expect(Object.keys(row('blob-morph'))).toEqual(['name', 'primitive', 'params'])
    expect(row('blob-morph')).toEqual({ name: 'blob-morph', primitive: 'path-morph', params: { duration: '800ms' } })
    expect(Object.keys(row('hamburger-to-x'))).toEqual(['name', 'phase', 'primitive', 'requiresOwnSubtree'])
    expect(Object.keys(row('play-to-pause'))).toEqual(['name', 'phase', 'primitive', 'requiresOwnSubtree'])
    expect(Object.keys(row('plus-to-minus'))).toEqual(['name', 'primitive', 'transitions', 'requiresOwnSubtree'])
    expect(row('plus-to-minus')).toEqual({
      name: 'plus-to-minus', primitive: 'icon-toggle', transitions: [{ property: 'rotate' }], requiresOwnSubtree: true,
    })
  })
})
