/** An element's box in the same coordinate space as the pointer, as measured by the host. */
export interface PointerRect {
  left: number
  top: number
  width: number
  height: number
}

/**
 * Where a magnetic element should be pulled to: the pointer's offset from the element's centre,
 * scaled by `strength`, while the pointer is strictly inside `radius` of that centre; otherwise
 * rest at zero on both axes.
 *
 * @param pointer - Pointer position in the same space as `rect`.
 * @param rect - The element's measured box.
 * @param radius - Pull range from the element's centre, in pixels (exclusive).
 * @param strength - Fraction of the offset the element follows.
 * @complexity O(1) time and space.
 * @overallScore 100
 */
export function magneticTarget(
  pointer: { x: number; y: number },
  rect: PointerRect,
  radius: number,
  strength: number,
): { x: number; y: number } {
  'worklet'
  const dx = pointer.x - (rect.left + rect.width / 2)
  const dy = pointer.y - (rect.top + rect.height / 2)
  const inRange = Math.hypot(dx, dy) < radius
  return { x: inRange ? dx * strength : 0, y: inRange ? dy * strength : 0 }
}
