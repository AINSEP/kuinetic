import { expect, it } from 'vitest'
import { deckPose, sphereWantedRadius } from '../src/shared/geometry/three-d/deck-poses.js'

const placement = { place: 1, angle: Math.PI / 3, tilt: 0, radius: 40, rise: 20, width: 80, count: 4, latitude: 0 }

it('applies helix rise in the tilted deck plane and fades the seam', () => {
  const pose = deckPose({ ...placement, shape: 'helix', tilt: Math.PI / 6 })
  // Rotate centre (20√3, 10, 20) by 30° about X.
  expect(pose.x).toBeCloseTo(34.64101615)
  expect(pose.y).toBeCloseTo(-1.33974596)
  expect(pose.z).toBeCloseTo(22.32050808)
  expect(pose.opacity).toBe(1)
  expect(pose.front).toBe(true)
  expect(deckPose({ ...placement, shape: 'helix', place: 2 }).opacity).toBe(0)
  expect(deckPose({ ...placement, shape: 'helix', count: 2 }).opacity).toBe(1)
})

it('places a tilted drum by turning around X before the camera tilt around Y', () => {
  const pose = deckPose({ ...placement, shape: 'drum', tilt: Math.PI / 6 })
  expect(pose.x).toBeCloseTo(10)
  expect(pose.y).toBeCloseTo(-34.64101615)
  expect(pose.z).toBeCloseTo(-22.67949192)
  expect(pose.pitch).toBe(0)
  expect(pose.localPitch).toBe(Math.PI / 3)
  expect(pose.front).toBe(true)
  expect(deckPose({ ...placement, shape: 'drum', angle: Math.PI / 2 }).opacity).toBe(0)
})

it('places the sphere plane on its unit normal and derives the radius from 30% coverage', () => {
  const pose = deckPose({ ...placement, shape: 'sphere', latitude: Math.PI / 6 })
  expect(pose.x).toBeCloseTo(30)
  expect(pose.y).toBeCloseTo(-20)
  expect(pose.z).toBeCloseTo(17.32050808)
  expect(pose.localPitch).toBe(Math.PI / 6)
  expect(pose.front).toBe(true)
  expect(sphereWantedRadius(4, 80, 60, 24)).toBeCloseTo(96.276600925)
})

it('reflects coverflow sides and fades the outside of its three-card window', () => {
  const pose = deckPose({ ...placement, shape: 'coverflow', place: -1.25 })
  expect(pose.x).toBe(-62)
  expect(pose.z).toBe(-90)
  expect(pose.yaw).toBeCloseTo(.907571211)
  expect(pose.opacity).toBe(.5)
  expect(pose.front).toBe(true)
  expect(deckPose({ ...placement, shape: 'coverflow', place: 1.5 })).toMatchObject({ front: false, opacity: 0 })
})
