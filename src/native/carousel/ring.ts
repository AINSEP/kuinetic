import { degreesOf } from '../../shared/geometry/three-d/model.js'
import { projectHelix, reachableAngles, solveRingFit } from '../../shared/geometry/three-d/fit.js'
import {
  depthPose, IDENTITY_MATRIX, RING_PRESET_DESCRIPTORS, ringAngle, ringFacesCamera,
  ringRadius, ringSpacing, ringTilt, ringWantedRadius,
} from '../../shared/geometry/three-d/ring.js'
import { ABSOLUTE_BASIS, toPixels } from '../../shared/js-params.js'
import { projectPlane } from '../projection.js'

const RAD = Math.PI / 180

export const OUTWARD_RING_NAMES = RING_PRESET_DESCRIPTORS.slice(0, 3).map(({ name }) => name)

export interface RingTrack {
  transition: 'ring'
  tilt: number
  arc: number
  gap: number
  radius: number | undefined
  perspective: number
  facing: 'camera' | 'radial'
}

export function prepareRing(params: Record<string, string>, name: string): { track?: RingTrack; warnings: string[] } {
  const { shape, axis, plane, facing } = params
  if (shape !== 'ring' || axis !== 'y' || plane !== 'depth' || facing === 'inward') {
    return { warnings: [`${name}: only an outward depth ring around the y axis is supported here`] }
  }
  return { track: {
    transition: 'ring', tilt: degreesOf(params.tilt!, 0), arc: degreesOf(params.arc!, 360),
    gap: toPixels(params.gap!, ABSOLUTE_BASIS, 24),
    radius: params.radius ? Math.max(0, toPixels(params.radius, ABSOLUTE_BASIS)) : undefined,
    perspective: Math.max(1, toPixels(params.perspective!, ABSOLUTE_BASIS, 1600)),
    facing: facing === 'camera' ? 'camera' : 'radial',
  }, warnings: [] }
}

interface RingSize { width: number; height: number }
interface RingMeasure extends RingSize { count: number; viewport: number }

export function measureRing(track: RingTrack, { width, height, count, viewport }: RingMeasure) {
  const { arc, perspective, facing } = track
  const spacing = ringSpacing(arc, count)
  if (!viewport || !width || count < 2) return { radius: 0, spacing, height }
  const tilt = ringTilt(track.tilt)
  const wanted = track.radius ?? ringWantedRadius(width, track.gap, spacing)
  const fit = solveRingFit({
    width, height, perspective, tiltDeg: tilt, facing, inside: false,
    ...reachableAngles(arc, count), originOffset: 0, minX: -viewport / 2, maxX: viewport / 2,
  })
  const radius = ringRadius(wanted, fit)
  // A zero-rise helix has the ring's silhouette. Reserve room around the same centre as the fit.
  const bounds = projectHelix({ width, height, radius, rise: 0, count, arc, tilt, perspective, camera: facing === 'camera' })
  const extent = 2 * Math.max(-bounds.minY, bounds.maxY)
  return { radius, spacing, height: Number.isFinite(extent) ? Math.max(height, extent) : height }
}

export interface RingFrame extends RingSize {
  radius: number
  spacing: number
}

export function ringStyle(track: RingTrack, frame: RingFrame, offset: number, drift: number) {
  'worklet'
  const pose = depthPose(track.tilt, ringAngle(offset, drift, frame.spacing), frame.radius,
    { inside: false, camera: track.facing === 'camera' })
  const pitch = pose.rotateX * RAD, yaw = pose.rotateY * RAD
  const radial = pose.translateZ * Math.cos(yaw)
  const z = radial * Math.cos(pitch)
  const matrix = ringFacesCamera(IDENTITY_MATRIX, pitch, yaw) ? projectPlane({
    x: pose.translateZ * Math.sin(yaw), y: -radial * Math.sin(pitch), z,
    pitch: pose.billboard ? 0 : pitch, yaw: pose.billboard ? 0 : yaw,
  }, track.perspective, frame.width, frame.height) : undefined
  return { opacity: Number(matrix !== undefined), transform: matrix ? [{ matrix }] : [], zIndex: z }
}
