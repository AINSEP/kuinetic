import { withSpring } from 'react-native-reanimated'
import { hostLocalPoint } from '../../shared/pointer/cursor.js'
import { magneticTarget } from '../../shared/pointer/magnetic.js'
import type { PointerRect } from '../../shared/pointer/magnetic.js'
import { focusTiltAngles, parallaxOffset, tiltAngles } from '../../shared/pointer/tilt.js'
import type { TouchState, TouchTrack } from './touch.js'
import { FOCUS } from './tracks.js'

export type Point = { x: number; y: number }
export const ZERO = { x: 0, y: 0 }
export const INSETS = { scrollLeft: 0, scrollTop: 0, clientLeft: 0, clientTop: 0 }

export function hasPoint(rect: PointerRect, { x, y }: Point) {
  'worklet'
  return x >= rect.left && x < rect.left + rect.width && y >= rect.top && y < rect.top + rect.height
}

export function inside({ bounds, point }: TouchState): Point | undefined {
  'worklet'
  const p = point.value
  const box = bounds.value
  return p && box && hasPoint(box, p) ? p : undefined
}

function tiltPose(angle: number, focus: number, box: PointerRect | undefined, point: Point | undefined) {
  'worklet'
  if (box && point) return tiltAngles(point, box, angle)
  return focus & FOCUS ? focusTiltAngles(angle) : { rotateX: 0, rotateY: 0 }
}

function magneticPose(track: Extract<TouchTrack, { kind: 'magnetic' }>, box: PointerRect | undefined, p: Point | undefined) {
  'worklet'
  const offset = box && p ? magneticTarget(p, box, track.radius, track.strength) : ZERO
  return [{ translateX: withSpring(offset.x, track.spring) }, { translateY: withSpring(offset.y, track.spring) }]
}

function livePose(track: TouchTrack, { point, bounds }: TouchState, layered: boolean, focus: number): object[] {
  'worklet'
  const box = bounds.value
  if (track.kind === 'magnetic') return magneticPose(track, box, point.value)
  const p = inside({ bounds, point })
  const local = p && hostLocalPoint(p, box!, INSETS)
  if (track.kind === 'tilt-3d') {
    const tilt = tiltPose(track.angle, focus, box, local)
    return [{ perspective: track.perspective }, { rotateX: `${tilt.rotateX}deg` }, { rotateY: `${tilt.rotateY}deg` }]
  }
  if (track.kind === 'tilt-parallax' && !layered) {
    const offset = local ? parallaxOffset(local, box!, track.strength) : ZERO
    return [{ translateX: offset.x }, { translateY: offset.y }]
  }
  return []
}

export function touchTransform(tracks: TouchTrack[], tracking: TouchState, layered: boolean, focus: number): object[] {
  'worklet'
  return tracks.flatMap((track) => livePose(track, tracking, layered, focus))
}
