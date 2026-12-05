import type { LayoutRectangle } from 'react-native'
import { scaledFrames } from '../../shared/media/flight.js'
import { mix } from './sample.js'

export function segment(from: LayoutRectangle, to: LayoutRectangle, lift: number, frame = scaledFrames(
  { ...from, left: from.x, top: from.y }, { ...to, left: to.x, top: to.y },
)[0]!) {
  const [dx, dy] = frame.translate.split(' ').map(Number.parseFloat)
  const [sx, sy = sx] = frame.scale.split(' ').map(Number)
  return { to, dx: dx!, dy: dy!, sx: sx!, sy: sy!, lift }
}

export type FlightPath = { first: ReturnType<typeof segment>; last: ReturnType<typeof segment>; at: number }

export function flightBox({ first, last, at }: FlightPath, p: number): LayoutRectangle {
  'worklet'
  const early = p < at
  const { to, dx, dy, sx, sy, lift } = early ? first : last
  const t = early ? p / at : (p - at) / (1 - at)
  return {
    x: to.x + dx * (1 - t), y: to.y + dy * (1 - t) - lift * 4 * t * (1 - t),
    width: to.width * mix(sx, 1, t), height: to.height * mix(sy, 1, t),
  }
}
