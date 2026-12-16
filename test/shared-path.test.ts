import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { createMorph, parsePath, toPathData } from '../src/core/path-morph.js'
import { presetFromDescriptor } from '../src/effects/catalog/descriptor-bindings.js'
import { ANCHORS, fitPath, parseViewBox, transformPath } from '../src/shared/path/fit.js'
import type { FitSpace } from '../src/shared/path/fit.js'
import * as morph from '../src/shared/path/morph.js'
import {
  MOTION_PATH_DESCRIPTOR,
  MOTION_PATH_PARAMS,
  MOTION_PATH_PRESETS,
  MOTION_PATH_TRACK,
} from '../src/shared/path/motion-path.js'
import { catalogRegistry } from './support/registry.js'

const squash = (value: string): string => value.replace(/\s+/g, ' ').trim()

describe('core/path-morph shim', () => {
  it('re-exports the shared implementation', () => {
    expect(createMorph).toBe(morph.createMorph)
    expect(parsePath).toBe(morph.parsePath)
    expect(toPathData).toBe(morph.toPathData)
  })

  it('resolves relative commands against the running current point', () => {
    const { segments, subpaths, reason } = parsePath('m10 10 l5 0 h5 v5 c1 1 2 2 3 3 z')
    expect(reason).toBeUndefined()
    expect(subpaths).toHaveLength(1)
    expect(subpaths[0]!.closed).toBe(true)
    expect(segments.at(-2)!.to).toEqual({ x: 23, y: 18 })
    expect(toPathData(segments)).toBe(
      'M10,10 C11.67,10 13.33,10 15,10 C16.67,10 18.33,10 20,10 C20,11.67 20,13.33 20,15 ' +
        'C21,16 22,17 23,18 C18.67,15.33 14.33,12.67 10,10',
    )
  })

  it('treats extra coordinate pairs after a relative lineto as implicit linetos', () => {
    expect(parsePath('M0 0 l1 1 2 2').segments).toHaveLength(2)
  })

  it('samples serializable morph contours with the same clamping and subpath boundaries as the web morph', () => {
    const start = 'M0 0 L10 0 L0 10 Z M20 20 L30 20'
    const end = 'M0 0 L20 0 L0 20 Z M40 40 L60 40'
    const contours = structuredClone(morph.normaliseSubpaths(parsePath(start).subpaths, parsePath(end).subpaths))
    const sampler = createMorph(start, end).morph!
    const middle = morph.sampleMorph(contours, 0.5)
    expect(middle).toBe(sampler.at(0.5))
    expect(parsePath(middle).subpaths.map(({ closed, segments }) => [closed, segments[0]!.to]))
      .toEqual([[true, { x: 15, y: 0 }], [false, { x: 45, y: 30 }]])
    expect(morph.sampleMorph(contours, -1)).toBe(morph.sampleMorph(contours, 0))
    expect(morph.sampleMorph(contours, 2)).toBe(morph.sampleMorph(contours, 1))
  })

  it('refuses arcs with a reason instead of a wrong shape', () => {
    const result = parsePath('M0 0 A10 10 0 0 1 20 0')
    expect(result.segments).toEqual([])
    expect(result.reason).toBe('arc and shorthand commands (A S Q T) are not supported')
    expect(createMorph('M0 0 A10 10 0 0 1 20 0', 'M0 0 L1 1').reason).toMatch(/^start path: /)
  })
})

describe('transformPath', () => {
  it('scales absolute, translates, and keeps relative moves relative after the first', () => {
    expect(squash(transformPath('M0 0 l1 1', 2, 5, 7))).toBe('M 5 7 l 2 2')
  })

  it('leaves arc radii scaled but rotation and flags as authored, including fused flags', () => {
    expect(squash(transformPath('M0 0 A10 20 30 1 0 10 20 a5 5 0 01 3 3', 2, 5, 7))).toBe(
      'M 5 7 A 20 40 30 1 0 25 47 a 10 10 0 0 1 6 6',
    )
  })
})

describe('parseViewBox and ANCHORS', () => {
  it('accepts four finite numbers with positive size, separated by spaces or commas', () => {
    expect(parseViewBox(' 0,0 10 20')).toEqual([0, 0, 10, 20])
    expect(parseViewBox('-5 -5 1.5 2')).toEqual([-5, -5, 1.5, 2])
  })

  it('rejects the wrong count, non-numbers, and non-positive sizes', () => {
    for (const bad of ['', '1 2 3', '1 2 3 4 5', 'a b c d', '0 0 0 1', '0 0 1 -1', '0 0 Infinity 1']) {
      expect(parseViewBox(bad), bad).toBeUndefined()
    }
  })

  it('maps every anchor keyword to fractions of the traveller box', () => {
    expect(ANCHORS['0 0']).toEqual([0, 0])
    expect(ANCHORS['top left']).toEqual([0, 0])
    expect(ANCHORS['top right']).toEqual([1, 0])
    expect(ANCHORS['bottom left']).toEqual([0, 1])
    expect(ANCHORS['bottom right']).toEqual([1, 1])
    expect(ANCHORS.top).toEqual([0.5, 0])
    expect(ANCHORS.bottom).toEqual([0.5, 1])
    expect(ANCHORS.left).toEqual([0, 0.5])
    expect(ANCHORS.right).toEqual([1, 0.5])
    expect(ANCHORS.center).toEqual([0.5, 0.5])
    expect(ANCHORS.auto).toEqual([0.5, 0.5])
    expect(Object.keys(ANCHORS)).toHaveLength(11)
  })

  it('has an anchor row for every keyword the parameter accepts', () => {
    const anchor = MOTION_PATH_PARAMS.anchor as unknown as { keywords: string[]; default: string }
    const byName = (a: string, b: string): number => a.localeCompare(b)
    expect(Object.keys(ANCHORS).sort(byName)).toEqual([...anchor.keywords].sort(byName))
    expect(ANCHORS[anchor.default]).toEqual([0, 0])
  })
})

describe('fitPath', () => {
  const space: FitSpace = {
    parentWidth: 420,
    parentHeight: 220,
    nodeWidth: 20,
    nodeHeight: 20,
    offsetX: -15,
    offsetY: -25,
    anchor: ANCHORS.center!,
  }

  it('centres the scaled drawing in the free room and subtracts the unanimated origin', () => {
    expect(squash(fitPath('M10 20 L110 20', [10, 20, 200, 100], space))).toBe('M 25 35 L 225 35')
  })

  it('shifts by the anchor fraction of the traveller size', () => {
    const corner = fitPath('M10 20 L110 20', [10, 20, 200, 100], { ...space, anchor: ANCHORS['0 0']! })
    expect(squash(corner)).toBe('M 15 25 L 215 25')
  })

  it('collapses to a point, not a negative scale, when the traveller fills its parent', () => {
    const tight: FitSpace = { ...space, parentWidth: 10, parentHeight: 10, offsetX: 0, offsetY: 0, anchor: [0, 0] }
    expect(squash(fitPath('M0 0 L10 10', [0, 0, 10, 10], tight))).toBe('M 0 0 L 0 0')
  })
})

describe('motion-path descriptors', () => {
  const css = readFileSync(join(process.cwd(), 'src/css/presets.generated.css'), 'utf8')
  const rule = (name: string): string => {
    const match = new RegExp(`\\[data-kui-fx~='${name}'\\] \\{([^}]*)\\}`).exec(css)
    return match![1]!
  }

  it('describes the primitive on the offset channel with its default path', () => {
    expect(MOTION_PATH_DESCRIPTOR).toMatchObject({ id: 'motion-path', channels: ['offset'] })
    expect(MOTION_PATH_DESCRIPTOR.timelines).toEqual(['time', 'view', 'scroll', 'pin'])
    expect(MOTION_PATH_DESCRIPTOR.parameters).toBe(MOTION_PATH_PARAMS)
    expect(MOTION_PATH_PARAMS.path).toMatchObject({ default: 'M 0 0 L 120 0', cssProperty: '--kui-motion-path' })
  })

  // [name, path, duration, ease line, cloak]
  const rows: Array<[string, string, string, string, boolean]> = [
    ['motion-path', 'M 0 0 L 120 0', '1200ms', 'ease-out', false],
    ['path-arc', 'M 0 0 C 40 -70 120 -70 160 0', '1200ms', 'ease-in-out', false],
    ['path-wave', 'M 0 0 C 45 -45 105 45 150 0', '1600ms', 'ease-in-out', false],
    ['path-loop', 'M 0 0 C 0 -70 110 -70 110 0 C 110 70 0 70 0 0', '2400ms', 'linear', false],
    ['path-swoop', 'M -120 70 C -70 70 -25 25 0 0', '900ms', 'var(--kui-ease-expo-out, ease-out)', true],
  ]

  it('lists the five names in catalog order on one shared track', () => {
    expect(MOTION_PATH_PRESETS.map((preset) => preset.name)).toEqual(rows.map(([name]) => name))
    for (const preset of MOTION_PATH_PRESETS) {
      expect(preset.primitive).toBe('motion-path')
      expect(preset.track).toBe(MOTION_PATH_TRACK)
    }
  })

  it.each(rows)('%s registers unchanged and its shipped CSS carries the same data', (...row) => {
    const [name, path, duration, ease, cloak] = row
    const descriptor = MOTION_PATH_PRESETS.find((preset) => preset.name === name)!
    expect(descriptor.params!.path).toBe(path)
    expect(descriptor.params!.duration).toBe(duration)
    expect(descriptor.cloak).toBe(cloak ? true : undefined)
    const expected = {
      name,
      primitive: 'motion-path',
      keyframes: 'kui-motion-travel',
      params: descriptor.params,
      ...(cloak ? { cloak: true } : {}),
    }
    expect(presetFromDescriptor(descriptor)).toEqual(expected)
    expect(catalogRegistry().resolve(name)!.preset).toEqual(expected)
    const block = rule(name)
    expect(block).toContain(`--kui-motion-path: "${path}";`)
    expect(block).toContain(`--kui-motion-path-duration: ${duration};`)
    expect(block).toContain(`--kui-motion-path-ease: ${ease};`)
  })
})
