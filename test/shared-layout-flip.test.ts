// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { Registry } from '../src/core/registry.js'
import { registerLayout } from '../src/effects/layout/index.js'
import { LAYOUT_PRESETS } from '../src/effects/layout/presets.js'
import {
  deltaFor,
  FLIP_CONTAINER_DESCRIPTOR,
  FLIP_PRESETS,
  flipVariantPlan,
  frameBox,
  inverseKeyframes,
  isEmptyBox,
  LAYOUT_TIMING_PARAMETERS,
  nestedFrame,
  rebaseBox,
  relativeFrame,
  sameChain,
  scrollStableBox,
  shuffledOrder,
  sumScroll,
} from '../src/shared/layout/flip.js'

const box = (x: number, y: number, width: number, height: number) => ({ x, y, width, height })
const sequence = (values: number[]) => {
  let i = 0
  return () => values[i++ % values.length]!
}

describe('deltas', () => {
  it('inverts a move, and only scales when asked', () => {
    expect(deltaFor(box(10, 20, 100, 50), box(0, 0, 50, 25), false)).toEqual({ dx: 10, dy: 20, sx: 1, sy: 1 })
    expect(deltaFor(box(10, 20, 100, 50), box(0, 0, 50, 25), true)).toEqual({ dx: 10, dy: 20, sx: 2, sy: 2 })
  })

  it('treats sub-epsilon movement and an unchanged box as still', () => {
    expect(deltaFor(box(0.2, 0.3, 100, 50), box(0, 0, 100, 50), true)).toBeNull()
    expect(deltaFor(box(0, 0, 100, 50), box(0, 0, 100, 50), true)).toBeNull()
    expect(deltaFor(box(0.5, 0, 10, 10), box(0, 0, 10, 10), false)).toEqual({ dx: 0.5, dy: 0, sx: 1, sy: 1 })
  })

  it('keeps scale 1 for a zero-size destination', () => {
    expect(deltaFor(box(0, 0, 100, 50), box(0, 0, 0, 0), true)).toBeNull()
    expect(deltaFor(box(0, 0, 100, 50), box(0, 0, 100, 0), true)).toBeNull()
    expect(deltaFor(box(0, 0, 100, 50), box(0, 0, 100.5, 50), true)).toEqual({
      dx: 0,
      dy: 0,
      sx: 0.9950248756218906,
      sy: 1,
    })
  })

  it('knows an empty box needs both sides zero', () => {
    expect([isEmptyBox(box(1, 1, 0, 0)), isEmptyBox(box(1, 1, 0, 5)), isEmptyBox(box(1, 1, 5, 0))]).toEqual([
      true,
      false,
      false,
    ])
  })

  it('writes invert and play keyframes on the individual properties', () => {
    expect(inverseKeyframes({ dx: 10, dy: -4, sx: 2, sy: 0.5 })).toEqual([
      { translate: '10px -4px', scale: '2 0.5' },
      { translate: '0px 0px', scale: '1 1' },
    ])
  })
})

describe('nested and relative frames', () => {
  it('interpolates from first to last by progress', () => {
    expect(nestedFrame(box(0, 0, 100, 100), box(50, 60, 200, 300), 0)).toEqual(box(0, 0, 100, 100))
    expect(nestedFrame(box(0, 0, 100, 100), box(50, 60, 200, 300), 0.5)).toEqual(box(25, 30, 150, 200))
    expect(nestedFrame(box(0, 0, 100, 100), box(50, 60, 200, 300), 1)).toEqual(box(50, 60, 200, 300))
  })

  it('corrects a child for its parent scale', () => {
    expect(relativeFrame(box(30, 40, 80, 60), box(50, 60, 100, 100), box(20, 10, 200, 100), box(0, 0, 100, 100))).toEqual({
      transformOrigin: '0px 0px',
      translate: '-45px -30px',
      scale: '0.4 0.6',
    })
    expect(relativeFrame(box(30, 40, 80, 60), box(50, 60, 100, 100), box(0, 0, 100, 100), box(0, 0, 100, 100))).toEqual({
      transformOrigin: '0px 0px',
      translate: '-20px -20px',
      scale: '0.8 0.6',
    })
  })
})

describe('scroll-stable coordinates', () => {
  it('measures in a frame using its origin and scroll offsets', () => {
    expect(frameBox(box(110, 220, 30, 40), box(100, 200, 500, 500), 7, 9)).toEqual(box(17, 29, 30, 40))
  })

  it('sums a chain of scrollers', () => {
    expect(sumScroll([])).toEqual({ x: 0, y: 0 })
    expect(sumScroll([{ x: 1, y: 2 }, { x: 30, y: 40 }])).toEqual({ x: 31, y: 42 })
  })

  it('adds the host scroll to children but not to the host itself', () => {
    expect(scrollStableBox(box(10, 20, 30, 40), { x: 1, y: 2 }, { x: 100, y: 200 }, false)).toEqual(box(111, 222, 30, 40))
    expect(scrollStableBox(box(10, 20, 30, 40), { x: 1, y: 2 }, { x: 100, y: 200 }, true)).toEqual(box(11, 22, 30, 40))
  })

  it('rebases a box between scroll totals', () => {
    expect(rebaseBox(box(10, 20, 30, 40), { x: 5, y: 6 }, { x: 50, y: 60 })).toEqual(box(55, 74, 30, 40))
  })

  it('compares chains by identity and order', () => {
    const a = {}
    const b = {}
    expect([sameChain([a, b], [a, b]), sameChain([a], [a, b]), sameChain([a, b], [b, a]), sameChain([], [])]).toEqual([
      true,
      false,
      false,
      true,
    ])
  })
})

describe('shuffledOrder', () => {
  it('returns the identity for fewer than two items', () => {
    expect(shuffledOrder(0, sequence([0.5]))).toEqual([])
    expect(shuffledOrder(1, sequence([0.5]))).toEqual([0])
  })

  it('rotates an unchanged order so something always moves', () => {
    expect(shuffledOrder(2, sequence([0.9]))).toEqual([1, 0])
    expect(shuffledOrder(3, sequence([0.99, 0.99]))).toEqual([1, 2, 0])
    expect(shuffledOrder(4, sequence([0, 0, 0]))).toEqual([1, 2, 3, 0])
  })

  it('swaps from the end using the injected randomness', () => {
    expect(shuffledOrder(5, sequence([0.5, 0.1, 0.9, 0.3]))).toEqual([1, 3, 4, 0, 2])
  })
})

describe('flipVariantPlan', () => {
  it('claims nothing for a plain host', () => {
    expect(flipVariantPlan(false, false)).toEqual({})
  })

  it('claims by mode and warns when nested meets leave', () => {
    expect(flipVariantPlan(true, false)).toEqual({ channels: ['transform-origin', 'subtree'] })
    expect(flipVariantPlan(false, true)).toEqual({ channels: ['position', 'subtree'] })
    expect(flipVariantPlan(true, true)).toEqual({
      channels: ['transform-origin', 'subtree'],
      warning: 'leave:fade requires direct children; remove nested:true to enable departures.',
    })
  })
})

describe('layout catalog parity', () => {
  it('lists the seven names over one primitive', () => {
    expect(FLIP_PRESETS).toEqual([
      { name: 'flip-reorder', primitive: 'flip-container' },
      { name: 'flip-filter', primitive: 'flip-container' },
      { name: 'flip-sort', primitive: 'flip-container' },
      { name: 'flip-shuffle', primitive: 'flip-container' },
      { name: 'grid-to-list', primitive: 'flip-container', params: { scale: 'true' } },
      { name: 'masonry-reflow', primitive: 'flip-container' },
      { name: 'expand-to-modal', primitive: 'flip-container', params: { scale: 'true', duration: '500ms' } },
    ])
    expect(LAYOUT_PRESETS.slice(0, 7)).toEqual(FLIP_PRESETS)
  })

  it('describes flip-container', () => {
    expect(FLIP_CONTAINER_DESCRIPTOR.channels).toEqual(['translate', 'scale'])
    expect(FLIP_CONTAINER_DESCRIPTOR.timelines).toEqual(['time'])
    expect(FLIP_CONTAINER_DESCRIPTOR.activations).toEqual(['load', 'manual', 'click'])
    expect(FLIP_CONTAINER_DESCRIPTOR.perfClass).toBe('layout')
    expect(FLIP_CONTAINER_DESCRIPTOR.reducedMotion).toBe('disable')
    expect(Object.keys(FLIP_CONTAINER_DESCRIPTOR.parameters)).toEqual([
      'duration',
      'delay',
      'ease',
      'controls',
      'by',
      'attribute',
      'leave',
      'nested',
      'scale',
    ])
    expect(LAYOUT_TIMING_PARAMETERS.delay).toEqual({ type: 'time', default: '0ms', cssProperty: '--kui-delay' })
  })

  it('registers the primitive with namespaced timing properties and the descriptor facts', () => {
    const registry = registerLayout(new Registry())
    const primitive = registry.getPrimitive('flip-container')!
    expect(
      Object.fromEntries(Object.entries(primitive.parameters).map(([name, spec]) => [name, spec.cssProperty])),
    ).toEqual({
      duration: '--kui-flip-container-duration',
      delay: '--kui-flip-container-delay',
      ease: '--kui-flip-container-ease',
      controls: '',
      by: '',
      attribute: '--kui-flip-attribute',
      leave: '--kui-flip-leave',
      nested: '--kui-flip-nested',
      scale: '--kui-flip-scale',
    })
    expect(primitive.channels).toEqual([...FLIP_CONTAINER_DESCRIPTOR.channels])
    expect(primitive.supportedTimelines).toEqual(['time'])
    expect(primitive.supportedActivations).toEqual(['load', 'manual', 'click'])
    expect(primitive.defaultActivation).toBe('load')
    expect(primitive.perfClass).toBe('layout')
    expect(primitive.reducedMotion).toBe('disable')
    expect(primitive.renderer).toBe('javascript')
  })

  it('routes the web variantFor through the shared plan', () => {
    const registry = registerLayout(new Registry())
    const variantFor = registry.getPrimitive('flip-container')!.variantFor!
    const warnings: string[] = []
    const warn = (message: string) => warnings.push(message)
    expect(variantFor({ params: { nested: 'true', leave: 'none' } } as never, warn)).toEqual({
      channels: ['transform-origin', 'subtree'],
    })
    expect(variantFor({ params: {} } as never, warn)).toEqual({})
    expect(variantFor({ params: { leave: 'fade' } } as never, warn).channels).toEqual(['position', 'subtree'])
    expect(warnings).toEqual([])
    expect(variantFor({ params: { nested: 'true', leave: 'fade' } } as never, warn)).toEqual({
      channels: ['transform-origin', 'subtree'],
    })
    expect(warnings).toEqual(['leave:fade requires direct children; remove nested:true to enable departures.'])
  })
})
