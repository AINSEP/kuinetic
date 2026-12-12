import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { compile } from '../src/core/compile.js'
import { parse } from '../src/core/parse.js'
import type { EffectSpec } from '../src/core/types.js'
import { presetFromDescriptor } from '../src/effects/catalog/descriptor-bindings.js'
import { generatedKeyframeBlocks, trackKeyframesCss } from '../src/effects/catalog/track-css.js'
import type { PresetDescriptor, TrackDescriptor } from '../src/shared/motion/descriptors.js'
import {
  FLIP_DESCRIPTOR,
  FLIP_PRESETS,
  ROLL_DESCRIPTOR,
  ROTATE_DESCRIPTOR,
  ROTATE_PRESETS,
  ROTATION_TRACK_SETS,
} from '../src/shared/motion/rotation.js'
import {
  CHARACTER_PRESETS,
  SCALE_DESCRIPTOR,
  SCALE_MOVE_DESCRIPTOR,
  SCALE_TRACK_SETS,
  ZOOM_PRESETS,
} from '../src/shared/motion/scale.js'
import { catalogRegistry } from './support/registry.js'

const read = (file: string): string => readFileSync(join(process.cwd(), file), 'utf8')
const entranceCss = read('src/css/entrance.css')
const readyGatesCss = read('src/css/ready-gates.css')

type Phase = 'entrance' | 'exit'
type Params = Record<string, string>

// [name, primitive, track, phase, params] — all 22 names the commit moves.
const rows: Array<[string, string, string, Phase, Params | undefined]> = [
  ['zoom-in', 'scale', 'kui-zoom-in', 'entrance', undefined],
  ['zoom-out', 'scale', 'kui-zoom-out', 'exit', undefined],
  ['pop-in', 'scale', 'kui-zoom-in', 'entrance', { scale: '0.6', ease: 'back-out' }],
  ['pop-out', 'scale', 'kui-zoom-out', 'exit', { scale: '0.6', ease: 'back-in' }],
  ['zoom-in-up', 'scale-move', 'kui-zoom-in-up', 'entrance', undefined],
  ['zoom-in-down', 'scale-move', 'kui-zoom-in-down', 'entrance', undefined],
  ['flip-in-x', 'flip-3d', 'kui-flip-in-x', 'entrance', undefined],
  ['flip-in-y', 'flip-3d', 'kui-flip-in-y', 'entrance', undefined],
  ['flip-out-x', 'flip-3d', 'kui-flip-out-x', 'exit', undefined],
  ['flip-out-y', 'flip-3d', 'kui-flip-out-y', 'exit', undefined],
  ['rotate-in', 'rotate', 'kui-rotate-in', 'entrance', undefined],
  ['rotate-out', 'rotate', 'kui-rotate-out', 'exit', undefined],
  ['rotate-in-left', 'rotate', 'kui-rotate-in', 'entrance', { angle: '-45deg' }],
  ['rotate-in-right', 'rotate', 'kui-rotate-in', 'entrance', { angle: '45deg' }],
  ['roll-in', 'roll', 'kui-roll-in', 'entrance', undefined],
  ['roll-out', 'roll', 'kui-roll-out', 'exit', undefined],
  ['swing-in', 'rotate', 'kui-swing-in', 'entrance', { angle: '-15deg', ease: 'back-out' }],
  ['bounce-in', 'scale', 'kui-zoom-in', 'entrance', { scale: '0.3', ease: 'bounce' }],
  ['bounce-in-up', 'reveal', 'kui-in-up', 'entrance', { distance: '60px', ease: 'back-out' }],
  ['bounce-in-down', 'reveal', 'kui-in-down', 'entrance', { distance: '60px', ease: 'back-out' }],
  ['back-in-up', 'reveal', 'kui-in-up', 'entrance', { distance: '120px', ease: 'expo-out' }],
  ['back-in-down', 'reveal', 'kui-in-down', 'entrance', { distance: '120px', ease: 'expo-out' }],
]

const descriptors: readonly PresetDescriptor[] = [
  ...ZOOM_PRESETS,
  ...FLIP_PRESETS,
  ...ROTATE_PRESETS,
  ...CHARACTER_PRESETS,
]

describe('shared scale and rotation presets — the 22 names', () => {
  const registry = catalogRegistry()

  it('describes exactly the 22 names, each once, in catalog order', () => {
    expect(descriptors.map((descriptor) => descriptor.name)).toEqual(rows.map(([name]) => name))
    expect(new Set(descriptors.map((descriptor) => descriptor.name)).size).toBe(22)
  })

  it.each(rows)('%s plays %s/%s as %s and registers unchanged', (...row) => {
    const [name, primitive, track, phase, params] = row
    const descriptor = descriptors.find((candidate) => candidate.name === name)!
    expect(descriptor).toMatchObject({ primitive, track, phase })
    expect(descriptor.params).toEqual(params)
    expect(descriptor.cloak).toBe(phase === 'entrance' ? true : undefined)
    const expected = {
      name,
      primitive,
      keyframes: track,
      ...(descriptor.channels ? { channels: descriptor.channels } : {}),
      ...(params ? { params } : {}),
      ...(phase === 'entrance' ? { cloak: true } : {}),
      phase,
    }
    expect(presetFromDescriptor(descriptor)).toEqual(expected)
    expect(registry.resolve(name)!.preset).toEqual(expected)
  })

  it('keeps aliases on one track and lets only params differ', () => {
    const named = (name: string): PresetDescriptor => descriptors.find((descriptor) => descriptor.name === name)!
    for (const alias of ['pop-in', 'bounce-in']) expect(named(alias).track).toBe(named('zoom-in').track)
    expect(named('pop-out').track).toBe(named('zoom-out').track)
    expect(named('rotate-in-left').track).toBe(named('rotate-in').track)
    expect(named('rotate-in-right').track).toBe(named('rotate-in').track)
    expect(named('back-in-up').track).toBe(named('bounce-in-up').track)
    expect(named('zoom-in').params).toBeUndefined()
    expect(named('rotate-in').params).toBeUndefined()
  })

  it.each([
    ['rotate-out', 'rotate'],
    ['zoom-out', 'scale'],
    ['pop-out', 'scale'],
  ])('%s claims opacity and shortens under reduced motion', (name, motion) => {
    const plan = compile(parse(name), registry, 'time')
    expect(plan.channels).toEqual([motion, 'opacity'])
    const entrance = name.replace('-out', '-in')
    expect(compile(parse(entrance), registry, 'time').channels).toEqual([motion])
    expect(plan.reducedMotion).toBe('shorten')
    expect(compile(parse(`${name}, fade-out`), registry, 'time').warnings).toEqual([
      expect.stringContaining('opacity'),
    ])
  })

  it('never starts from a zero-area box, which would block activation', () => {
    for (const descriptor of descriptors) {
      const scale = descriptor.params?.scale
      if (scale !== undefined) expect(Number(scale), descriptor.name).toBeGreaterThan(0)
    }
    for (const { primitive } of SCALE_TRACK_SETS) {
      expect(Number(primitive.parameters.scale!.default), primitive.id).toBeGreaterThan(0)
    }
    const css = Object.values(generatedKeyframeBlocks()).join('\n')
    expect(css).not.toMatch(/scale: 0[;\s]/)
  })
})

describe('shared scale and rotation tracks — exact CSS bytes', () => {
  const DIST = 'var(--kui-gate-distance, var(--kui-distance, 24px))'
  const block = (id: string, at: 'from' | 'to', lines: string[]): string =>
    [`  @keyframes ${id} {`, `    ${at} {`, ...lines.map((line) => `      ${line};`), '    }', '  }'].join('\n')
  const SCALE = 'scale: var(--kui-from-scale, 0.92)'
  const flip = (axis: 'X' | 'Y'): string =>
    `transform: perspective(var(--kui-perspective, 1200px)) rotate${axis}(var(--kui-gate-from-angle, var(--kui-from-angle, 90deg)))`
  const angle = (fallback: string): string => `var(--kui-gate-from-angle, var(--kui-from-angle, ${fallback}))`

  const expected: Record<string, string> = {
    'kui-zoom-in': block('kui-zoom-in', 'from', [SCALE]),
    'kui-zoom-out': block('kui-zoom-out', 'to', ['opacity: 0', SCALE]),
    'kui-zoom-in-up': block('kui-zoom-in-up', 'from', [SCALE, `translate: 0 ${DIST}`]),
    'kui-zoom-in-down': block('kui-zoom-in-down', 'from', [SCALE, `translate: 0 calc(${DIST} * -1)`]),
    'kui-fade-zoom-rise': block('kui-fade-zoom-rise', 'from', [
      'opacity: var(--kui-from-opacity, 0)', `translate: 0 ${DIST}`, SCALE,
    ]),
    'kui-flip-in-x': block('kui-flip-in-x', 'from', [flip('X')]),
    'kui-flip-in-y': block('kui-flip-in-y', 'from', [flip('Y')]),
    'kui-flip-out-x': block('kui-flip-out-x', 'to', [flip('X')]),
    'kui-flip-out-y': block('kui-flip-out-y', 'to', [flip('Y')]),
    'kui-rotate-in': block('kui-rotate-in', 'from', [`rotate: ${angle('-8deg')}`]),
    'kui-rotate-out': block('kui-rotate-out', 'to', ['opacity: 0', `rotate: ${angle('-8deg')}`]),
    'kui-swing-in': block('kui-swing-in', 'from', [`rotate: ${angle('-15deg')}`]),
    'kui-roll-in': block('kui-roll-in', 'from', [`rotate: ${angle('-120deg')}`, `translate: calc(${DIST} * -1) 0`]),
    'kui-roll-out': block('kui-roll-out', 'to', [`rotate: ${angle('-120deg')}`, `translate: ${DIST} 0`]),
  }

  it.each(Object.entries(expected))('renders %s to the bytes entrance.css ships', (id, css) => {
    expect(generatedKeyframeBlocks()[id]).toBe(css)
    expect(entranceCss).toContain(`${css}\n`)
  })

  it('renders each track against its own primitive and nothing else', () => {
    const ids = [...SCALE_TRACK_SETS, ...ROTATION_TRACK_SETS].flatMap(({ tracks }) => tracks.map((track) => track.id))
    expect(ids).toEqual(Object.keys(expected))
    for (const { primitive, tracks } of [...SCALE_TRACK_SETS, ...ROTATION_TRACK_SETS]) {
      for (const track of tracks) {
        expect(trackKeyframesCss(track, primitive.parameters), track.id).toBe(expected[track.id])
      }
    }
  })

  it('writes the flip transform in perspective-then-rotation order and keeps the pivot untouched', () => {
    for (const id of ['kui-flip-in-x', 'kui-flip-in-y', 'kui-flip-out-x', 'kui-flip-out-y']) {
      const css = expected[id]!
      expect(css.indexOf('perspective(')).toBeGreaterThan(-1)
      expect(css.indexOf('perspective(')).toBeLessThan(css.indexOf('rotate'))
      expect(css).not.toContain('transform-origin')
      expect(css).not.toContain('transform-box')
    }
    const flipTrack = ROTATION_TRACK_SETS[0]!.tracks[0]!
    const values = flipTrack.stops[0]!.declarations[0]!.values
    expect(values).toEqual([
      { fn: 'perspective', arg: { param: 'perspective' } },
      { fn: 'rotateX', arg: { param: 'angle' } },
    ])
  })

  it('leaves entrances with no `to` stop and exits with no `from` stop', () => {
    for (const [name, , track, phase] of rows) {
      const css = generatedKeyframeBlocks()[track]!
      expect(css, name).not.toContain(phase === 'entrance' ? '    to {' : '    from {')
    }
  })
})

describe('shared scale and rotation tracks — ready-state behaviour', () => {
  it('reads every start angle and distance through the gate so a ready element rests at zero', () => {
    for (const { tracks } of ROTATION_TRACK_SETS) {
      for (const track of tracks) {
        const css = generatedKeyframeBlocks()[track.id]!
        expect(css, track.id).toContain('var(--kui-gate-from-angle, var(--kui-from-angle,')
      }
    }
    expect(generatedKeyframeBlocks()['kui-roll-in']).toContain('var(--kui-gate-distance, var(--kui-distance, 24px))')
  })

  it('does not gate the scale or the perspective', () => {
    for (const id of ['kui-zoom-in', 'kui-zoom-out', 'kui-zoom-in-up', 'kui-zoom-in-down']) {
      expect(generatedKeyframeBlocks()[id]).not.toContain('--kui-gate-from-scale')
    }
    expect(generatedKeyframeBlocks()['kui-flip-in-x']).not.toContain('--kui-gate-perspective')
  })

  it('has a ready-gates rule zeroing the angle for every angle-based entrance', () => {
    const angled = descriptors.filter(
      (descriptor) =>
        ['flip-3d', 'rotate', 'roll'].includes(descriptor.primitive) && descriptor.phase === 'entrance',
    )
    expect(angled.map((descriptor) => descriptor.name)).toEqual([
      'flip-in-x',
      'flip-in-y',
      'rotate-in',
      'rotate-in-left',
      'rotate-in-right',
      'roll-in',
      'swing-in',
    ])
    for (const { name } of angled) {
      expect(readyGatesCss).toContain(`[data-kui-fx~='${name}'][data-kui-state='ready']`)
    }
    expect(readyGatesCss).toContain('--kui-gate-from-angle: 0deg;')
  })
})

describe('shared scale and rotation descriptors — primitives', () => {
  const registry = catalogRegistry()

  it.each([SCALE_DESCRIPTOR, SCALE_MOVE_DESCRIPTOR, ROTATE_DESCRIPTOR, ROLL_DESCRIPTOR, FLIP_DESCRIPTOR])(
    'registers $id with the descriptor channels, timelines and parameters',
    (descriptor) => {
      const primitive = registry.getPrimitive(descriptor.id)!
      expect(primitive.channels).toEqual(descriptor.channels)
      expect(primitive.supportedTimelines).toEqual(['time', 'view', 'scroll', 'pin'])
      for (const [name, spec] of Object.entries(descriptor.parameters)) {
        expect(primitive.parameters[name], name).toMatchObject(spec)
      }
    },
  )

  it('carries the axis, perspective, pivot and angle defaults', () => {
    expect(FLIP_DESCRIPTOR.parameters.angle).toMatchObject({ default: '90deg', cssProperty: '--kui-from-angle' })
    expect(FLIP_DESCRIPTOR.parameters.perspective).toMatchObject({ default: '1200px', cssProperty: '--kui-perspective' })
    expect(FLIP_DESCRIPTOR.channels).toEqual(['skew'])
    expect(ROTATE_DESCRIPTOR.parameters.angle).toMatchObject({ default: '-8deg' })
    expect(ROTATE_DESCRIPTOR.parameters.origin).toMatchObject({ default: '', keywords: ['right-angle'] })
    expect(ROLL_DESCRIPTOR.parameters.angle).toMatchObject({ default: '-120deg' })
    expect(Object.keys(ROLL_DESCRIPTOR.parameters)).toEqual(['distance', 'angle'])
    expect(Object.keys(SCALE_MOVE_DESCRIPTOR.parameters)).toEqual(['distance', 'scale'])
  })

  it('keeps the right-angle pivot a web variant on rotate', () => {
    const variantFor = registry.getPrimitive('rotate')!.variantFor!
    const spec = { params: { origin: 'right-angle' } } as unknown as EffectSpec
    expect(variantFor(spec, () => undefined)).toMatchObject({
      channels: ['transform-box', 'transform-origin'],
      params: { origin: 'right-angle', 'transform-box': 'fill-box', 'transform-origin': '0% 0%' },
    })
    expect(variantFor({ params: {} } as unknown as EffectSpec, () => undefined)).toEqual({})
  })
})

describe('track rendering — transform functions and fallbacks', () => {
  const track: TrackDescriptor = {
    id: 'kui-probe',
    stops: [
      {
        at: 'from',
        declarations: [
          {
            property: 'transform',
            values: [
              { fn: 'perspective', arg: { literal: '500px' } },
              { fn: 'rotateY', arg: { param: 'angle', fallback: '10deg' } },
              { fn: 'rotateX', arg: { param: 'angle' } },
            ],
          },
        ],
      },
    ],
  }

  it('wraps a function argument, prefers a stated fallback and otherwise uses the declared default', () => {
    const parameters = { angle: { type: 'angle', default: '45deg', cssProperty: '--kui-from-angle' } } as const
    expect(trackKeyframesCss(track, parameters)).toBe(
      [
        '  @keyframes kui-probe {',
        '    from {',
        '      transform: perspective(500px) ' +
          'rotateY(var(--kui-gate-from-angle, var(--kui-from-angle, 10deg))) ' +
          'rotateX(var(--kui-gate-from-angle, var(--kui-from-angle, 45deg)));',
        '    }',
        '  }',
      ].join('\n'),
    )
  })

  it('refuses a function argument that reads an undeclared parameter', () => {
    expect(() => trackKeyframesCss(track, {})).toThrow('unknown parameter "angle"')
  })
})
