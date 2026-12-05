import { compareDepth } from '../projection.js'
import type { ViewStyle } from 'react-native'
import { nearestPlace, snapPosition } from '../../shared/carousel/place.js'
import { stackFace, stackPlace, stackPose } from '../../shared/carousel/stack.js'
import type { StackStyle } from '../../shared/carousel/stack.js'
import { degreesOf } from '../../shared/geometry/three-d/model.js'
import { orbitPose, orbitRadius, orbitWantedRadius, ringAngle, ringSpacing } from '../../shared/geometry/three-d/ring.js'
import { ABSOLUTE_BASIS, toPixels } from '../../shared/js-params.js'
import { circularOffset } from '../../shared/scroll/progress.js'
import type { Destination } from './poses.js'
import { ringStyle } from './ring.js'
import type { RingFrame, RingTrack } from './ring.js'

type StackTrack = { transition: 'stack'; stack: StackStyle & { depth: number; rise: number; shift: number } }
type OrbitTrack = { transition: 'orbit'; bounded: boolean; arc: number; gap: number; radius: number | undefined; facing: string }
export type DepthTrack = StackTrack | OrbitTrack | RingTrack

type PreparedDepth = { track?: DepthTrack; warnings: string[] }

function prepareOrbit(params: Record<string, string>): PreparedDepth {
  if (params.plane !== 'screen' || params.shape !== 'ring') {
    return { warnings: ['carousel-orbit: only a flat ring is supported here'] }
  }
  const arc = degreesOf(params.arc!, 360)
  return { track: {
    transition: 'orbit', arc, bounded: Math.abs(arc) < 360, facing: params.facing!,
    gap: toPixels(params.gap!, ABSOLUTE_BASIS, 24),
    radius: params.radius ? toPixels(params.radius, ABSOLUTE_BASIS) : undefined,
  }, warnings: [] }
}

export function prepareDepth(params: Record<string, string>, name: 'carousel-stack' | 'carousel-orbit'): PreparedDepth {
  if (name === 'carousel-orbit') return prepareOrbit(params)
  if (params.shape !== 'depth') return { warnings: ['carousel-stack: only shape:depth is supported here'] }
  const flat = params.pile === 'flat'
  const swipe = params.leave === 'swipe'
  return { track: { transition: 'stack', stack: {
    shift: flat ? 0 : toPixels(params.shift!, ABSOLUTE_BASIS, 48),
    rise: flat ? 0 : toPixels(params.rise!, ABSOLUTE_BASIS, 36),
    shrink: flat ? 0 : Number(params.shrink), fade: flat ? 0 : Number(params.fade),
    depth: Number(params.depth), restRotate: degreesOf(params['rest-rotate']!, 0),
    ...(swipe ? {
      swipeSign: -1, leaveX: toPixels(params['leave-x']!, ABSOLUTE_BASIS, 300),
      leaveRotate: degreesOf(params['leave-rotate']!, 15), leaveFade: Number(params['leave-fade']),
    } : {}),
  } }, warnings: [] }
}

export interface DepthPassage { start: number; end: number }

interface DepthMove {
  from: number
  to: number
  count: number
  bounded: boolean
  destination: Destination
  previous: DepthPassage | undefined
  progress: number
}

export function depthPassage({ from, to, count, bounded, destination, previous, progress }: DepthMove): DepthPassage {
  const start = previous ? depthPosition(previous, progress) : from
  if (bounded) return { start, end: to }
  const last = previous?.end ?? from
  if (destination === 'next') return { start, end: last + 1 }
  if (destination === 'previous') return { start, end: last - 1 }
  return { start, end: nearestPlace(to, start, count) }
}

export function depthPosition({ start, end }: DepthPassage, progress: number): number {
  'worklet'
  return start + (end - start) * progress
}

export function measureOrbit(track: OrbitTrack, { width, extent, count, viewport }: {
  width: number; extent: number; count: number; viewport: number
}) {
  const wanted = track.radius ?? orbitWantedRadius(width, track.gap, track.arc, count)
  const radius = count > 0 ? orbitRadius(wanted, extent, viewport) : 0
  return { radius, spacing: ringSpacing(track.arc, count), height: extent + 2 * radius }
}

interface DepthFrame extends RingFrame {
  track: DepthTrack
  keys: readonly string[]
  shown: number
  opacity: number
}

interface DepthStyle { opacity: number; transform: ViewStyle['transform']; zIndex: number }

function stackStyle({ stack }: StackTrack, { offset, drift, count, at }: {
  offset: number; drift: number; count: number; at: number
}): DepthStyle {
  'worklet'
  const place = stackPlace(offset, count) - drift
  const pose = stackPose(place, at, stack)
  const visible = stack.swipeSign === -1 ? place > -1 && place < stack.depth + 1 : stackFace(offset, drift, count, stack.depth) === 'front'
  return { opacity: visible ? pose.opacity : 0, zIndex: pose.zIndex,
    transform: [{ translateX: pose.x }, { translateY: pose.y }, { scale: pose.scale }, { rotate: `${pose.rotate}deg` }] }
}

function orbitStyle(track: OrbitTrack, place: number, angle: number, radius: number): DepthStyle {
  'worklet'
  const pose = orbitPose(angle, radius, track.facing)
  return { opacity: 1, zIndex: -Math.abs(place),
    transform: [{ rotate: `${pose.rotate}deg` }, { translateY: pose.translateY }, { rotate: `${pose.rotateAfter}deg` }] }
}

export function depthCards(frame: DepthFrame) {
  'worklet'
  const { track, keys, shown, radius, spacing, opacity } = frame
  const bounded = track.transition !== 'stack' && track.bounded
  const position = bounded ? Math.max(0, Math.min(keys.length - 1, shown)) : shown
  const { step, drift } = snapPosition(position, keys.length)
  const cards = keys.map((key, at) => {
    const offset = bounded ? at - step : circularOffset(at, step, keys.length)
    const pose: { style: DepthStyle; eligible: boolean } = track.transition === 'ring'
      ? ringStyle(track, frame, { place: offset - drift, at, count: keys.length })
      : { eligible: at === step, style: track.transition === 'stack' ? stackStyle(track, { offset, drift, count: keys.length, at })
        : orbitStyle(track, offset - drift, ringAngle(offset, drift, spacing), radius) }
    pose.style.opacity *= opacity
    return { key, style: pose.style, eligible: pose.eligible && pose.style.opacity > 0 }
  })
  // Rank native siblings without moving their React nodes. Equal depths follow the key across reorders.
  const ordered = cards.slice().sort((a, b) => compareDepth(a.style.zIndex, b.style.zIndex, a.key, b.key))
  ordered.forEach((card, rank) => { card.style.zIndex = rank + 1 })
  return cards
}
