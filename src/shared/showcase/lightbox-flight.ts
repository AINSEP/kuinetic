import { scaledFrames } from '../media/flight.js'
import type { FlightFrame, FlightRect } from '../media/flight.js'

/**
 * The lightbox flight's endpoints: the frames that carry the thumbnail onto the viewer's image and
 * the clip that keeps an off-screen part of the viewer cropped. Every rect, the viewport and the
 * computed styles are measured by the host and passed in.
 */

/** A measured box, as `getBoundingClientRect` reports it. */
export interface MeasuredBox extends FlightRect {
  right: number
  bottom: number
}

export interface FlightViewport {
  width: number
  height: number
}

export type ClippedFrame = FlightFrame & { clipPath: string }

/** Whether a box has area and overlaps the viewport. */
export function boxVisible(box: MeasuredBox, viewport: FlightViewport): boolean {
  return box.width > 0 && box.height > 0 && box.bottom > 0 && box.right > 0 && box.top < viewport.height && box.left < viewport.width
}

/** The `inset()` that clips `box` to the viewport, keeping the viewer's `radius`. */
export function viewportClip(box: MeasuredBox, viewport: FlightViewport, radius: string): string {
  return `inset(${Math.max(0, -box.top)}px ${Math.max(0, box.right - viewport.width)}px ${Math.max(0, box.bottom - viewport.height)}px ${Math.max(0, -box.left)}px round ${radius})`
}

/** Both percent values of a computed `object-position`, or null when either is not a percentage. */
export function percentPosition(objectPosition: string): [number, number] | null {
  const parts = objectPosition.split(/\s+/)
  if (!parts.every((value) => value.endsWith('%'))) return null
  return [Number.parseFloat(parts[0]!), Number.parseFloat(parts[1] ?? '')]
}

/** The viewer and its clip, for the frame that lands on it. */
export interface FlightView {
  box: MeasuredBox
  viewport: FlightViewport
  radius: string
}

/**
 * `object-fit: fill` thumbnails: the plain scale frames. A tall viewer also clips the full image to
 * the viewport, from nothing to `viewportClip`.
 */
export function fillFrames(from: MeasuredBox, view: FlightView, tall: boolean): (FlightFrame | ClippedFrame)[] {
  const frames = scaledFrames(from, view.box)
  if (!tall) return frames
  return [
    { ...frames[0]!, clipPath: 'inset(0px)' },
    { ...frames[1]!, clipPath: viewportClip(view.box, view.viewport, view.radius) },
  ]
}

/**
 * `object-fit: cover` thumbnails: the viewer scales up to cover `from`, translated so the cropped
 * part lines up, and the crop (inset by `position`, in percent) opens out to the viewport clip.
 * `sourceRadius` is the thumbnail's corner in px.
 */
export function coverFrames(from: MeasuredBox, view: FlightView, position: readonly [number, number], sourceRadius: number): ClippedFrame[] {
  const to = view.box
  const scale = Math.max(from.width / to.width, from.height / to.height)
  const cropX = (to.width * scale - from.width) * position[0] / 100
  const cropY = (to.height * scale - from.height) * position[1] / 100
  const radius = sourceRadius / scale
  return [
    { translate: `${from.left - to.left - cropX}px ${from.top - to.top - cropY}px`, scale: `${scale}`,
      clipPath: `inset(${cropY / scale}px ${(to.width * scale - from.width - cropX) / scale}px ${(to.height * scale - from.height - cropY) / scale}px ${cropX / scale}px round ${radius}px)` },
    { translate: '0px 0px', scale: '1', clipPath: viewportClip(to, view.viewport, view.radius) },
  ]
}
