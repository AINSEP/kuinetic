import { deckPose, sphereWantedRadius } from '../../shared/geometry/three-d/deck-poses.js'
import type { DeckShape } from '../../shared/geometry/three-d/deck-poses.js'
import { fitProjectedBounds, projectDrum, projectHelix, projectSphere } from '../../shared/geometry/three-d/fit.js'
import type { HelixGeometry } from '../../shared/geometry/three-d/fit.js'
import { ringTilt, ringWantedRadius } from '../../shared/geometry/three-d/ring.js'

const RAD = Math.PI / 180

export function spatialPose(shape: DeckShape, track: { tilt: number; rise: number }, frame: {
  radius: number; width: number; direction: number; latitudes: readonly number[]
}, card: {
  place: number; angle: number; at: number; count: number
}) {
  'worklet'
  return deckPose({ shape, place: shape === 'coverflow' ? card.place * frame.direction : card.place,
    angle: card.angle * RAD, tilt: ringTilt(track.tilt) * RAD, radius: frame.radius, rise: track.rise,
    width: frame.width, count: card.count, latitude: frame.latitudes[card.at] ?? 0 })
}

const boundsOf = { helix: projectHelix, drum: projectDrum, sphere: projectSphere }

export function measureSpatial(shape: DeckShape, geometry: Omit<HelixGeometry, 'radius'>, viewport: number,
  { spacing, radius, gap }: { spacing: number; radius: number | undefined; gap: number }) {
  const { width, height, count } = geometry
  if (shape === 'coverflow') return { radius: 0, scale: 1, height }
  const dimension = shape === 'drum' ? height : width
  const wanted = radius ?? (shape === 'sphere' ? sphereWantedRadius(count, width, height, gap)
    : ringWantedRadius(dimension, gap, spacing))
  const bounds = boundsOf[shape]({ ...geometry, radius: wanted })
  const scale = fitProjectedBounds(bounds, { left: viewport / 2, right: viewport / 2, height: Infinity })
  // Finite slot projections still paint if the silhouette crosses the camera plane.
  if (!scale) return { radius: wanted, scale: 1, height }
  return { radius: wanted, scale, height: Math.max(height, 2 * Math.max(-bounds.minY, bounds.maxY) * scale) }
}
