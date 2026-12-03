import { progressBetween } from '../scroll/progress.js'

/**
 * The 3D camera's arithmetic: depth parsing, per-layer transforms, scroll and pointer mapping.
 * Measuring the container and window, listening for the pointer and the frame loop stay with the
 * host; the numbers they read come in as arguments.
 */

/** The pointer-follow state: the eased position and the target it eases toward. */
export interface TiltState {
  x: number
  y: number
  targetX: number
  targetY: number
}

/** A depth in CSS length text, as a number; 0 for missing or unreadable text. */
export function parseDepth(str?: string | null): number {
  if (!str) return 0
  const num = parseFloat(str)
  return Number.isNaN(num) ? 0 : num
}

/** The transform of one layer: its own depth plus half the camera's travel, with optional tilt. */
export function computeLayerTransform(depthZ: number, cameraZ: number, tiltX = 0, tiltY = 0): string {
  const zOffset = depthZ + cameraZ * 0.5
  if (tiltX || tiltY) {
    return `translate3d(0, 0, ${zOffset}px) rotateX(${tiltX}deg) rotateY(${tiltY}deg)`
  }
  return `translate3d(0, 0, ${zOffset}px)`
}

/**
 * How far through the scene the camera is: 0 as the container's top enters the viewport's bottom,
 * 1 as its bottom leaves the top. The container's travel is its height plus the viewport's.
 */
export function cameraScrollProgress(viewportHeight: number, rectTop: number, rectHeight: number): number {
  return progressBetween(0, viewportHeight + rectHeight, viewportHeight - rectTop)
}

/** A pointer coordinate as -1..1 across the viewport's extent, 0 at its centre. */
export function pointerTarget(client: number, viewportExtent: number): number {
  const centre = viewportExtent * 0.5
  return (client - centre) / centre
}

/** The scene container's tilt, in degrees, for the eased pointer position. */
export function stageTiltFor(x: number, y: number): { rotateX: number; rotateY: number } {
  return { rotateX: y * -8, rotateY: x * 8 }
}

/**
 * One frame of the pointer spring: move 8% of the way to the target. When both axes were already
 * within 0.001 of it, snap onto the target and report that nothing is moving.
 */
export function stepTilt(state: TiltState): { x: number; y: number; moving: boolean } {
  const dx = state.targetX - state.x
  const dy = state.targetY - state.y
  if (Math.abs(dx) < 0.001 && Math.abs(dy) < 0.001) {
    return { x: state.targetX, y: state.targetY, moving: false }
  }
  return { x: state.x + dx * 0.08, y: state.y + dy * 0.08, moving: true }
}
