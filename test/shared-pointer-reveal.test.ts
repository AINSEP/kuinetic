// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { Registry } from '../src/core/registry.js'
import { registerInteraction } from '../src/effects/catalog/interaction.js'
import {
  ANCHORED_PREVIEW_DESCRIPTOR,
  HOVER_INTENT_DESCRIPTOR,
  LABEL_SWAP_DESCRIPTOR,
  REVEAL_PRESET_DESCRIPTORS,
  SEARCH_EXPAND_DESCRIPTOR,
} from '../src/shared/pointer/descriptors.js'
import {
  anchoredShift,
  chooseSide,
  HIDDEN,
  isShown,
  isSide,
  nextLabelTap,
  nextShown,
  partExtent,
  previewSide,
  shiftWithin,
  type ShiftMeasure,
  type ShownEvent,
} from '../src/shared/pointer/reveal.js'

const room = (top: number, bottom: number, left = 0, right = 0) => ({ top, bottom, left, right })

describe('chooseSide', () => {
  it('keeps the preferred side when the part fits, exactly or with room to spare', () => {
    expect(chooseSide('top', room(100, 50), 40)).toBe('top')
    expect(chooseSide('top', room(40, 50), 40)).toBe('top')
    expect(chooseSide('left', room(0, 0, 50, 10), 40)).toBe('left')
  })
  it('flips to the opposite side only when it has more room', () => {
    expect(chooseSide('top', room(30, 80), 40)).toBe('bottom')
    expect(chooseSide('bottom', room(80, 30), 40)).toBe('top')
    expect(chooseSide('left', room(0, 0, 10, 60), 40)).toBe('right')
    expect(chooseSide('right', room(0, 0, 60, 10), 40)).toBe('left')
  })
  it('flips to the roomier side even when neither fits', () => {
    expect(chooseSide('top', room(30, 35), 40)).toBe('bottom')
    expect(chooseSide('top', room(-5, -2), 10)).toBe('bottom')
  })
  it('stays put on a tie and when the opposite has less', () => {
    expect(chooseSide('top', room(30, 30), 40)).toBe('top')
    expect(chooseSide('right', room(0, 0, 10, 10), 40)).toBe('right')
    expect(chooseSide('top', room(30, 20), 40)).toBe('top')
  })
})

describe('shiftWithin', () => {
  it('does not move a span that already fits', () => {
    expect(shiftWithin(20, 100, 400)).toBe(0)
    expect(shiftWithin(8, 100, 400)).toBe(0)
    expect(shiftWithin(292, 100, 400)).toBe(0)
    expect(shiftWithin(8, 384, 400)).toBe(0)
  })
  it('pulls a span clear of the start margin', () => {
    expect(shiftWithin(2, 100, 400)).toBe(6)
    expect(shiftWithin(-30, 100, 400)).toBe(38)
  })
  it('pushes a span back from the end margin', () => {
    expect(shiftWithin(350, 100, 400)).toBe(-58)
    expect(shiftWithin(300, 100, 400)).toBe(-8)
    expect(shiftWithin(392, 8, 400)).toBe(-8)
  })
  it('aligns a span too long for the room to the start edge', () => {
    expect(shiftWithin(0, 500, 400)).toBe(8)
  })
  it('honours a custom margin', () => {
    expect(shiftWithin(10, 100, 400, 0)).toBe(0)
    expect(shiftWithin(2, 100, 400, 20)).toBe(18)
    expect(shiftWithin(50, 100, 400, 20)).toBe(0)
  })
  it('measures the end margin from the viewport length', () => {
    expect(shiftWithin(300, 100, 408)).toBe(0)
  })
})

describe('isSide and partExtent', () => {
  it('names the four sides only', () => {
    expect(['top', 'bottom', 'left', 'right', 'center', null, 'toString'].map(isSide)).toEqual([
      true, true, true, true, false, false, false,
    ])
  })
  const host = { clientWidth: 80, clientHeight: 20 }
  it('reads how far a part above and to the left of its host reaches', () => {
    const part = { offsetTop: -34, offsetLeft: -120, offsetWidth: 100, offsetHeight: 30 }
    expect(partExtent('top', part, host)).toBe(34)
    expect(partExtent('bottom', part, host)).toBe(-24)
    expect(partExtent('left', part, host)).toBe(120)
    expect(partExtent('right', part, host)).toBe(-100)
  })
  it('reads how far a part below and to the right reaches', () => {
    const part = { offsetTop: 24, offsetLeft: 90, offsetWidth: 100, offsetHeight: 30 }
    expect(partExtent('top', part, host)).toBe(-24)
    expect(partExtent('bottom', part, host)).toBe(34)
    expect(partExtent('left', part, host)).toBe(-90)
    expect(partExtent('right', part, host)).toBe(110)
  })
})

describe('anchoredShift', () => {
  const measure: ShiftMeasure = {
    hostStart: 100,
    hostSize: 80,
    hostLayoutSize: 80,
    border: 1,
    partOffset: 40,
    partRectSize: 100,
    entranceScale: 1,
    viewport: 400,
  }
  it('is zero when the centred part fits', () => {
    expect(anchoredShift(measure)).toBe(0)
  })
  it('shifts in from either viewport edge', () => {
    expect(anchoredShift({ ...measure, hostStart: -20 })).toBe(37)
    expect(anchoredShift({ ...measure, hostStart: 360 })).toBe(-59)
  })
  it('returns the shift in the host\'s local px under an ancestor scale', () => {
    expect(anchoredShift({ ...measure, hostSize: 160, hostStart: 360 })).toBe(-50)
  })
  it('removes the entrance scale from the part\'s size', () => {
    expect(anchoredShift({ ...measure, partRectSize: 85, entranceScale: 0.85, hostStart: 360 })).toBe(-59)
  })
  it('treats an unmeasured layout size as no zoom', () => {
    expect(anchoredShift({ ...measure, hostLayoutSize: 0, hostStart: 360 })).toBe(-59)
  })
  it('aligns an oversize part to the start edge', () => {
    expect(anchoredShift({ ...measure, partRectSize: 500 })).toBe(117)
  })
  it('gives up on a host that is not laid out', () => {
    expect(anchoredShift({ ...measure, hostSize: 0 })).toBeUndefined()
    expect(anchoredShift({ ...measure, hostSize: -80 })).toBeUndefined()
  })
})

describe('previewSide', () => {
  it('reads the side off the preset name', () => {
    expect(previewSide('anchored-preview')).toBe('top')
    expect(previewSide('anchored-preview-bottom')).toBe('bottom')
    expect(previewSide('anchored-preview-left')).toBe('left')
    expect(previewSide('anchored-preview-right')).toBe('right')
  })
  it('finds the token among others and defaults to top', () => {
    expect(previewSide('fade-up anchored-preview-left')).toBe('left')
    expect(previewSide('x anchored-preview-bottom  y')).toBe('bottom')
    expect(previewSide('fade-up')).toBe('top')
    expect(previewSide('anchored-preview-top')).toBe('top')
    expect(previewSide('')).toBe('top')
    expect(previewSide(null)).toBe('top')
  })
})

describe('shown state', () => {
  const run = (events: ShownEvent[]) => {
    let state = HIDDEN
    return events.map((event) => {
      state = nextShown(state, event)
      return [state, isShown(state)] as const
    })
  }
  it('starts hidden', () => {
    expect(HIDDEN).toEqual({ hovered: false, focused: false, teasing: false })
    expect(isShown(HIDDEN)).toBe(false)
  })
  it('holds the part open while any of hover, focus or a tease remains', () => {
    const steps = run([
      { type: 'enter' },
      { type: 'focusin' },
      { type: 'leave' },
      { type: 'focusout', within: true },
      { type: 'focusout', within: false },
      { type: 'tease-start' },
      { type: 'enter' },
      { type: 'tease-end' },
      { type: 'leave' },
    ])
    expect(steps).toEqual([
      [{ hovered: true, focused: false, teasing: false }, true],
      [{ hovered: true, focused: true, teasing: false }, true],
      [{ hovered: false, focused: true, teasing: false }, true],
      [{ hovered: false, focused: true, teasing: false }, true],
      [{ hovered: false, focused: false, teasing: false }, false],
      [{ hovered: false, focused: false, teasing: true }, true],
      [{ hovered: true, focused: false, teasing: true }, true],
      [{ hovered: true, focused: false, teasing: false }, true],
      [{ hovered: false, focused: false, teasing: false }, false],
    ])
  })
})

describe('nextLabelTap', () => {
  it('toggles shown and hidden, and treats anything else as not yet shown', () => {
    expect([null, 'shown', 'hidden', 'x'].map(nextLabelTap)).toEqual(['shown', 'hidden', 'shown', 'shown'])
  })
})

describe('reveal descriptors and registry parity', () => {
  const registry = registerInteraction(new Registry())
  const descriptors = [
    [LABEL_SWAP_DESCRIPTOR, ['discrete', 'label-swap'], 'compositor'],
    [HOVER_INTENT_DESCRIPTOR, ['hint', 'attr:data-kui-hint-place', 'attr:data-kui-hint-tease'], 'compositor'],
    [ANCHORED_PREVIEW_DESCRIPTOR, ['preview', 'attr:data-kui-preview-place', 'attr:data-kui-preview-tease'], 'compositor'],
    [SEARCH_EXPAND_DESCRIPTOR, ['expand', 'discrete', 'search-field'], 'layout'],
  ] as const

  it.each(descriptors)('%s registers with the descriptor\'s facts', (descriptor, channels, perfClass) => {
    const primitive = registry.getPrimitive(descriptor.id)!
    expect(primitive.channels).toEqual(channels)
    expect(descriptor.channels).toEqual(channels)
    expect(primitive.perfClass).toBe(perfClass)
    expect(descriptor.perfClass).toBe(perfClass)
    expect(primitive.reducedMotion).toBe('shorten')
    expect(descriptor.reducedMotion).toBe('shorten')
    expect(primitive.supportedTimelines).toEqual(['time'])
    expect(descriptor.timelines).toEqual(['time'])
    expect(primitive.supportedActivations).toEqual(['load'])
    expect(descriptor.activations).toEqual(['load'])
    expect(primitive.defaultActivation).toBe('load')
    expect(Object.keys(primitive.parameters)).toEqual(Object.keys(descriptor.parameters))
  })

  it('namespaces the timing slots, and only those, under the primitive id', () => {
    const css = (id: string) =>
      Object.fromEntries(Object.entries(registry.getPrimitive(id)!.parameters).map(([name, spec]) => [name, spec.cssProperty]))
    expect(css('label-swap')).toEqual({
      stagger: '--kui-label-stagger',
      duration: '--kui-label-swap-duration',
      delay: '--kui-label-swap-delay',
      ease: '--kui-label-swap-ease',
      distance: '--kui-label-swap-distance',
    })
    expect(css('hover-intent').duration).toBe('--kui-hover-intent-duration')
    expect(css('hover-intent').target).toBe('--kui-target')
    expect(css('anchored-preview').scale).toBe('--kui-anchored-preview-scale')
    expect(css('anchored-preview').delay).toBe('--kui-anchored-preview-delay')
    expect(css('search-expand')).toEqual({
      duration: '--kui-search-expand-duration',
      delay: '--kui-search-expand-delay',
      ease: '--kui-search-expand-ease',
      collapsed: '--kui-search-expand-collapsed',
      width: '--kui-search-expand-width',
    })
  })

  it('lists the nine reveal names and registers each against its primitive', () => {
    expect(REVEAL_PRESET_DESCRIPTORS.map((preset) => [preset.name, preset.primitive, preset.phase, preset.params])).toEqual([
      ['masked-label-swap', 'label-swap', 'state', undefined],
      ['masked-label-swap-x', 'label-swap', 'state', undefined],
      ['masked-label-swap-diagonal', 'label-swap', 'state', undefined],
      ['hover-intent', 'hover-intent', 'state', undefined],
      ['anchored-preview', 'anchored-preview', 'state', undefined],
      ['anchored-preview-bottom', 'anchored-preview', 'state', { place: 'bottom' }],
      ['anchored-preview-left', 'anchored-preview', 'state', { place: 'left' }],
      ['anchored-preview-right', 'anchored-preview', 'state', { place: 'right' }],
      ['search-expand', 'search-expand', undefined, undefined],
    ])
    for (const preset of REVEAL_PRESET_DESCRIPTORS) {
      expect(registry.resolve(preset.name)!.primitive.id).toBe(preset.primitive)
    }
    expect(registry.resolve('search-expand')!.preset.transitions).toEqual([{ property: 'inline-size' }])
    expect(registry.resolve('anchored-preview-left')!.preset.params).toEqual({ place: 'left' })
  })
})
