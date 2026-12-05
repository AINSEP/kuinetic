import { helixCentre, sphereNormal } from './fit.js'
import { coverflowFace, IDENTITY_MATRIX, ringFacesCamera, sphereFacesCamera } from './ring.js'

const RAD = Math.PI / 180

export type DeckShape = 'helix' | 'drum' | 'sphere' | 'coverflow'

interface DeckPlacement {
  shape: DeckShape
  place: number
  angle: number
  tilt: number
  radius: number
  rise: number
  width: number
  count: number
  latitude: number
}

export function sphereWantedRadius(count: number, width: number, height: number, gap: number): number {
  // Cover 30% of the sphere to leave room between the cards.
  return Math.sqrt(count * (width + gap) * (height + gap) / (4 * Math.PI * .3))
}

/** A slot centre and rotations in Rx(pitch) Ry(yaw) Rx(localPitch) order. Angles are radians. */
export function deckPose({ shape, place, angle, tilt, radius, rise, width, count, latitude }: DeckPlacement) {
  'worklet'
  if (shape === 'coverflow') {
    const distance = Math.abs(place)
    return { x: place * width * .62, y: 0, z: -72 * distance, pitch: 0,
      yaw: -52 * RAD * Math.max(-1, Math.min(1, place)), localPitch: 0,
      front: coverflowFace(place) === 'front', opacity: Math.max(0, Math.min(1, 3 - 2 * distance)) }
  }
  if (shape === 'drum') {
    const radial = radius * Math.cos(angle)
    const front = ringFacesCamera(IDENTITY_MATRIX, angle, tilt)
    return { x: radial * Math.sin(tilt), y: -radius * Math.sin(angle), z: radial * Math.cos(tilt) - radius,
      pitch: 0, yaw: tilt, localPitch: angle, front, opacity: Number(front) }
  }
  if (shape === 'sphere') {
    const normal = sphereNormal(angle, latitude, tilt)
    return { x: radius * normal[0], y: radius * normal[1], z: radius * normal[2],
      pitch: tilt, yaw: angle, localPitch: latitude, front: sphereFacesCamera(IDENTITY_MATRIX, normal), opacity: 1 }
  }
  const fromSeam = place - helixCentre(count)
  const y = fromSeam * rise
  const radial = radius * Math.cos(angle)
  const opacity = count < 3 ? 1 : Math.max(0, Math.min(1, count / 2 - .5 - Math.abs(fromSeam)))
  return { x: radius * Math.sin(angle), y: y * Math.cos(tilt) - radial * Math.sin(tilt),
    z: y * Math.sin(tilt) + radial * Math.cos(tilt), pitch: tilt, yaw: angle, localPitch: 0,
    front: ringFacesCamera(IDENTITY_MATRIX, tilt, angle), opacity }
}
