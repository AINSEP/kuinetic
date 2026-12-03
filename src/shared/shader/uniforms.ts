import type { Vec4 } from './geometry.js'

/**
 * Shader uniform values: what each uniform is set to, from the authored options, as plain numbers
 * and arrays. Calling `gl.uniform*` with them stays in the web.
 */

/** The shader's "no mask box measured" signal: a zero half-extent. */
export const NO_MASK_BOX: Vec4 = [0, 0, 0, 0]

/** A zero alpha is the generative program's "no backdrop authored" test. */
export const NO_BACKDROP: Vec4 = [0, 0, 0, 0]

/** `u_time`: the clock scaled by `speed` (default 1), or `undefined` when there is no clock. */
export function timeUniform(time: number | undefined, speed: number | undefined): number | undefined {
  return time !== undefined ? time * (speed ?? 1) : undefined
}

/** `u_progress`: `-1` is the program's "no transition" value. */
export function progressUniform(progress: number | undefined): number {
  return progress ?? -1
}

/** The mask options with their unmasked defaults filled in. */
export function maskUniformValues(opt: {
  maskBox?: Vec4
  maskRx?: Vec4
  maskRy?: Vec4
  maskAlpha?: number
}): { maskBox: Vec4; maskRx: Vec4; maskRy: Vec4; maskAlpha: number } {
  return {
    maskBox: opt.maskBox ?? NO_MASK_BOX,
    maskRx: opt.maskRx ?? NO_MASK_BOX,
    maskRy: opt.maskRy ?? NO_MASK_BOX,
    maskAlpha: opt.maskAlpha ?? 1,
  }
}

/** Where in the noise field an instance samples, and how hard. */
export function fieldSamplingValues(opt: { seed?: number; scale?: number; warp?: number; noise?: number }): {
  seed: number; scale: number; warp: number; noise: number
} {
  return { seed: opt.seed ?? 0, scale: opt.scale ?? 1, warp: opt.warp ?? 0, noise: opt.noise ?? 0 }
}

/** How much texture the sampled field carries, and what colour it comes out. */
export function fieldTextureValues(opt: { grain?: number; hue?: number; detail?: number; bands?: number }): {
  grain: number; hue: number; detail: number; bands: number
} {
  return { grain: opt.grain ?? 0, hue: opt.hue ?? 0, detail: opt.detail ?? 3, bands: opt.bands ?? 0 }
}

/** The stencil, the pointer gesture, and the direction and kind of motion. */
export function fieldBranchValues(opt: { maskMode?: number; hover?: number; angle?: number; motion?: number }): {
  maskMode: number; hover: number; angle: number; motion: number
} {
  return { maskMode: opt.maskMode ?? 0, hover: opt.hover ?? 0, angle: opt.angle ?? 0, motion: opt.motion ?? 0 }
}

/** `u_backdrop`: the authored plate, or the zero-alpha "unset" value. */
export function backdropUniform(rgba: Vec4 | undefined): Vec4 {
  return rgba ?? NO_BACKDROP
}

/** `u_duotone`: 1 when the filter is a duotone, else 0. */
export function duotoneUniform(isDuotone: boolean | undefined): number {
  return isDuotone ? 1 : 0
}
