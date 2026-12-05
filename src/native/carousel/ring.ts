import type { DeckShape } from '../../shared/geometry/three-d/deck-poses.js'
import { degreesOf } from '../../shared/geometry/three-d/model.js'
import { projectHelix, reachableAngles, solveRingFit, sphereLatitude } from '../../shared/geometry/three-d/fit.js'
import type { HelixGeometry } from '../../shared/geometry/three-d/fit.js'
import {
  depthPose, IDENTITY_MATRIX, RING_OWN_PARAMETERS, RING_PRESET_DESCRIPTORS, ringFacesCamera, ringPole,
  ringRadius, ringSpacing, ringTilt, ringTravelSign, ringWantedRadius,
} from '../../shared/geometry/three-d/ring.js'
import { ABSOLUTE_BASIS, toPixels } from '../../shared/js-params.js'
import { planeBasis, projectBasis } from '../projection.js'
import { measureSpatial, spatialPose } from './spatial.js'

const RAD = Math.PI / 180

export const DEPTH_RING_NAMES = RING_PRESET_DESCRIPTORS.slice(0, 4).map(({ name }) => name)

export interface RingTrack {
  transition: 'ring'
  shape: 'ring' | DeckShape
  inside: boolean
  bounded: boolean
  tilt: number
  arc: number
  gap: number
  rise: number
  radius: number | undefined
  perspective: number
  facing: 'camera' | 'radial'
}

export function prepareRing(params: Record<string, string>, name: string): { track?: RingTrack; warnings: string[] } {
  const { shape, axis, plane, facing } = params
  const inside = name === 'carousel-3d-inside'
  const variant = axis === 'x' ? 'drum' : shape as RingTrack['shape']
  if (plane !== 'depth' || facing === 'inward' || (axis === 'x' && shape !== 'ring') ||
      (inside && variant !== 'ring' && variant !== 'coverflow')) {
    return { warnings: [`${name}: unsupported combination of shape, axis, plane and facing`] }
  }
  const arc = degreesOf(params.arc!, 360)
  return { track: {
    transition: 'ring', shape: variant, inside, bounded: Math.abs(arc) < 360,
    tilt: degreesOf(params.tilt!, 0), arc,
    gap: toPixels(params.gap!, ABSOLUTE_BASIS, 24),
    rise: toPixels(params.rise!, ABSOLUTE_BASIS, Number.parseFloat(RING_OWN_PARAMETERS.rise.default)),
    radius: params.radius ? Math.max(0, toPixels(params.radius, ABSOLUTE_BASIS)) : undefined,
    perspective: Math.max(1, toPixels(params.perspective!, ABSOLUTE_BASIS, 1600)),
    facing: facing as RingTrack['facing'],
  }, warnings: [] }
}

export function ringSwipe(track: RingTrack, inline: number) {
  if (track.shape === 'drum') return { axis: 'y' as const, direction: 1 }
  const pole = ringPole(IDENTITY_MATRIX, ringTilt(track.tilt) * RAD)!
  return { axis: 'x' as const, direction: track.shape === 'coverflow' ? inline : ringTravelSign(pole, track.arc, track.inside, inline) }
}

interface RingSize { width: number; height: number }
interface RingMeasure extends RingSize { count: number; viewport: number; direction: number }

export function measureRing(track: RingTrack, { width, height, count, viewport, direction }: RingMeasure) {
  const { arc, shape } = track
  const spacing = ringSpacing(arc, count)
  const angle = shape === 'drum' ? arc : arc * direction
  const latitudes = shape === 'sphere' ? Array.from({ length: count }, (_, at) => sphereLatitude(at, count) * RAD) : []
  const geometry = measureProjection(track, { width, height, count, viewport }, angle, spacing)
  return { ...geometry, spacing, latitudes }
}

function measureProjection(track: RingTrack, { width, height, count, viewport }: Omit<RingMeasure, 'direction'>,
  arc: number, spacing: number) {
  const { perspective, facing, inside, shape } = track
  if (!viewport || !width || count < 2) return { radius: 0, scale: 1, height }
  const tilt = ringTilt(track.tilt)
  const places = track.bounded ? [1 - count, count - 1] as const : undefined
  const geometry: Omit<HelixGeometry, 'radius'> = { width, height, count, arc, tilt, perspective,
    rise: track.rise, camera: facing === 'camera', places }
  if (shape !== 'ring') return measureSpatial(shape, geometry, viewport, { spacing: Math.abs(spacing), radius: track.radius, gap: track.gap })
  const limit = Math.abs(spacing) * (count - 1)
  const angles = places ? { fromDeg: -limit, toDeg: limit } : reachableAngles(arc, count)
  const wanted = track.radius ?? ringWantedRadius(width, track.gap, Math.abs(spacing))
  const fit = solveRingFit({ width, height, perspective, tiltDeg: tilt, facing, inside,
    ...angles, originOffset: 0, minX: -viewport / 2, maxX: viewport / 2 })
  const radius = ringRadius(wanted, fit)
  const bounds = projectHelix({ ...geometry, radius: inside ? -radius : radius, rise: 0 })
  const extent = 2 * Math.max(-bounds.minY, bounds.maxY)
  return { radius, scale: 1, height: Number.isFinite(extent) ? Math.max(height, extent) : height }
}

export interface RingFrame extends RingSize {
  radius: number
  spacing: number
  scale: number
  direction: number
  latitudes: readonly number[]
}

function ringPose(track: RingTrack, angle: number, radius: number) {
  'worklet'
  const pose = depthPose(track.tilt, angle, radius, { inside: track.inside, camera: false })
  const pitch = pose.rotateX * RAD, yaw = pose.rotateY * RAD
  const radial = pose.translateZ * Math.cos(yaw)
  const front = ringFacesCamera(IDENTITY_MATRIX, pitch, yaw)
  return { x: pose.translateZ * Math.sin(yaw), y: -radial * Math.sin(pitch), z: radial * Math.cos(pitch),
    pitch, yaw, localPitch: 0, front, opacity: Number(front) }
}

export function ringStyle(track: RingTrack, frame: RingFrame, card: { place: number; at: number; count: number }) {
  'worklet'
  const { shape } = track
  const angle = card.place * frame.spacing * (shape === 'drum' ? 1 : frame.direction)
  const pose = shape === 'ring' ? ringPose(track, angle, frame.radius)
    : spatialPose(shape, track, frame, { ...card, angle })
  const camera = track.facing === 'camera' && shape !== 'coverflow'
  const basis = camera ? planeBasis(0, 0) : planeBasis(pose.pitch, pose.yaw, pose.localPitch)
  let { opacity, front } = pose
  if (!camera && shape === 'ring') {
    const [nx, ny, nz] = basis[2]
    // The radial face must point toward the finite camera, not just toward positive Z.
    front = nz * (track.perspective - pose.z) - nx * pose.x - ny * pose.y > 1e-6
    opacity = Number(front)
  }
  const matrix = opacity > 0 ? projectBasis([pose.x, pose.y, pose.z], basis, track.perspective, frame) : undefined
  if (!matrix) return { style: { opacity: 0, transform: [], zIndex: 0 }, eligible: false }
  return { style: { opacity, transform: [{ matrix }], zIndex: pose.z }, eligible: front }
}
