import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { presetFromDescriptor } from '../src/effects/catalog/descriptor-bindings.js'
import { generatedKeyframeTargets } from '../src/effects/catalog/track-css.js'
import {
  SVG_DRAW_PRESET_DESCRIPTORS,
  SVG_DRAW_TRACK_SETS,
  authoredPathLength,
  chartAreaPath,
  chartBars,
  chartLinePath,
  chartPoints,
  dashAt,
  parseChartValues,
  parseViewBox,
} from '../src/shared/svg/draw.js'
import { catalogRegistry } from './support/registry.js'

const svgCss = readFileSync(join(process.cwd(), 'src/css/svg.css'), 'utf8')
const registry = catalogRegistry()
const blocks = generatedKeyframeTargets().find((target) => target.file === 'src/css/svg.css')!.blocks
const sign = (value: number): number | string => (Object.is(value, -0) ? '-0' : value)

describe('dash math', () => {
  it('slides one dash as long as the shape from hidden to drawn', () => {
    expect(dashAt(100, 0)).toEqual({ dasharray: 100, dashoffset: 100 })
    expect(dashAt(100, 0.25)).toEqual({ dasharray: 100, dashoffset: 75 })
    expect(dashAt(100, 1)).toEqual({ dasharray: 100, dashoffset: 0 })
  })

  it('clamps progress outside 0..1 and reads NaN as not started', () => {
    expect(dashAt(100, 2)).toEqual({ dasharray: 100, dashoffset: 0 })
    expect(dashAt(100, -1)).toEqual({ dasharray: 100, dashoffset: 100 })
    expect(dashAt(100, NaN)).toEqual({ dasharray: 100, dashoffset: 100 })
  })

  it('reverses through negative offsets and ends on +0, never -0', () => {
    expect(dashAt(100, 0.25, true)).toEqual({ dasharray: 100, dashoffset: -75 })
    expect(dashAt(100, 0, true)).toEqual({ dasharray: 100, dashoffset: -100 })
    expect(sign(dashAt(100, 1, true).dashoffset)).toBe(0)
  })

  it('has nothing to draw for a zero, negative or non-finite length', () => {
    for (const length of [0, -5, NaN, Infinity]) {
      expect(dashAt(length, 0.5)).toEqual({ dasharray: 0, dashoffset: 0 })
    }
    expect(dashAt(0, 0.5, true)).toEqual({ dasharray: 0, dashoffset: 0 })
  })

  it('reads an authored pathLength only when it is a positive finite number', () => {
    expect(authoredPathLength(' 250 ')).toBe(250)
    expect(authoredPathLength('12.5')).toBe(12.5)
    for (const value of [null, '', '0', '-3', 'abc', 'Infinity']) {
      expect(authoredPathLength(value), String(value)).toBeUndefined()
    }
  })
})

describe('chart geometry', () => {
  const box = parseViewBox('0 0 100 50')!

  it('parses a viewBox separated by spaces, commas or both', () => {
    const expected = { left: 0, top: 0, width: 100, height: 50 }
    expect(parseViewBox('0 0 100 50')).toEqual(expected)
    expect(parseViewBox('0,0,100,50')).toEqual(expected)
    expect(parseViewBox('0, 0, 100, 50')).toEqual(expected)
    expect(parseViewBox('10 20 300 150')).toEqual({ left: 10, top: 20, width: 300, height: 150 })
    expect(parseViewBox('-5 -5 10 10')).toEqual({ left: -5, top: -5, width: 10, height: 10 })
  })

  it('rejects a viewBox that is not four finite numbers with a positive size', () => {
    for (const text of ['0 0 0 50', '0 0 100 -1', '0 0 100', '0 0 100 50 1', '', 'a b c d', '0 0 1e999 5']) {
      expect(parseViewBox(text), text).toBeUndefined()
    }
  })

  it('parses chart values and rejects any entry that is not a finite nonnegative number', () => {
    expect(parseChartValues('1,2,3')).toEqual([1, 2, 3])
    expect(parseChartValues('1, 2 ,3')).toEqual([1, 2, 3])
    expect(parseChartValues('1e2,3')).toEqual([100, 3])
    expect(parseChartValues('0,0')).toEqual([0, 0])
    expect(parseChartValues('5')).toEqual([5])
    for (const text of ['', '1,,2', '1,-2', '1,abc', '1e999']) {
      expect(parseChartValues(text), text).toBeUndefined()
    }
  })

  it('places evenly spaced points with the largest value filling 90% of the height', () => {
    expect(chartPoints(box, [10, 20, 40])).toEqual([
      { x: 16.666666666666668, y: 38.75, h: 11.25 },
      { x: 50, y: 27.5, h: 22.5 },
      { x: 83.33333333333334, y: 5, h: 45 },
    ])
    expect(chartPoints(box, [1, 2, 3])).toEqual([
      { x: 16.666666666666668, y: 35, h: 15 },
      { x: 50, y: 20, h: 30 },
      { x: 83.33333333333334, y: 5, h: 45 },
    ])
  })

  it('honours a viewBox origin that is not zero', () => {
    const offset = parseViewBox('-10 20 60 30')!
    const points = chartPoints(offset, [1, 3])
    expect(points).toEqual([{ x: 5, y: 41, h: 9 }, { x: 35, y: 23, h: 27 }])
    expect(chartBars(offset, points)).toEqual([
      { x: -5.5, y: 41, width: 21, height: 9 },
      { x: 24.5, y: 23, width: 21, height: 27 },
    ])
    expect(chartAreaPath(offset, points)).toBe('M5,41 L35,23 L35,50 L5,50 Z')
  })

  it('draws every bar 70% of a slot wide, centred on its point', () => {
    expect(chartBars(box, chartPoints(box, [10, 20, 40]))).toEqual([
      { x: 5.000000000000002, y: 38.75, width: 23.333333333333332, height: 11.25 },
      { x: 38.333333333333336, y: 27.5, width: 23.333333333333332, height: 22.5 },
      { x: 71.66666666666667, y: 5, width: 23.333333333333332, height: 45 },
    ])
  })

  it('keeps all-zero data flat on the baseline instead of dividing by zero', () => {
    const flat = chartPoints(box, [0, 0])
    expect(flat).toEqual([{ x: 25, y: 50, h: 0 }, { x: 75, y: 50, h: 0 }])
    expect(chartBars(box, flat)).toEqual([
      { x: 7.5, y: 50, width: 35, height: 0 },
      { x: 57.5, y: 50, width: 35, height: 0 },
    ])
    expect(chartLinePath(flat)).toBe('M25,50 L75,50')
    expect(chartAreaPath(box, flat)).toBe('M25,50 L75,50 L75,50 L25,50 Z')
  })

  it('handles a single datum, centred and full height', () => {
    const one = chartPoints(box, [7])
    expect(one).toEqual([{ x: 50, y: 5, h: 45 }])
    expect(chartBars(box, one)).toEqual([{ x: 15, y: 5, width: 70, height: 45 }])
    expect(chartLinePath(one)).toBe('M50,5')
    expect(chartAreaPath(box, one)).toBe('M50,5 L50,50 L50,50 Z')
  })

  it('writes the line as M then L and the area as that line closed along the baseline', () => {
    const points = chartPoints(box, [10, 20, 40])
    expect(chartLinePath(points)).toBe('M16.666666666666668,38.75 L50,27.5 L83.33333333333334,5')
    expect(chartAreaPath(box, points)).toBe(
      'M16.666666666666668,38.75 L50,27.5 L83.33333333333334,5 L83.33333333333334,50 L16.666666666666668,50 Z',
    )
  })
})

describe('svg draw names — registry parity', () => {
  const names = ['draw-stroke', 'draw-signature', 'draw-underline', 'checkmark-draw', 'cross-draw', 'chart-line-draw', 'gradient-stroke', 'heart-fill', 'bookmark-fill', 'chart-area-fill', 'chart-bar-grow', 'logo-build']

  it('describes exactly these names, in catalog order', () => {
    expect(SVG_DRAW_PRESET_DESCRIPTORS.map((preset) => preset.name)).toEqual(names)
  })

  it('registers each preset as its descriptor says, with chart mounting attached to three', () => {
    const mounted = new Map([
      ['chart-line-draw', '[data-kui-part="chart-line"]'],
      ['chart-area-fill', '[data-kui-part="chart-area"]'],
      ['chart-bar-grow', '[data-kui-part="chart-bar"]'],
    ])
    for (const descriptor of SVG_DRAW_PRESET_DESCRIPTORS) {
      const { generatedTargets, ...rest } = registry.resolve(descriptor.name)!.preset
      expect(rest, descriptor.name).toEqual(presetFromDescriptor(descriptor))
      expect(generatedTargets?.selector, descriptor.name).toBe(mounted.get(descriptor.name))
    }
  })

  it('keeps the per-name rows', () => {
    const row = (name: string) => registry.resolve(name)!.preset
    expect(row('draw-stroke')).toEqual({ name: 'draw-stroke', primitive: 'path-draw', keyframes: 'kui-draw-stroke', params: { duration: '800ms', ease: 'ease-in-out' }, cloak: true })
    expect(row('gradient-stroke')).toEqual({ name: 'gradient-stroke', primitive: 'path-draw', keyframes: 'kui-gradient-stroke', params: { duration: '2400ms', ease: 'ease-in-out' }, phase: 'idle' })
    expect(row('logo-build')).toEqual({ name: 'logo-build', primitive: 'logo-assemble', keyframes: 'kui-logo-build', params: { duration: '520ms', ease: 'back-out' }, cloak: true })
  })

  it('registers the four primitives with their channels and namespaced custom properties', () => {
    const expected: Record<string, [string[], Record<string, string>, boolean]> = {
      'path-draw': [['stroke'], { duration: '--kui-path-draw-duration', delay: '--kui-path-draw-delay', ease: '--kui-path-draw-ease', stagger: '--kui-stagger', length: '--kui-path-length' }, true],
      'shape-fill': [['clip'], { duration: '--kui-shape-fill-duration', delay: '--kui-shape-fill-delay', ease: '--kui-shape-fill-ease', stagger: '--kui-stagger', outline: '', toggle: '' }, true],
      'bar-grow': [['scale', 'transform-origin'], { duration: '--kui-bar-grow-duration', delay: '--kui-bar-grow-delay', ease: '--kui-bar-grow-ease', stagger: '--kui-stagger', from: '--kui-bar-from' }, false],
      'logo-assemble': [['opacity', 'scale', 'rotate'], { duration: '--kui-logo-assemble-duration', delay: '--kui-logo-assemble-delay', ease: '--kui-logo-assemble-ease', stagger: '--kui-stagger' }, false],
    }
    for (const [id, [channels, properties, variant]] of Object.entries(expected)) {
      const primitive = registry.getPrimitive(id)!
      expect(primitive.renderer, id).toBe('css-keyframes')
      expect(primitive.channels, id).toEqual(channels)
      expect(Object.fromEntries(Object.entries(primitive.parameters).map(([name, spec]) => [name, spec.cssProperty])), id).toEqual(properties)
      expect(Boolean(primitive.variantFor), id).toBe(variant)
    }
  })
})

describe('svg draw names — generated keyframes in svg.css', () => {
  const dash = (id: string) => `  @keyframes ${id} {\n    from { stroke-dashoffset: var(--kui-path-length, var(--kui-svg-path-length, 100)); }\n    to { stroke-dashoffset: 0; }\n  }`
  const css: Record<string, string> = {
    'kui-draw-stroke': dash('kui-draw-stroke'),
    'kui-draw-signature': dash('kui-draw-signature'),
    'kui-draw-underline': dash('kui-draw-underline'),
    'kui-checkmark-draw': dash('kui-checkmark-draw'),
    'kui-cross-draw': dash('kui-cross-draw'),
    'kui-chart-line-draw': dash('kui-chart-line-draw'),
    'kui-gradient-stroke': '  @keyframes kui-gradient-stroke {\n    from { stroke: var(--kui-stroke-from, currentColor); }\n    50% { stroke: var(--kui-stroke-via, var(--accent, #d2691e)); }\n    to { stroke: var(--kui-stroke-to, currentColor); }\n  }',
    'kui-heart-fill': '  @keyframes kui-heart-fill {\n    from { clip-path: inset(100% 0 0 0); }\n    to { clip-path: inset(0 0 0 0); }\n  }',
    'kui-bookmark-fill': '  @keyframes kui-bookmark-fill {\n    from { clip-path: inset(100% 0 0 0); }\n    to { clip-path: inset(0 0 0 0); }\n  }',
    'kui-chart-area-fill': '  @keyframes kui-chart-area-fill {\n    from { clip-path: inset(0 100% 0 0); }\n    to { clip-path: inset(0 0 0 0); }\n  }',
    'kui-chart-bar-grow': '  @keyframes kui-chart-bar-grow {\n    from { scale: 1 var(--kui-gate-bar-from, var(--kui-bar-from, 0)); }\n    to { scale: 1 1; }\n  }',
    'kui-logo-build': '  @keyframes kui-logo-build {\n    from {\n      opacity: 0;\n      scale: 0.62;\n      rotate: -8deg;\n    }\n    to {\n      opacity: 1;\n      scale: 1;\n      rotate: 0deg;\n    }\n  }',
  }

  it('generates exactly the twelve tracks, in order', () => {
    expect(Object.keys(blocks)).toEqual(Object.keys(css))
    expect(SVG_DRAW_TRACK_SETS.flatMap((set) => set.tracks.map((track) => track.id))).toEqual(Object.keys(css))
  })

  it.each(Object.entries(css))('%s is written byte for byte, once, in svg.css', (id, block) => {
    expect(blocks[id]).toBe(block)
    expect(svgCss.split(`@keyframes ${id} {`).length).toBe(2)
    expect(svgCss).toContain(block)
  })
})
