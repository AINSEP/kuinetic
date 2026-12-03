// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { Registry } from '../src/core/registry.js'
import { registerLayout } from '../src/effects/layout/index.js'
import {
  FLIP_INDICATOR_DESCRIPTOR,
  indicatorOrigin,
  indicatorPlacement,
  INDICATOR_PARAMETERS,
} from '../src/shared/layout/indicator.js'
import {
  AUTO_HEIGHT_CLOSED_SCHEMA,
  AUTO_HEIGHT_DESCRIPTOR,
  AUTO_HEIGHT_PARAMETERS,
  autoHeightVariantPlan,
  departurePin,
  departureSize,
  interruptedBox,
  sizeAxisFor,
  sizeEndpoints,
  sizeFill,
  sizeKeyframes,
} from '../src/shared/layout/size.js'

const box = { x: 10, y: 20, width: 100, height: 40 }
const cssProperties = (id: string) =>
  Object.fromEntries(
    Object.entries(registerLayout(new Registry()).getPrimitive(id)!.parameters).map(([name, spec]) => [
      name,
      spec.cssProperty,
    ]),
  )

describe('size endpoints', () => {
  it('picks the axis and keeps the measured endpoints', () => {
    expect([sizeAxisFor(true), sizeAxisFor(false)]).toEqual(['width', 'height'])
    expect(sizeEndpoints(0, 120)).toEqual({ from: 0, to: 120 })
    expect(sizeEndpoints(120, 0)).toEqual({ from: 120, to: 0 })
    expect(sizeEndpoints(0, 0)).toEqual({ from: 0, to: 0 })
    expect(sizeEndpoints(64.5, 240.25)).toEqual({ from: 64.5, to: 240.25 })
  })
})

describe('auto-height tween', () => {
  it('builds pixel keyframes on the chosen axis', () => {
    expect(sizeKeyframes('height', { from: 0, to: 120 })).toEqual([{ height: '0px' }, { height: '120px' }])
    expect(sizeKeyframes('width', { from: 240.25, to: 0 })).toEqual([{ width: '240.25px' }, { width: '0px' }])
  })

  it('only fills backwards when there is a delay to fill', () => {
    expect(sizeFill(0)).toBe('none')
    expect(sizeFill(150)).toBe('backwards')
    expect(sizeFill(-1)).toBe('none')
  })

  it('claims width and white-space only for the width form', () => {
    expect(autoHeightVariantPlan('width')).toEqual({ channels: ['width', 'white-space'], closed: true })
    expect(autoHeightVariantPlan('height')).toEqual({ channels: ['height'], closed: false })
    expect(autoHeightVariantPlan(undefined)).toEqual({ channels: ['height'], closed: false })
  })
})

describe('departure geometry', () => {
  it('pins against the host origin, border and scroll', () => {
    const host = { clientLeft: 1, clientTop: 2, scrollLeft: 30, scrollTop: 50 }
    expect(departurePin(box, { left: 4, top: 6 }, host)).toEqual({ left: '35px', top: '62px' })
    const flat = { clientLeft: 0, clientTop: 0, scrollLeft: 0, scrollTop: 0 }
    expect(departurePin(box, { left: 40, top: 60 }, flat)).toEqual({ left: '-30px', top: '-40px' })
  })

  it('freezes the pre-exit size', () => {
    expect(departureSize(box)).toEqual({ width: '100px', height: '40px' })
    expect(departureSize({ x: 0, y: 0, width: 0, height: 12.5 })).toEqual({ width: '0px', height: '12.5px' })
  })

  it('adds a running FLIP translate and treats missing parts as zero', () => {
    expect(interruptedBox(box, '12px 8px')).toEqual({ x: 22, y: 28, width: 100, height: 40 })
    expect(interruptedBox(box, 'none')).toEqual(box)
    expect(interruptedBox(box, '')).toEqual(box)
    expect(interruptedBox(box, '-5.5px')).toEqual({ x: 4.5, y: 20, width: 100, height: 40 })
    expect(interruptedBox(box, '0px 0px')).toEqual(box)
  })
})

describe('indicator position and size', () => {
  it('measures the untransformed slot, with or without an offset parent', () => {
    expect(indicatorOrigin({ left: 100, clientLeft: 2 }, 16, 999, 5)).toBe(118)
    expect(indicatorOrigin(null, 16, 300, 40)).toBe(260)
    expect(indicatorOrigin(null, 0, 300, 0)).toBe(300)
  })

  it('places the bar over each target, left of and right of its slot', () => {
    expect(indicatorPlacement({ left: 250, width: 80.5 }, 116)).toEqual({
      shift: 134,
      width: '80.5px',
      translate: '134px 0',
    })
    expect(indicatorPlacement({ left: 50, width: 60 }, 116)).toEqual({
      shift: -66,
      width: '60px',
      translate: '-66px 0',
    })
    expect(indicatorPlacement({ left: 116, width: 0 }, 116)).toEqual({ shift: 0, width: '0px', translate: '0px 0' })
  })
})

describe('descriptors and registry parity', () => {
  it('describes auto-height', () => {
    expect(AUTO_HEIGHT_DESCRIPTOR.id).toBe('auto-height')
    expect(AUTO_HEIGHT_DESCRIPTOR.channels).toEqual(['overflow'])
    expect(Object.keys(AUTO_HEIGHT_DESCRIPTOR.parameters)).toEqual(['duration', 'delay', 'ease', 'attribute', 'axis'])
    expect(AUTO_HEIGHT_DESCRIPTOR.timelines).toEqual(['time'])
    expect(AUTO_HEIGHT_DESCRIPTOR.activations).toEqual(['load', 'manual', 'click'])
    expect(AUTO_HEIGHT_DESCRIPTOR.perfClass).toBe('layout')
    expect(AUTO_HEIGHT_DESCRIPTOR.reducedMotion).toBe('disable')
    expect(AUTO_HEIGHT_PARAMETERS.axis.keywords).toEqual(['height', 'width'])
    expect(AUTO_HEIGHT_CLOSED_SCHEMA['closed[width]'].cssProperty).toBe('--kui-auto-height-closed')
  })

  it('describes flip-indicator', () => {
    expect(FLIP_INDICATOR_DESCRIPTOR.id).toBe('flip-indicator')
    expect(FLIP_INDICATOR_DESCRIPTOR.channels).toEqual(['translate', 'width'])
    expect(Object.keys(FLIP_INDICATOR_DESCRIPTOR.parameters)).toEqual([
      'duration',
      'delay',
      'ease',
      'follow',
      'attribute',
    ])
    expect(FLIP_INDICATOR_DESCRIPTOR.timelines).toEqual(['time'])
    expect(FLIP_INDICATOR_DESCRIPTOR.activations).toEqual(['load', 'manual', 'click'])
    expect(FLIP_INDICATOR_DESCRIPTOR.perfClass).toBe('layout')
    expect(FLIP_INDICATOR_DESCRIPTOR.reducedMotion).toBe('disable')
    expect(INDICATOR_PARAMETERS.attribute.default).toBe('aria-selected')
  })

  it('registers namespaced timing properties and the descriptor facts', () => {
    expect(cssProperties('auto-height')).toEqual({
      duration: '--kui-auto-height-duration',
      delay: '--kui-auto-height-delay',
      ease: '--kui-auto-height-ease',
      attribute: '--kui-attribute',
      axis: '--kui-size-axis',
    })
    expect(cssProperties('flip-indicator')).toEqual({
      duration: '--kui-flip-indicator-duration',
      delay: '--kui-flip-indicator-delay',
      ease: '--kui-flip-indicator-ease',
      follow: '--kui-follow',
      attribute: '--kui-attribute',
    })
    const registry = registerLayout(new Registry())
    const indicator = registry.getPrimitive('flip-indicator')!
    expect(indicator.channels).toEqual(['translate', 'width'])
    expect(indicator.supportedTimelines).toEqual(['time'])
    expect(indicator.defaultActivation).toBe('load')
    expect(indicator.renderer).toBe('javascript')
    expect(registry.getPrimitive('auto-height')!.channels).toEqual(['overflow'])
  })

  it('routes the auto-height variant through the shared plan', () => {
    const variantFor = registerLayout(new Registry()).getPrimitive('auto-height')!.variantFor!
    expect(variantFor({ params: { axis: 'width', x: '1' } } as never, () => {})).toEqual({
      channels: ['width', 'white-space'],
      params: { axis: 'width', x: '1', 'closed[width]': 'auto' },
      schema: AUTO_HEIGHT_CLOSED_SCHEMA,
    })
    expect(variantFor({ params: {} } as never, () => {})).toEqual({ channels: ['height'] })
  })
})
