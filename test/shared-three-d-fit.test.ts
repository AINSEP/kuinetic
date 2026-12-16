import { describe, expect, it } from 'vitest'
import {
  fitProjectedBounds,
  helixCentre,
  projectDrum,
  projectHelix,
  projectSphere,
  reachableAngles,
  solveRingFit,
  sphereLatitude,
  sphereNormal,
} from '../src/shared/geometry/three-d/fit.js'
import type { HelixGeometry, ProjectedBounds, RingFitGeometry } from '../src/shared/geometry/three-d/fit.js'

const RAD = Math.PI / 180

const base: RingFitGeometry = {
  width: 100,
  height: 60,
  perspective: Infinity,
  tiltDeg: 0,
  inside: false,
  facing: 'camera',
  fromDeg: -180,
  toDeg: 180,
  originOffset: 0,
  minX: -400,
  maxX: 400,
}

const helix: HelixGeometry = {
  width: 100,
  height: 60,
  radius: 200,
  rise: 20,
  count: 5,
  arc: 360,
  tilt: 0,
  perspective: 800,
  camera: false,
}

const unbounded: ProjectedBounds = { minX: -Infinity, maxX: Infinity, minY: -Infinity, maxY: Infinity }

describe('reachableAngles', () => {
  it('is the whole circle for a full arc, either way round', () => {
    expect(reachableAngles(360, 6)).toEqual({ fromDeg: -180, toDeg: 180 })
    expect(reachableAngles(-720, 6)).toEqual({ fromDeg: -180, toDeg: 180 })
  })

  it('widens the circular offsets by half a spacing each side', () => {
    expect(reachableAngles(180, 9)).toEqual({ fromDeg: -90, toDeg: 90 })
    expect(reachableAngles(120, 8)).toEqual({ fromDeg: -52.5, toDeg: 67.5 })
    expect(reachableAngles(-90, 3)).toEqual({ fromDeg: -45, toDeg: 45 })
  })

  it('treats zero and one count as one place', () => {
    expect(reachableAngles(90, 1)).toEqual({ fromDeg: -45, toDeg: 45 })
    expect(reachableAngles(90, 0)).toEqual({ fromDeg: -45, toDeg: 45 })
  })

  it('collapses a zero arc to a point, keeping the sign of zero', () => {
    expect(reachableAngles(0, 4)).toEqual({ fromDeg: -0, toDeg: 0 })
  })
})

describe('solveRingFit', () => {
  it('finds the radius that puts a flat card edge on the bound', () => {
    expect(solveRingFit(base)).toBe(349.99)
    expect(solveRingFit({ ...base, facing: 'radial' })).toBe(396.86)
    expect(solveRingFit({ ...base, inside: true, fromDeg: -90, toDeg: 90 })).toBe(349.99)
  })

  it('shifts with the origin offset and the perspective', () => {
    expect(solveRingFit({ ...base, originOffset: 50 })).toBe(299.99)
    expect(solveRingFit({ ...base, perspective: 800 })).toBe(313.04)
    expect(solveRingFit({ ...base, perspective: 800, tiltDeg: 20, facing: 'radial' })).toBe(353.87)
  })

  it('answers 0 for a viewport the card cannot fit at any radius', () => {
    expect(solveRingFit({ ...base, minX: -40, maxX: 40 })).toBe(0)
    expect(solveRingFit({ ...base, minX: -10, maxX: 10 })).toBe(0)
  })

  it('answers Infinity for a viewport that is never reached', () => {
    expect(solveRingFit({ ...base, minX: -1e9, maxX: 1e9 })).toBe(Infinity)
  })

  it('handles degenerate counts (0 and 1) through their reachable angles', () => {
    expect(solveRingFit({ ...base, ...reachableAngles(90, 0) })).toBe(494.97)
    expect(solveRingFit({ ...base, ...reachableAngles(90, 1) })).toBe(494.97)
    expect(solveRingFit({ ...base, inside: true, ...reachableAngles(90, 1) })).toBe(494.97)
  })
})

describe('helixCentre', () => {
  it('is half a place for an even count and zero otherwise', () => {
    expect(helixCentre(4)).toBe(0.5)
    expect(helixCentre(5)).toBe(0)
    expect(helixCentre(0)).toBe(0.5)
  })
})

describe('projectHelix', () => {
  it('bounds a full helix symmetrically', () => {
    const b = projectHelix(helix)
    expect(b.minX).toBeCloseTo(-213.36119318219193, 8)
    expect(b.maxX).toBeCloseTo(213.36119318219193, 8)
    expect(b.minY).toBeCloseTo(-64, 8)
    expect(b.maxY).toBeCloseTo(64, 8)
  })

  it('fits every place on a bounded zero-arc helix, including both real ends', () => {
    const bounds = projectHelix({ ...helix, arc: 0, radius: 0, places: [-4, 4] })
    expect(bounds).toEqual({ minX: -50, maxX: 50, minY: -110, maxY: 110 })
  })

  it('lays camera-facing corners flat and follows the tilt', () => {
    const cam = projectHelix({ ...helix, camera: true, tilt: 10 })
    expect(cam.minX).toBeCloseTo(-258.77571201689364, 8)
    expect(cam.maxX).toBeCloseTo(261.22491292587137, 8)
    expect(cam.minY).toBeCloseTo(-88.65841018159163, 8)
    expect(cam.maxY).toBeCloseTo(92.25735391783945, 8)
    const tilted = projectHelix({ ...helix, tilt: 15 })
    expect(tilted.minX).toBeCloseTo(-213.81050790480685, 8)
    expect(tilted.maxX).toBeCloseTo(216.96220714810244, 8)
    expect(tilted.minY).toBeCloseTo(-114.74016121553747, 8)
    expect(tilted.maxY).toBeCloseTo(106.15163102416695, 8)
  })

  it('is unbounded once a corner reaches the camera plane', () => {
    expect(projectHelix({ ...helix, perspective: 150 })).toEqual(unbounded)
  })

  it('treats a count of 0 as one card', () => {
    const b = projectHelix({ ...helix, count: 0, arc: 0 })
    expect(b.maxX).toBeCloseTo(66.66666666666666, 8)
    expect(b.maxY).toBeCloseTo(53.33333333333333, 8)
    expect(b.minX).toBeCloseTo(-66.66666666666666, 8)
    expect(b.minY).toBeCloseTo(-53.33333333333333, 8)
  })
})

describe('projectDrum', () => {
  const drum: HelixGeometry = { ...helix, arc: 180, count: 7 }

  it('samples the front half of the drum', () => {
    const b = projectDrum(drum)
    expect(b.maxX).toBeCloseTo(50.14023314458122, 8)
    expect(b.minX).toBeCloseTo(-50.14023314458122, 8)
    expect(b.maxY).toBeCloseTo(165.20317909786783, 8)
    expect(b.minY).toBeCloseTo(-165.20317909786783, 8)
  })

  it('fits a bounded drum across offsets on either side of zero', () => {
    const bounds = projectDrum({ ...drum, arc: -60, count: 4, radius: 40, camera: true, places: [-3, 3] })
    // At 45°, the centre is 40 / √2 high and 40 * (1 / √2 - 1) deep.
    expect(bounds.minY).toBeCloseTo(-57.44303744)
    expect(bounds.maxY).toBeCloseTo(57.44303744)
  })

  it('keeps only the centre of a camera-facing card on the drum', () => {
    const b = projectDrum({ ...drum, camera: true })
    expect(b.maxX).toBeCloseTo(50, 8)
    expect(b.maxY).toBeCloseTo(188.3742055977165, 8)
  })

  it('skews with the ring tilt and with a nearer camera', () => {
    const tilted = projectDrum({ ...drum, tilt: 10 })
    expect(tilted.minX).toBeCloseTo(-42.66969865355257, 8)
    expect(tilted.maxX).toBeCloseTo(83.36676016015727, 8)
    const near = projectDrum({ ...drum, perspective: 300 })
    expect(near.maxX).toBeCloseTo(50.37571129141156, 8)
    expect(near.maxY).toBeCloseTo(132.6798332385029, 8)
  })

  it('is unbounded when a corner reaches the camera plane', () => {
    expect(projectDrum({ ...drum, perspective: 1 })).toEqual(unbounded)
  })
})

describe('projectSphere', () => {
  it('is a square of the projected circle at the farthest reach', () => {
    const b = projectSphere(helix)
    expect(b.minX).toBeCloseTo(-215.7710759677276, 8)
    expect(b.maxX).toBeCloseTo(215.7710759677276, 8)
    expect(b.minY).toBeCloseTo(-215.7710759677276, 8)
    expect(b.maxY).toBeCloseTo(215.7710759677276, 8)
  })

  it('is unbounded when the reach meets the camera plane', () => {
    expect(projectSphere({ ...helix, perspective: 200 })).toEqual(unbounded)
  })

  it('reaches the radius plus the flat half-diagonal for a camera-facing card', () => {
    const radial = projectSphere(helix)
    const camera = projectSphere({ ...helix, camera: true })
    const reach = 200 + Math.hypot(50, 30)
    const edge = reach * 800 / Math.sqrt(800 ** 2 - reach ** 2)
    expect(camera.maxX).toBeGreaterThan(radial.maxX)
    expect(camera.maxX).toBeCloseTo(edge, 8)
    expect(camera.minY).toBeCloseTo(-edge, 8)
  })
})

describe('fitProjectedBounds', () => {
  const bounds: ProjectedBounds = { minX: -300, maxX: 200, minY: -100, maxY: 150 }

  it('is 1 when the bounds already fit', () => {
    expect(fitProjectedBounds(bounds, { left: 600, right: 600, height: 1000 })).toBe(1)
    expect(fitProjectedBounds(bounds, { left: Infinity, right: Infinity, height: Infinity })).toBe(1)
  })

  it('scales by the tightest side', () => {
    expect(fitProjectedBounds(bounds, { left: 150, right: 600, height: 1000 })).toBe(0.5)
    expect(fitProjectedBounds(bounds, { left: 600, right: 100, height: 1000 })).toBe(0.5)
    expect(fitProjectedBounds(bounds, { left: 600, right: 600, height: 150 })).toBe(0.5)
  })

  it('floors at 0 and ignores sub-pixel extents', () => {
    expect(fitProjectedBounds(bounds, { left: -5, right: 5, height: 5 })).toBe(0)
    expect(fitProjectedBounds(unbounded, { left: 100, right: 100, height: 100 })).toBe(0)
    expect(fitProjectedBounds({ minX: 0, maxX: 0, minY: 0, maxY: 0 }, { left: 5, right: 5, height: 5 })).toBe(1)
  })
})

describe('sphereLatitude', () => {
  it('puts the first card on the equator', () => {
    expect(sphereLatitude(0, 1)).toBe(0)
    expect(sphereLatitude(0, 4)).toBe(0)
    expect(sphereLatitude(0, 16)).toBe(0)
  })

  it('spreads later cards by bit reversal for equal area', () => {
    expect(sphereLatitude(1, 4)).toBeCloseTo(-48.590377890729144, 8)
    expect(sphereLatitude(2, 4)).toBeCloseTo(22.024312837042164, 8)
    expect(sphereLatitude(3, 4)).toBeCloseTo(-22.024312837042164, 8)
    expect(sphereLatitude(1, 16)).toBeCloseTo(-69.63586519368219, 8)
    expect(sphereLatitude(5, 16)).toBeCloseTo(-44.678264006019596, 8)
  })
})

describe('sphereNormal', () => {
  it('faces the camera at the origin of the sphere', () => {
    expect(sphereNormal(0, 0, 0)).toEqual([0, -0, 1])
  })

  it('points sideways at a quarter turn and backwards at a half turn', () => {
    const side = sphereNormal(90 * RAD, 0, 0)
    expect(side[0]).toBe(1)
    expect(side[1]).toBe(-0)
    expect(side[2]).toBeCloseTo(6.123233995736766e-17, 20)
    const back = sphereNormal(180 * RAD, 0, 0)
    expect(back[0]).toBeCloseTo(1.2246467991473532e-16, 20)
    expect(back[1]).toBe(0)
    expect(back[2]).toBe(-1)
  })

  it('points down at the poles', () => {
    const north = sphereNormal(0, 90 * RAD, 0)
    expect(north[0]).toBe(0)
    expect(north[1]).toBe(-1)
    expect(north[2]).toBeCloseTo(6.123233995736766e-17, 20)
    const south = sphereNormal(0, -90 * RAD, 0)
    expect(south[1]).toBe(1)
  })

  it('rotates by the tilt and combines with longitude and latitude', () => {
    const tilted = sphereNormal(0, 0, 30 * RAD)
    expect(tilted[0]).toBe(0)
    expect(tilted[1]).toBeCloseTo(-0.49999999999999994, 12)
    expect(tilted[2]).toBeCloseTo(0.8660254037844387, 12)
    const mixed = sphereNormal(60 * RAD, 30 * RAD, -20 * RAD)
    expect(mixed[0]).toBeCloseTo(0.75, 12)
    expect(mixed[1]).toBeCloseTo(-0.3217472440299422, 12)
    expect(mixed[2]).toBeCloseTo(0.5779089123375214, 12)
  })
})
