import type { JavascriptPrimitiveDescriptor } from '../motion/descriptors.js'
import { TRIGGER_DELAY_PARAM } from '../timing/parameters.js'

/** The four numbers of a measured box that a flight reads. */
export interface FlightRect {
  left: number
  top: number
  width: number
  height: number
}

/** One frame of an image flight, in the `translate` and `scale` longhands. */
export type FlightFrame = { translate: string; scale: string }

/** First flight pose relative to the destination. The caller must guard unmeasured boxes. */
export function flightStart(from: FlightRect, to: FlightRect) {
  'worklet'
  return { dx: from.left - to.left, dy: from.top - to.top, sx: from.width / to.width, sy: from.height / to.height }
}

/**
 * Scale a `to`-sized flyer onto `from`, ending at identity. The lightbox uses independent axis
 * scales to match a thumbnail that uses `object-fit: fill`. A zero-size `to` yields `Infinity` or
 * `NaN` in the scale, so the host must use measured boxes.
 *
 * @complexity O(1) time and space.
 * @overallScore 100
 */
export function scaledFrames(from: FlightRect, to: FlightRect): FlightFrame[] {
  const { dx, dy, sx, sy } = flightStart(from, to)
  return [
    { translate: `${dx}px ${dy}px`, scale: `${sx} ${sy}` },
    { translate: '0px 0px', scale: '1 1' },
  ]
}

export const IMAGE_FLIGHT_DESCRIPTOR: JavascriptPrimitiveDescriptor = {
  id: 'image-flight',
  channels: ['image-flight:decoration'],
  parameters: {
    image: { type: 'text', default: 'img', cssProperty: '--kui-flight-image' },
    destination: { type: 'text', default: '', cssProperty: '--kui-flight-destination' },
    lift: { type: 'length', default: '60px', cssProperty: '--kui-flight-lift' },
    duration: { type: 'time', default: '600ms', cssProperty: '--kui-duration' },
    ease: { type: 'easing', default: 'ease-in-out', cssProperty: '--kui-ease' },
    ...TRIGGER_DELAY_PARAM,
  },
  timelines: ['time'],
  activations: ['click', 'manual', 'load'],
  defaultActivation: 'click',
  perfClass: 'layout',
  reducedMotion: 'disable',
}
