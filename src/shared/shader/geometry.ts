/**
 * Shader geometry: where an element's box lands on a canvas and where the pointer sits inside it.
 * Rects, canvas dimensions, the device pixel ratio and pointer positions are inputs; measuring them,
 * sizing the canvas and every WebGL call stay in the web.
 */

/** An axis-aligned box in viewport-relative CSS pixels. */
export interface Inset { left: number; top: number; right: number; bottom: number }

/** Four numbers a `vec4` uniform takes. */
export type Vec4 = [number, number, number, number]

/** Everything about one element's box a draw has to reproduce, in CSS pixels. */
export interface ElementGeometry {
  /** Border box. What the corner mask is measured against. */
  border: Inset
  /** Where the replaced content would be painted if nothing clipped it. */
  paint: Inset
  /** Content box narrowed by every clipping ancestor. */
  clip: Inset
  /** Border-box corner radii, `[x, y]` per corner in TL, TR, BR, BL order. */
  radii: [number, number, number, number, number, number, number, number]
  /** The ancestors' opacities multiplied together, and the element's own on top of them. */
  alpha: number
  /** The host's own opacity alone, already folded into {@link alpha}. */
  hostAlpha?: number
}

/** The mask uniforms in device pixels, y measured up from the canvas bottom. */
export interface MaskUniforms {
  /** Border-box centre and half-extents. */
  maskBox: Vec4
  /** Corner x-radii, TL, TR, BR, BL — matching `maskRy`. */
  maskRx: Vec4
  maskRy: Vec4
}

/** A resolved draw: the device-pixel scissor, the border rect and the UV window over the texture. */
export interface DrawBox extends MaskUniforms {
  sx: number
  sy: number
  sw: number
  sh: number
  /** Border box in CSS pixels. */
  rect: { left: number; top: number; width: number; height: number }
  uvOrigin: [number, number]
  uvScale: [number, number]
  alpha: number
}

/** The overlap of two boxes; empty (negative extent) when they do not meet. */
export function intersectBox(a: Inset, b: Inset): Inset {
  return {
    left: Math.max(a.left, b.left), top: Math.max(a.top, b.top),
    right: Math.min(a.right, b.right), bottom: Math.min(a.bottom, b.bottom),
  }
}

/** The border box and corner radii as device-pixel mask uniforms. */
export function maskUniformsOf(geom: ElementGeometry, canvasHeight: number, dpr: number): MaskUniforms {
  const b = geom.border
  const r = geom.radii
  return {
    maskBox: [
      (b.left + b.right) * 0.5 * dpr,
      canvasHeight - (b.top + b.bottom) * 0.5 * dpr,
      (b.right - b.left) * 0.5 * dpr,
      (b.bottom - b.top) * 0.5 * dpr,
    ],
    maskRx: [r[0] * dpr, r[2] * dpr, r[4] * dpr, r[6] * dpr],
    maskRy: [r[1] * dpr, r[3] * dpr, r[5] * dpr, r[7] * dpr],
  }
}

/**
 * One element's CSS-pixel geometry as a scissor rect and the UV window over its texture, for a
 * canvas of `canvasWidth` x `canvasHeight` device pixels.
 *
 * @returns `null` when nothing of the element is left to draw.
 */
export function resolveDrawBox(
  geom: ElementGeometry,
  canvasWidth: number,
  canvasHeight: number,
  dpr: number,
): DrawBox | null {
  const paintW = geom.paint.right - geom.paint.left
  const paintH = geom.paint.bottom - geom.paint.top
  if (paintW <= 0 || paintH <= 0) return null
  const view: Inset = { left: 0, top: 0, right: canvasWidth / dpr, bottom: canvasHeight / dpr }
  const draw = intersectBox(intersectBox(geom.paint, geom.clip), view)
  const drawW = draw.right - draw.left
  const drawH = draw.bottom - draw.top
  if (drawW <= 0 || drawH <= 0) return null

  const sx = Math.round(draw.left * dpr)
  const sy = Math.round(canvasHeight - draw.bottom * dpr)
  const sw = Math.min(canvasWidth - sx, Math.round(drawW * dpr))
  const sh = Math.min(canvasHeight - sy, Math.round(drawH * dpr))
  if (sw <= 0 || sh <= 0) return null

  const b = geom.border
  return {
    sx, sy, sw, sh,
    rect: { left: b.left, top: b.top, width: b.right - b.left, height: b.bottom - b.top },
    uvOrigin: [(draw.left - geom.paint.left) / paintW, (draw.top - geom.paint.top) / paintH],
    uvScale: [drawW / paintW, drawH / paintH],
    alpha: geom.alpha,
    ...maskUniformsOf(geom, canvasHeight, dpr),
  }
}

/**
 * The pointer in an element's own 0..1 space, or its centre while there has been no pointer
 * (`hasPointer === false`): the viewport-origin start value is not a neutral position.
 */
export function computeMousePos(
  mouse: { x: number; y: number },
  rect: { left: number; top: number; width: number; height: number },
  hasPointer?: boolean,
): { x: number; y: number } {
  if (hasPointer === false) return { x: 0.5, y: 0.5 }
  const clamp01 = (v: number): number => Math.min(Math.max(v, 0), 1)
  return {
    x: clamp01((mouse.x - rect.left) / rect.width),
    y: clamp01((mouse.y - rect.top) / rect.height),
  }
}
