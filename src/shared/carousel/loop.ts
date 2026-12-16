/**
 * Carousel loop arithmetic: from the widths and offsets a host measured, the row's centres, cycle
 * and stride; where a place falls in pixels; which cards recycle to the other end; and whether the
 * measured row can loop at all. The host measures, copies and styles.
 */
import { wrapPlace } from './place.js'

export interface RowGeometry {
  /** Each slide's start along the inline axis, mirrored for RTL so it always grows with the place. */
  lefts: number[]
  centres: number[]
  /** Length of one full turn: first start to last end, plus the gap that closes the loop. */
  cycleLength: number
  widest: number
  /** The longest step between neighbouring centres, the seam's included. */
  stride: number
}

/**
 * Turn measured `offsetLeft`s and widths into the row's geometry. `direction` is `-1` for RTL, which
 * mirrors every left across the inline axis. `loneGap` is asked only when fewer than two slides leave
 * the gap unmeasurable.
 *
 * @complexity O(n) time and space in slide count.
 */
export function rowGeometry(
  offsetLefts: readonly number[],
  widths: readonly number[],
  direction: 1 | -1,
  loneGap: () => number,
): RowGeometry {
  const lefts = offsetLefts.map((left, i) => direction === 1 ? left : -left - widths[i]!)
  const centres = lefts.map((left, index) => left + widths[index]! / 2)
  const gap = lefts.length > 1 ? lefts[1]! - lefts[0]! - widths[0]! : loneGap()
  const cycleLength = lefts.length ? lefts.at(-1)! + widths.at(-1)! - lefts[0]! + gap : 0
  const stride = Math.max(...centres.map((centre, index) => (centres[index + 1] ?? centres[0]! + cycleLength) - centre))
  return { lefts, centres, cycleLength, widest: Math.max(...widths), stride }
}

/** The part of a row's geometry that maps places to pixels. */
export interface RowTrack {
  centres: readonly number[]
  cycleLength: number
}

/** The pixel centre at a wrapped, possibly fractional place; `0` for an empty or zero-length row. */
export function pixelAt({ centres, cycleLength }: RowTrack, place: number): number {
  if (!centres.length || cycleLength <= 0) return 0
  const index = Math.floor(place)
  const start = centres[index]!
  const end = centres[index + 1] ?? centres[0]! + cycleLength
  return start + (end - start) * (place - index)
}

/** The cycle length the copies must reach: a line fades halfway round, a flat row needs its longest jump. */
export function coverageRequired(row: { line: boolean; viewportWidth: number; widest: number; stride: number; cycleLength: number }): number {
  const { line, viewportWidth, widest, stride, cycleLength } = row
  const covered = viewportWidth + widest
  return line ? 2 * (covered + stride) : covered + Math.max(stride, cycleLength / 2)
}

/** Whether a flat row's cards cover the viewport, a recycled card's width and one animated step. */
export function loopCovers(visualCycle: number, widest: number, stride: number, viewportWidth: number): boolean {
  return visualCycle - widest - stride >= viewportWidth
}

/**
 * The pixel a row heads for at a continuous place. With copies the place's whole turns carry on;
 * without, the turn nearest the current pixel is taken so the row never travels the long way.
 */
export function rowTarget(position: number, track: RowTrack, pixelPosition: number, copied: boolean): number {
  const { centres, cycleLength } = track
  const target = pixelAt(track, wrapPlace(position, centres.length))
  const turns = copied ? Math.floor(position / centres.length) : Math.round((pixelPosition - target) / cycleLength)
  return cycleLength > 0 ? target + turns * cycleLength : 0
}

/** The pixel to jump the whole row to first when a move exceeds what the cards can cover, else `undefined`. */
export function travelStart(nextPixel: number, shown: number, travelLimit: number): number | undefined {
  if (Math.abs(nextPixel - shown) <= travelLimit) return undefined
  return nextPixel - Math.sign(nextPixel - shown) * travelLimit
}

/** The farthest an animated move may run: half a line cycle, or what is left past the viewport and a card. */
export function travelLimit(line: boolean, visualCycle: number, viewportWidth: number, widest: number): number {
  return line ? visualCycle / 2 : visualCycle - viewportWidth - widest
}

export interface RecycleInput {
  centre: number
  /** The whole cycle the visuals (slides and copies) span. */
  cycle: number
  nextPixel: number
  /** Where the row is on screen now, which a transition leaves behind `nextPixel`. */
  shown: number
  /** How far from `shown` a card still counts as on screen. */
  reach: number
  looping: boolean
  instant: boolean
  /** The shift the card holds now, if it has one. */
  previous: number | undefined
}

/**
 * The cycle shift a card should take, or `undefined` to leave it where it is. Midpoint recycling
 * leaves room on both sides of an animated move, and a card still on screen is never recycled
 * (instant relayouts excepted), so a visible card cannot jump.
 *
 * @complexity O(1) time and space.
 */
export function recycleShift(input: RecycleInput): number | undefined {
  'worklet'
  const { centre, cycle, nextPixel, shown, reach, looping, instant, previous } = input
  const midpoint = instant ? nextPixel : (nextPixel + shown) / 2
  const shift = (looping ? Math.floor((midpoint - centre + cycle / 2) / cycle) : 0) * cycle
  if (previous === shift) return undefined
  const wasVisible = previous !== undefined && previous % cycle === 0 && Math.abs(centre + previous - shown) <= reach
  return !instant && looping && wasVisible ? undefined : shift
}

/**
 * The continuous place a drag of `dx` pixels from `from` reaches on a looping row, walking the
 * measured centres (so mixed widths cost more or less pointer travel per place). `inlineSign` is `-1`
 * for RTL.
 *
 * @complexity O(n) time in slide count, O(1) space.
 */
export function rowPositionAt(from: number, dx: number, inlineSign: 1 | -1, track: RowTrack): number {
  const { centres, cycleLength } = track
  const count = centres.length
  const pixel = pixelAt(track, wrapPlace(from, count)) - inlineSign * dx
  const turns = Math.floor((pixel - centres[0]!) / cycleLength)
  const local = pixel - turns * cycleLength
  let index = 0
  while (index < count - 1 && local >= centres[index + 1]!) index++
  const end = centres[index + 1] ?? centres[0]! + cycleLength
  const fraction = (local - centres[index]!) / (end - centres[index]!)
  return (Math.floor(from / count) + turns) * count + index + fraction
}
