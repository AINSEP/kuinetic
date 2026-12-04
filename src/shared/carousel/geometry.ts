/**
 * Deck geometry: the interpolation along a column of card centres, the line shape's loop bounds,
 * and the matrix algebra the glide uses to re-express a card's pose under a new camera. All over
 * plain numbers and strings read from the host's computed style; measuring, writing styles,
 * timers and animations stay in the web.
 */

/** Far enough that no card ever fades: a line too short to loop never recycles. */
const NO_END = 1e6

/**
 * The pixel a fractional place sits at along a column: a straight interpolation between the two
 * nearest centres, with the place clamped onto the column. `0` when there is no span to speak of.
 *
 * @complexity O(1) time and space.
 */
export function pixelOf(centres: readonly number[], place: number): number {
  const last = centres.length - 1
  if (last < 1) return 0
  const at = Math.max(0, Math.min(place, last))
  const index = Math.min(Math.floor(at), last - 1)
  return centres[index]! + (centres[index + 1]! - centres[index]!) * (at - index)
}

/**
 * The inverse of {@link pixelOf}: the fractional place a pixel falls on, clamped onto the column.
 *
 * @complexity O(n) time in centres; O(1) space.
 */
export function placeOf(centres: readonly number[], pixel: number): number {
  const last = centres.length - 1
  if (last < 1) return 0
  let index = 0
  while (index < last - 1 && pixel >= centres[index + 1]!) index++
  const span = Math.max(1, centres[index + 1]! - centres[index]!)
  return Math.max(0, Math.min(index + (pixel - centres[index]!) / span, last))
}

/**
 * Where each card's centre sits down a column, from the cards' heights and the row gap.
 *
 * @complexity O(n) time and space.
 */
export function columnCentres(heights: readonly number[], gap: number): number[] {
  let y = 0
  return heights.map((height, i) => {
    if (i > 0) y += (heights[i - 1]! + height) / 2 + gap
    return y
  })
}

/** What `shape:line` is measured as, in pixels. */
export interface LineInput {
  stride: number
  cycle: number
  width: number
  height: number
  /** The authored `perspective`, `rise` and `depth` lengths, already resolved to pixels. */
  perspective: number
  rise: number
  depth: number
}

/** The line shape's published ratios and bounds; lengths are pixels, ratios are per stride. */
export interface LineBounds {
  riseRatio: number
  depthRatio: number
  low: number
  high: number
  fade: number
  height: number
  /** How far from centre a card can still paint. */
  end: number
  /** False when the line is too short to loop. */
  loops: boolean
}

/**
 * The line shape's loop bounds. A line too short to loop gets bounds no card ever reaches.
 *
 * @complexity O(1) time and space.
 */
export function lineBounds(input: LineInput): LineBounds {
  const stride = Math.max(1, input.stride)
  const perspective = Math.max(1, input.perspective)
  const rise = input.rise / stride
  const depth = input.depth / stride
  // Recycling happens half a cycle away, and one animated step can carry a card a stride towards it.
  const end = input.cycle / 2 - stride
  const loops = end >= 2 * stride
  // Doubled in size here: past it a card fades rather than reach the camera.
  const near = Math.min(end, perspective / (2 * Math.abs(depth)))
  const low = depth >= 0 ? -near : -end
  const high = depth >= 0 ? end : near
  return {
    riseRatio: rise,
    depthRatio: depth,
    low: loops ? low : -NO_END,
    high: loops ? high : NO_END,
    fade: Math.max(1, Math.min(stride, near)),
    height: input.height + input.width * Math.abs(rise),
    end,
    loops,
  }
}

/** A 4x4 matrix in column order, as `matrix3d()` spells it. */
export type Matrix = readonly number[]

export const IDENTITY: Matrix = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]

function multiply(a: Matrix, b: Matrix): Matrix {
  return Array.from({ length: 16 }, (_, i) => {
    const column = i >> 2
    const row = i & 3
    return a[row]! * b[column * 4]! + a[row + 4]! * b[column * 4 + 1]! +
      a[row + 8]! * b[column * 4 + 2]! + a[row + 12]! * b[column * 4 + 3]!
  })
}

/** Matrices multiplied left to right, as CSS lists transforms. */
export const compose = (...matrices: Matrix[]): Matrix => matrices.reduce(multiply, IDENTITY)

export const translation = (x: number, y: number, z = 0): Matrix => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1]

export const scaling = (x: number, y: number): Matrix => [x, 0, 0, 0, 0, y, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]

/** `perspective(d)`. Its inverse is `lens(-d)`. */
export const lens = (distance: number): Matrix => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, -1 / distance, 0, 0, 0, 1]

/** A matrix as the `transform` value that paints it. */
export const asTransform = (matrix: Matrix): string => `matrix3d(${matrix.join(',')})`

/**
 * A computed `transform` as a matrix: the browser only ever resolves one to these three spellings.
 *
 * @complexity O(1) time and space.
 */
export function matrixOf(value: string): Matrix {
  const numbers = value.slice(value.indexOf('(') + 1, -1).split(',').map(Number)
  if (value.startsWith('matrix3d(')) return numbers
  if (!value.startsWith('matrix(')) return IDENTITY
  const [a, b, c, d, e, f] = numbers as [number, number, number, number, number, number]
  return [a, b, 0, 0, c, d, 0, 0, 0, 0, 1, 0, e, f, 0, 1]
}

/** Computed `<x> <y> [<z>]` lengths or numbers, with anything missing as 0. */
export function lengths(value: string): [number, number, number] {
  const [x, y, z] = value.split(' ').map(parseFloat)
  return [x || 0, y || 0, z || 0]
}

/** Computed `scale`: `none`, one number, or per-axis numbers. */
export function scaleOf(value: string): [number, number] {
  const [x, y] = value.split(' ').map(Number)
  return x ? [x, y ?? x] : [1, 1]
}

/** What the host applies around its cards, and the undoing of it. */
export interface Camera { forward: Matrix; inverse: Matrix }

/** The host's measured camera: its page position, pivots, `scale` and `perspective`. */
export interface CameraInput {
  left: number
  top: number
  pivotX: number
  pivotY: number
  originX: number
  originY: number
  scaleX: number
  scaleY: number
  /** `perspective` in pixels; not positive means none. */
  distance: number
}

/**
 * The host's `scale` and `perspective`, both inverted analytically rather than by a general matrix
 * inverse: each factor has an exact one.
 *
 * @complexity O(1) time and space.
 */
export function cameraOf(input: CameraInput): Camera {
  const { left, top, distance } = input
  const toPivot = translation(left + input.pivotX, top + input.pivotY)
  const fromPivot = translation(-left - input.pivotX, -top - input.pivotY)
  const toOrigin = translation(left + input.originX, top + input.originY)
  const fromOrigin = translation(-left - input.originX, -top - input.originY)
  return {
    forward: compose(toPivot, scaling(input.scaleX, input.scaleY), fromPivot,
      toOrigin, distance > 0 ? lens(distance) : IDENTITY, fromOrigin),
    inverse: compose(toOrigin, distance > 0 ? lens(-distance) : IDENTITY, fromOrigin,
      toPivot, scaling(1 / input.scaleX, 1 / input.scaleY), fromPivot),
  }
}

/** Sub-pixel and rounding differences are not a move, and animating them costs a compositor layer. */
export function samePlace(a: Matrix, b: Matrix): boolean {
  return a.every((value, i) => Math.abs(value - b[i]!) < (i >= 12 && i < 15 ? 0.5 : 0.001))
}
