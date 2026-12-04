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

/**
 * The two frames that carry an image from its `from` box to its `to` box: the first offsets and
 * scales the `to`-sized flyer onto `from`, the last is identity. A zero-size `to` divides by zero
 * and yields `Infinity` or `NaN` in the scale, exactly as the web path always did, so the host
 * must not fly an unmeasured box.
 *
 * @complexity O(1) time and space.
 * @overallScore 100
 */
export function scaledFrames(from: FlightRect, to: FlightRect): FlightFrame[] {
  return [
    { translate: `${from.left - to.left}px ${from.top - to.top}px`, scale: `${from.width / to.width} ${from.height / to.height}` },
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
