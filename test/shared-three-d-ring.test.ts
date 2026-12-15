import { describe, expect, it } from 'vitest'
import * as webIndex from '../src/effects/carousel/index.js'
import * as webDeck from '../src/effects/carousel/deck.js'
import {
  coverflowFace,
  depthPose,
  faceAt,
  IDENTITY_MATRIX,
  isTurned,
  linearOf,
  multiply3,
  normaliseDegrees,
  offsetWrapped,
  orbitPose,
  orbitRadius,
  orbitWantedRadius,
  RING_OWN_PARAMETERS,
  RING_PRESET_DESCRIPTORS,
  ringAngle,
  ringFace,
  ringFacesCamera,
  ringPole,
  ringRadius,
  ringSpacing,
  ringTilt,
  ringTravelSign,
  ringWantedRadius,
  sphereFacesCamera,
  travelSign,
} from '../src/shared/geometry/three-d/ring.js'
import { evaluate, ruleDeclarations } from './support/css-formula.js'
import { catalogRegistry } from './support/registry.js'

const registry = catalogRegistry()
const FLIPPED = [-1, 0, 0, 0, 1, 0, 0, 0, -1]
const QUARTER = [0, 0, 1, 0, 1, 0, -1, 0, 0]

describe('faceAt', () => {
  it('splits front from back at a quarter turn, edge-on counting as back', () => {
    expect([0, 89.99, 89.9, 90, 100, 180, 350, 360, 450].map(faceAt)).toEqual([
      'front', 'front', 'front', 'back', 'back', 'back', 'front', 'front', 'back',
    ])
  })

  it('reads negative angles symmetrically and wraps past a full turn', () => {
    expect([-10, -90, -180, -270, -450].map(faceAt)).toEqual(['front', 'back', 'back', 'back', 'back'])
    expect([0, 180, -180, 190, 270, -270, 540].map(normaliseDegrees)).toEqual([0, 180, 180, -170, -90, 90, 180])
  })

  it('places a slot by its place, the spread and the count', () => {
    expect([['depth', 1, 360, 4], ['depth', 1, 360, 6], ['depth', -1, 360, 4], ['depth', 2.5, 120, 3], ['screen', 2, 360, 4]].map(
      ([plane, place, arc, count]) => ringFace(plane as string, place as number, arc as number, count as number),
    )).toEqual(['back', 'front', 'back', 'back', 'front'])
    expect([0, 1.49, 1.5, -1.5, -1.49, 2].map(coverflowFace)).toEqual(['front', 'front', 'back', 'back', 'front', 'back'])
  })

  it('keeps the web exports the same functions', () => {
    expect(webIndex.faceAt).toBe(faceAt)
    expect(webIndex.normaliseDegrees).toBe(normaliseDegrees)
    expect(webDeck.travelSign).toBe(travelSign)
    expect(webDeck.offsetWrapped).toBe(offsetWrapped)
  })
})

describe('deck travel', () => {
  it('follows the next card, then the previous one, then defaults to the right', () => {
    expect([travelSign(500, 600, 400), travelSign(500, 400, 600), travelSign(500, 500, null), travelSign(500, 500, 100)]).toEqual([1, -1, 1, 1])
    expect([travelSign(500, null, 600), travelSign(500, null, 400), travelSign(500, null, 500), travelSign(0, null, null)]).toEqual([-1, 1, 1, 1])
  })

  it('calls an offset wrapped only past half the deck', () => {
    expect([[0, 1, 6], [2, -3, 6], [0, 3, 6], [0, 4, 6], [-2, 2, 5], [2, -2, 4], [0, 0, 0], [1, 0, 1]].map(
      ([previous, next, count]) => offsetWrapped(previous!, next!, count!),
    )).toEqual([false, true, false, true, true, true, false, true])
  })
})

describe('ring numbers', () => {
  it('spaces places by the arc over the count, never dividing by less than one', () => {
    expect([[360, 6], [360, 0], [120, 3], [360, 1]].map(([arc, count]) => ringSpacing(arc!, count!))).toEqual([60, 360, 40, 360])
    expect([[0, 0, 60], [1, 0.4, 60], [-2, -0.25, 60], [2, 0, 0]].map(([o, d, s]) => ringAngle(o!, d!, s!))).toEqual([0, 36, -105, 0])
  })

  it('negates and clamps the camera tilt to eighty degrees', () => {
    expect([0, 12, -18, 80, 100, -100, 30].map(ringTilt)).toEqual([-0, -12, 18, -80, -80, 80, -30])
  })

  it('derives the touching radius, clamping the half angle', () => {
    expect([[260, 24, 60], [260, 24, 180], [260, 24, 360], [260, 24, 0.5], [100, 20, 0.1], [260, 24, 120], [260, 24, 40]].map(
      ([w, gap, spacing]) => ringWantedRadius(w!, gap!, spacing!),
    )).toEqual([245.9512146747806, 81.98373822492688, 81.98373822492688, 16271.588318361964, 6875.319007758577, 81.98373822492688, 390.14179356255636])
    expect([ringRadius(500), ringRadius(500, 300), ringRadius(200, 300)]).toEqual([500, 300, 200])
  })

  it('derives the flat ring radius by the chord rule and clamps it into its square', () => {
    expect([[260, 24, 360, 6], [260, 24, 360, 1], [260, 24, 360, 2], [260, 24, 360, 0], [260, 24, 120, 3], [260, 24, 360, 100000]].map(
      ([w, gap, arc, count]) => orbitWantedRadius(w!, gap!, arc!, count!),
    )).toEqual([284.00000000000006, 142, 142, 142, 415.1802248231584, 16272.207914178505])
    expect([orbitRadius(400, 260, 1000), orbitRadius(400, 260, 600), orbitRadius(400, 260, 100)]).toEqual([370, 170, 0])
  })

  it('composes the depth and flat transforms in their stylesheet order', () => {
    expect(depthPose(12, 60, 400, { inside: false, camera: false })).toEqual({ rotateX: -12, rotateY: 60, translateZ: 400, billboard: null })
    expect(depthPose(-18, -30, 400, { inside: true, camera: true })).toEqual({
      rotateX: 18, rotateY: -30, translateZ: -400, billboard: { rotateY: 30, rotateX: -18 },
    })
    expect(depthPose(100, 0, 0, { inside: false, camera: true })).toEqual({ rotateX: -80, rotateY: 0, translateZ: 0, billboard: { rotateY: -0, rotateX: 80 } })
    expect(depthPose(0, 0, 0, { inside: true, camera: false })).toEqual({ rotateX: -0, rotateY: 0, translateZ: -0, billboard: null })
    expect(['radial', 'inward', 'camera'].map(facing => orbitPose(60, 300, facing))).toEqual([
      { rotate: 60, translateY: -300, rotateAfter: 0 },
      { rotate: 60, translateY: -300, rotateAfter: 180 },
      { rotate: 60, translateY: -300, rotateAfter: -60 },
    ])
    expect(orbitPose(0, 0, 'camera')).toEqual({ rotate: 0, translateY: -0, rotateAfter: -0 })
  })
})

describe('ring view matrices', () => {
  it('reads the linear part of a resolved transform, anything else being the identity', () => {
    expect(linearOf('none')).toEqual([1, 0, 0, 0, 1, 0, 0, 0, 1])
    expect(linearOf('')).toEqual([1, 0, 0, 0, 1, 0, 0, 0, 1])
    expect(linearOf('matrix(1, 2, 3, 4, 5, 6)')).toEqual([1, 3, 0, 2, 4, 0, 0, 0, 1])
    expect(linearOf('matrix3d(1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16)')).toEqual([1, 5, 9, 2, 6, 10, 3, 7, 11])
  })

  it('multiplies row-major and treats the identity as neutral', () => {
    expect(multiply3([1, 2, 3, 4, 5, 6, 7, 8, 9], [9, 8, 7, 6, 5, 4, 3, 2, 1])).toEqual([30, 24, 18, 84, 69, 54, 138, 114, 90])
    expect(multiply3(IDENTITY_MATRIX, [1, 2, 3, 4, 5, 6, 7, 8, 9])).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9])
  })

  it('calls an ancestor chain turned only past rounding noise', () => {
    expect([IDENTITY_MATRIX, [1, 0, 0, 0, 1, 0, 0, 0, 1.0000000000001], [1, 0, 0, 0, 1, 0, 0, 0, 1.001], QUARTER].map(isTurned)).toEqual([false, false, true, true])
  })

  it('tests which way a slot faces through the ancestors', () => {
    expect([
      ringFacesCamera(IDENTITY_MATRIX, 0, 0), ringFacesCamera(IDENTITY_MATRIX, 0, Math.PI), ringFacesCamera(IDENTITY_MATRIX, 0, Math.PI / 2),
      ringFacesCamera(FLIPPED, 0, 0), ringFacesCamera(FLIPPED, 0, Math.PI), ringFacesCamera(QUARTER, 0, Math.PI / 2),
      ringFacesCamera(QUARTER, 0, 0), ringFacesCamera(IDENTITY_MATRIX, 0.5, 2.5), ringFacesCamera(IDENTITY_MATRIX, 0.5, 0.3),
    ]).toEqual([true, false, false, false, true, false, false, false, true])
    expect([
      sphereFacesCamera(IDENTITY_MATRIX, [0, 0, 1]), sphereFacesCamera(IDENTITY_MATRIX, [0, 0, -1]), sphereFacesCamera(IDENTITY_MATRIX, [1, 0, 0]),
      sphereFacesCamera(QUARTER, [1, 0, 0]), sphereFacesCamera(QUARTER, [-1, 0, 0]), sphereFacesCamera([1, 0, 0, 0, 1, 0, 0, 1, 0], [0, 1, 0]),
    ]).toEqual([true, false, false, false, true, true])
  })

  it('finds the pole and the travel sign, undefined when the pole points at the viewer', () => {
    expect([ringPole(IDENTITY_MATRIX, 0), ringPole(QUARTER, 0), ringPole(FLIPPED, 0), ringPole(IDENTITY_MATRIX, 0.3), ringPole([1, 0, 0, 0, 1, 0, 0, 1, 0], 0.3), ringPole(QUARTER, 0.3)])
      .toEqual([1, 1, 1, 0.955336489125606, -0.29552020666133955, 0.955336489125606])
    expect(ringPole([0, 0, 0, 0, 0, 0, 0, 0, 0], 0)).toBeUndefined()
    expect([ringTravelSign(1, 360, false, 1), ringTravelSign(1, 360, true, 1), ringTravelSign(-1, 360, false, 1), ringTravelSign(1, 360, false, -1),
      ringTravelSign(1, -360, false, 1), ringTravelSign(1, 360, false, 0), ringTravelSign(-1, 360, true, -1)]).toEqual([1, -1, -1, -1, -1, 1, -1])
  })
})

describe('ring poses against carousel.css', () => {
  const file = 'src/css/carousel.css'
  const host = ruleDeclarations(file, "[data-kui-fx~='carousel-orbit'] {")
  const slot = ruleDeclarations(file, "[data-kui-fx~='carousel-orbit'] [data-kui-step-offset] {")
  const inside = ruleDeclarations(file, "[data-kui-fx~='carousel-3d-inside'] [data-kui-step-offset] {")
  const plane = ruleDeclarations(file, "[data-kui-ring-plane='screen'] {")
  const flat = ruleDeclarations(file, "[data-kui-ring-plane='screen'] [data-kui-step-offset] {")
  const inward = ruleDeclarations(file, "[data-kui-ring-plane='screen'][data-kui-ring-facing='inward'] [data-kui-step-offset] {")
  const camera = ruleDeclarations(file, "[data-kui-ring-plane='screen'][data-kui-ring-facing='camera'] [data-kui-step-offset] {")
  const scenes = [
    { offset: 0, drift: 0, count: 6, arc: 360, tilt: 12, width: 260, gap: 24, fit: undefined },
    { offset: 1, drift: 0.4, count: 6, arc: 360, tilt: 30, width: 200, gap: 10, fit: 150 },
    { offset: -2, drift: -0.25, count: 5, arc: 120, tilt: -18, width: 260, gap: 24, fit: 1000 },
    { offset: 3, drift: 0.1, count: 1, arc: 360, tilt: 100, width: 300, gap: 0, fit: undefined },
    { offset: 1, drift: 0, count: 0, arc: 360, tilt: -100, width: 260, gap: 24, fit: 90 },
  ]

  it.each(scenes)('matches the depth ring formulas for %j', ({ offset, drift, count, arc, tilt, width, gap, fit }) => {
    const vars: Record<string, string> = {
      ...host, ...slot, '--kui-offset': `${offset}`, '--kui-step-position': `${drift}`, '--kui-step': '0', '--kui-item-count': `${count}`,
      '--kui-arc': `${arc}deg`, '--kui-tilt': `${tilt}deg`, '--kui-item-width': `${width}px`, '--kui-gap': `${gap}px`,
      ...(fit === undefined ? {} : { '--kui-ring-fit': `${fit}px` }),
    }
    // The host's `initial` is the guaranteed-invalid value: with no fit the `var()` falls back.
    if (fit === undefined) delete vars['--kui-ring-fit']
    const spacing = ringSpacing(arc, count)
    const angle = ringAngle(offset, drift, spacing)
    const wanted = ringWantedRadius(width, gap, spacing)
    expect(evaluate(slot['--kui-ring-spacing']!, vars)).toBeCloseTo(spacing, 9)
    expect(evaluate(slot['--kui-ring-angle']!, { ...vars, '--kui-ring-drift': host['--kui-ring-drift']!, '--kui-ring-spacing': `${spacing}` })).toBeCloseTo(angle, 9)
    expect(evaluate(host['--kui-ring-tilt']!, vars)).toBeCloseTo(ringTilt(tilt), 9)
    expect(evaluate(slot['--kui-ring-wanted']!, { ...vars, '--kui-ring-spacing': `${spacing}` })).toBeCloseTo(wanted, 6)
    expect(evaluate(slot['--kui-ring-radius']!, { ...vars, '--kui-ring-wanted': `${wanted}` })).toBeCloseTo(ringRadius(wanted, fit), 6)
  })

  it('writes the depth transform in the order depthPose lists, outward and inside', () => {
    const pose = depthPose(12, 60, 400, { inside: false, camera: true })
    expect(Object.keys(pose).slice(0, 3)).toEqual(['rotateX', 'rotateY', 'translateZ'])
    expect(slot.transform).toBe('rotateX(var(--kui-ring-tilt)) rotateY(var(--kui-ring-angle)) translateZ(var(--kui-ring-radius)) var(--kui-ring-billboard,)')
    expect(inside.transform).toBe('rotateX(var(--kui-ring-tilt)) rotateY(var(--kui-ring-angle)) translateZ(calc(-1 * var(--kui-ring-radius))) var(--kui-ring-billboard,)')
    expect(evaluate('calc(-1 * var(--r))', { '--r': '400' })).toBe(depthPose(12, 60, 400, { inside: true, camera: false }).translateZ)
  })

  it('counter-rotates the billboard by the negated angle and tilt', () => {
    const sheet = ruleDeclarations(file, "[data-kui-ring-facing='camera']:not([data-kui-ring-plane='screen']) img[data-kui-step-offset] {")
    expect(sheet['--kui-ring-billboard']).toBe('rotateY(calc(-1 * var(--kui-ring-angle))) rotateX(calc(-1 * var(--kui-ring-tilt)))')
    expect(depthPose(12, 60, 400, { inside: false, camera: true }).billboard).toEqual({ rotateY: -60, rotateX: 12 })
  })

  it.each([
    { count: 6, arc: 360, width: 260, gap: 24, extent: 260, cq: 1000, radius: undefined },
    { count: 1, arc: 360, width: 260, gap: 24, extent: 300, cq: 500, radius: undefined },
    { count: 3, arc: 120, width: 200, gap: 12, extent: 200, cq: 400, radius: 300 },
    { count: 8, arc: 360, width: 100, gap: 0, extent: 100, cq: 100, radius: 80 },
  ])('matches the flat ring formulas for %j', ({ count, arc, width, gap, extent, cq, radius }) => {
    const vars: Record<string, string> = {
      ...plane, ...flat, '--kui-item-count': `${count}`, '--kui-arc': `${arc}deg`, '--kui-item-width': `${width}px`, '--kui-gap': `${gap}px`,
      '--kui-item-height': `${extent}px`, ...(radius === undefined ? {} : { '--kui-radius': `${radius}px` }),
    }
    const wanted = radius ?? orbitWantedRadius(width, gap, arc, count)
    expect(evaluate(plane['--kui-orbit-radius']!, vars)).toBeCloseTo(wanted, 6)
    expect(evaluate(plane['--kui-orbit-extent']!, vars)).toBe(Math.max(width, extent))
    const used = evaluate(flat['--kui-ring-radius']!, { ...vars, '--kui-orbit-radius': `${wanted}`, '--kui-orbit-extent': `${Math.max(width, extent)}` }, cq)
    expect(used).toBeCloseTo(orbitRadius(wanted, Math.max(width, extent), cq), 6)
  })

  it('writes the flat transform as rotate, push and the facing turn', () => {
    expect(flat.transform).toBe('rotate(var(--kui-ring-angle)) translateY(calc(-1 * var(--kui-ring-radius)))')
    expect(inward.transform).toBe('rotate(var(--kui-ring-angle)) translateY(calc(-1 * var(--kui-ring-radius))) rotate(180deg)')
    expect(camera.transform).toBe('rotate(var(--kui-ring-angle)) translateY(calc(-1 * var(--kui-ring-radius))) rotate(calc(-1 * var(--kui-ring-angle)))')
    expect(orbitPose(60, 300, 'radial').rotateAfter).toBe(0)
    expect(orbitPose(60, 300, 'inward').rotateAfter).toBe(180)
    expect(orbitPose(60, 300, 'camera').rotateAfter).toBe(-60)
  })
})

describe('ring registry parity', () => {
  it('lists the ring names in descriptor order and registers each as authored', () => {
    expect(webIndex.CAROUSEL_PRESETS.map(preset => preset.name)).toEqual(RING_PRESET_DESCRIPTORS.map(preset => preset.name))
    expect(webIndex.CAROUSEL_PRESETS.map(preset => preset.name)).toEqual(['carousel-3d', 'carousel-3d-high', 'carousel-3d-low', 'carousel-3d-inside', 'carousel-orbit'])
    for (const preset of webIndex.CAROUSEL_PRESETS) {
      expect(Object.keys(preset)).toEqual(['name', 'primitive', 'params', 'requiresOwnSubtree', 'phase', 'cloak'])
      expect(registry.resolve(preset.name)!.preset, preset.name).toEqual(preset)
    }
    expect(registry.resolve('carousel-orbit')!.preset).toEqual({
      name: 'carousel-orbit', primitive: 'spatial-ring', params: { plane: 'screen', facing: 'camera' }, requiresOwnSubtree: true, phase: 'idle', cloak: true,
    })
  })

  it('layers the ring parameters over the deck ones without namespacing them', () => {
    const parameters = registry.getPrimitive('spatial-ring')!.parameters
    const own = Object.keys(RING_OWN_PARAMETERS)
    const ringKeys = [...own, 'depth-blur']
    expect(Object.keys(parameters).slice(-ringKeys.length)).toEqual(ringKeys)
    expect(Object.fromEntries(ringKeys.map(name => [name, parameters[name]!.cssProperty]))).toEqual({
      copies: '--kui-copies', shape: '--kui-ring-shape', 'drag-axis': '--kui-drag-axis', axis: '--kui-ring-axis', rise: '--kui-helix-rise',
      tilt: '--kui-tilt', arc: '--kui-arc', radius: '--kui-radius', gap: '--kui-gap', perspective: '--kui-perspective',
      facing: '--kui-facing', plane: '--kui-ring-plane', 'depth-blur': '--kui-sphere-depth-blur',
    })
    for (const name of own) expect(parameters[name], name).toEqual(RING_OWN_PARAMETERS[name as keyof typeof RING_OWN_PARAMETERS])
  })
})
