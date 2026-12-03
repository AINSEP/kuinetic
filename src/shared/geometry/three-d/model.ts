/**
 * `model-3d` options: the authored keywords and angles resolved to the numbers and names a renderer
 * consumes. Whether WebGL exists, which element `target:` found and the canvas itself stay in the web.
 */

export const MODEL_AXES = ['x', 'y', 'z'] as const
export const MODEL_LIGHT_RIGS = ['studio', 'key', 'rim', 'flat'] as const

export type ModelAxis = (typeof MODEL_AXES)[number]
export type LightRig = (typeof MODEL_LIGHT_RIGS)[number]

/**
 * Past this the model is edge-on and the effect has silently become nothing, so the clamp is a
 * feature rather than a bounds check. Positive means the camera is above, looking down.
 */
export const MAX_TILT_DEG = 80

/**
 * An authored `<angle>` as a number of degrees: `deg`, `rad`, `turn` and `grad`, or a bare number
 * as degrees. Falls back rather than throwing on anything else.
 *
 * @complexity O(n) time in value length; O(1) space.
 */
export function degreesOf(value: string, fallbackDeg: number): number {
  const match = /^(-?[\d.]+)(deg|rad|turn|grad)?$/i.exec(value.trim())
  if (!match) return fallbackDeg
  const amount = Number(match[1])
  if (!Number.isFinite(amount)) return fallbackDeg
  switch ((match[2] ?? 'deg').toLowerCase()) {
    case 'rad':
      return (amount * 180) / Math.PI
    case 'turn':
      return amount * 360
    case 'grad':
      return amount * 0.9
    default:
      return amount
  }
}

/**
 * Clamp to an inclusive range.
 *
 * @complexity O(1).
 */
export function clamp(val: number, min: number, max: number): number {
  return Math.min(Math.max(val, min), max)
}

/**
 * One authored keyword, or the fallback when it is not in the list.
 *
 * @complexity O(n) in the list's length.
 */
export function keywordOf<T extends string>(value: string, allowed: readonly T[], fallback: T): T {
  return (allowed as readonly string[]).includes(value) ? (value as T) : fallback
}

/** The authored strings `model-3d` reads. */
export interface ModelSettingsInput { src: string; spin: string; axis: string; tilt: string; light: string }

/** The resolved, host-free half of the model's options. */
export interface ModelSettings {
  src: string
  /** Total turn across the element's scroll pass, in degrees. Not a rate. */
  spinDeg: number
  axis: ModelAxis
  /** Camera elevation in degrees, clamped to ±{@link MAX_TILT_DEG}. */
  tiltDeg: number
  light: LightRig
}

/**
 * Resolve the authored `src:`, `spin:`, `axis:`, `tilt:` and `light:` strings.
 *
 * @complexity O(1) time and space.
 */
export function resolveModelSettings(input: ModelSettingsInput): ModelSettings {
  return {
    src: input.src,
    spinDeg: degreesOf(input.spin, 0),
    axis: keywordOf(input.axis, MODEL_AXES, 'y'),
    tiltDeg: clamp(degreesOf(input.tilt, 0), -MAX_TILT_DEG, MAX_TILT_DEG),
    light: keywordOf(input.light, MODEL_LIGHT_RIGS, 'studio'),
  }
}
