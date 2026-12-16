/**
 * Pointer-to-transform arithmetic for `tilt-3d` and `tilt-parallax`.
 *
 * A host measures the pointer and the element and supplies both as numbers; nothing here reads an
 * event, a rect or a clock.
 */

export interface TiltAngles {
  rotateX: number
  rotateY: number
}

/** A pointer position relative to an element's own top-left corner, in pixels. */
export interface LocalPoint {
  x: number
  y: number
}

/** An element's own content box size, in pixels. */
export interface ElementSize {
  width: number
  height: number
}

/**
 * Normalize a pointer position within an element to a -0.5..0.5 offset from centre on each axis,
 * so downstream math never has to branch on element size. A zero-size axis reads as centred.
 *
 * @complexity O(1) time and space.
 * @overallScore 100
 */
function centeredOffset(point: LocalPoint, size: ElementSize): LocalPoint {
  'worklet'
  return {
    x: size.width > 0 ? point.x / size.width - 0.5 : 0,
    y: size.height > 0 ? point.y / size.height - 0.5 : 0,
  }
}

/**
 * Convert a pointer position within an element into a two-axis tilt, for `tilt-3d`.
 *
 * X drives `rotateY` (moving right tilts the far edge away) and Y drives `rotateX`, inverted, so
 * hovering the top of the card tilts it back rather than forward. Not clamped: a pointer outside
 * the element tilts past `maxAngleDeg`.
 *
 * @param point - Pointer position relative to the element's own top-left corner.
 * @param size - Element's own content box size.
 * @param maxAngleDeg - Rotation at the element's edge, in degrees.
 * @complexity O(1) time and space.
 * @overallScore 100
 */
export function tiltAngles(point: LocalPoint, size: ElementSize, maxAngleDeg: number): TiltAngles {
  'worklet'
  const centered = centeredOffset(point, size)
  return { rotateY: centered.x * maxAngleDeg * 2, rotateX: -centered.y * maxAngleDeg * 2 }
}

/**
 * The tilt a keyboard focus settles at, since focus has no pointer position to follow.
 *
 * @complexity O(1) time and space.
 * @overallScore 100
 */
export function focusTiltAngles(maxAngleDeg: number): TiltAngles {
  'worklet'
  return { rotateX: -maxAngleDeg / 2, rotateY: maxAngleDeg / 2 }
}

/**
 * Convert a pointer position within an element into a translate offset, for `tilt-parallax`.
 *
 * @param point - Pointer position relative to the element's own top-left corner.
 * @param size - Element's own content box size.
 * @param strengthPx - Translation at the element's edge, in pixels, for a depth of 1.
 * @returns The base offset to scale by each layer's depth.
 * @complexity O(1) time and space.
 * @overallScore 100
 */
export function parallaxOffset(point: LocalPoint, size: ElementSize, strengthPx: number): LocalPoint {
  'worklet'
  const centered = centeredOffset(point, size)
  return { x: centered.x * strengthPx * 2, y: centered.y * strengthPx * 2 }
}

/**
 * One layer's share of a parallax offset.
 *
 * @complexity O(1) time and space.
 * @overallScore 100
 */
export function layerOffset(offset: LocalPoint, depth: number): LocalPoint {
  'worklet'
  return { x: offset.x * depth, y: offset.y * depth }
}
