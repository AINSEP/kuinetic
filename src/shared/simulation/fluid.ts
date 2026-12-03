/**
 * The fluid trail's drop: how one is created and how it advances a frame. The pointer, the canvas
 * and the frame loop stay with the host.
 */

export interface FluidDrop {
  x: number
  y: number
  vx: number
  vy: number
  size: number
  alpha: number
  color: string
  viscosity?: number
}

/** A fresh drop: fully set, at the starting opacity every drop begins with. */
// eslint-disable-next-line max-params -- (x, y, vx, vy, style) is the established drop coordinate and velocity signature
export function createFluidDrop(
  x: number,
  y: number,
  vx: number,
  vy: number,
  style: { size: number; color: string; viscosity: number },
): FluidDrop {
  return { x, y, vx, vy, size: style.size, alpha: 0.8, color: style.color, viscosity: style.viscosity }
}

/** Advance one drop a frame in place; `true` once it has faded enough to be removed. */
export function stepFluidDrop(drop: FluidDrop, friction: number): boolean {
  drop.x += drop.vx
  drop.y += drop.vy
  drop.vx *= friction
  drop.vy *= friction
  drop.alpha *= 0.94
  return drop.alpha < 0.02
}
