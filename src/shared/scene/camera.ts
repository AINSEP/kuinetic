import { AUDIO_BANDS } from '../shader/options.js'
import type { JavascriptPrimitiveDescriptor, PresetDescriptor } from '../motion/descriptors.js'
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
  const zOffset = cameraLayerDepth(depthZ, cameraZ)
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
  'worklet'
  const centre = viewportExtent * 0.5
  return (client - centre) / centre
}

/** The scene container's tilt, in degrees, for the eased pointer position. */
export function stageTiltFor(x: number, y: number): { rotateX: number; rotateY: number } {
  'worklet'
  return { rotateX: y * -8, rotateY: x * 8 }
}

/**
 * One frame of the pointer spring: move 8% of the way to the target. When both axes were already
 * within 0.001 of it, snap onto the target and report that nothing is moving.
 */
export function stepTilt(state: TiltState): { x: number; y: number; moving: boolean } {
  'worklet'
  const dx = state.targetX - state.x
  const dy = state.targetY - state.y
  if (Math.abs(dx) < 0.001 && Math.abs(dy) < 0.001) {
    return { x: state.targetX, y: state.targetY, moving: false }
  }
  return { x: state.x + dx * 0.08, y: state.y + dy * 0.08, moving: true }
}

/** A full-scale band advances the camera by another tenth of the perspective distance. */
export function cameraTravel(progress: number, level: number, depth: number): number {
  'worklet'
  return progress * depth + level * depth * 0.1
}

export function cameraLayerDepth(depthZ: number, cameraZ: number): number {
  'worklet'
  return depthZ + cameraZ * 0.5
}

export const CAMERA_PARAMETERS = {
  depth: { type: 'number' as const, default: '1000', minimum: 100, maximum: 5000, cssProperty: '--kui-camera-depth' },
  'mouse-tilt': {
    type: 'keyword' as const,
    default: 'on',
    keywords: ['on', 'off'],
    cssProperty: '--kui-camera-tilt',
  },
  /**
   * Which `audio-source` band pushes the camera forward, if any.
   *
   * Same name, same words and the same `off` default as the `shaders` primitive's: one spelling
   * for "follow this band" across this directory rather than a second word per consumer. Opt-in
   * for the reason that one is — the value is written by another primitive, and a scene that read
   * it unasked would start pulsing the moment an unrelated `audio-source` appeared above it.
   *
   * Turning it on also changes *how* the scene renders: see `startAudioLoop`, which becomes the
   * scene's only frame loop.
   */
  audio: {
    type: 'keyword' as const,
    default: 'off',
    keywords: ['off', ...AUDIO_BANDS],
    cssProperty: '--kui-camera-audio',
  },
}

export const CAMERA_LAYER_PARAMETERS = {
  z: { type: 'number' as const, default: '0', minimum: -5000, maximum: 5000, cssProperty: '--kui-camera-layer-z' },
}

export const CAMERA_SCENE_DESCRIPTOR: JavascriptPrimitiveDescriptor = {
  id: 'camera-scene',
  channels: ['skew', 'perspective', 'transform-style'],
  parameters: CAMERA_PARAMETERS,
  timelines: ['scroll', 'time'],
  activations: ['load', 'enter'],
  defaultActivation: 'load',
  perfClass: 'continuous',
  // Still `disable`, and it has to be: it is what makes `openGate` refuse to activate this
  // instance, and the still frame is baked in `prepare` precisely because nothing else runs.
  // `shaders.ts` keeps its own for the same reason.
  reducedMotion: 'disable',
}

export const CAMERA_LAYER_DESCRIPTOR: JavascriptPrimitiveDescriptor = {
  id: 'camera-layer',
  channels: ['translate', 'rotate', 'transform-style'],
  parameters: CAMERA_LAYER_PARAMETERS,
  timelines: ['scroll', 'time'],
  activations: ['load', 'enter'],
  defaultActivation: 'load',
  perfClass: 'dom-transform',
  // Nothing to reconsider here when `camera-scene` gained a still frame: this primitive animates
  // nothing in either mode. The scene above writes every layer's transform, including the static
  // one, so a layer is already covered by whatever its scene decided.
  reducedMotion: 'disable',
}

export const CAMERA_PRESET_DESCRIPTORS: readonly PresetDescriptor[] = [
  { name: CAMERA_SCENE_DESCRIPTOR.id, primitive: CAMERA_SCENE_DESCRIPTOR.id },
  { name: CAMERA_LAYER_DESCRIPTOR.id, primitive: CAMERA_LAYER_DESCRIPTOR.id },
]
