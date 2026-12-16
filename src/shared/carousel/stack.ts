/**
 * Stack poses: where a card sits in a depth stack, as numbers. These are the numeric twins of the
 * formulas in `carousel.css` (`--kui-stack-place` through `z-index`); a test pins the two together,
 * so a native host paints what the web stylesheet paints.
 */
import { wrapPlace } from './place.js'

export type StackFace = 'front' | 'back'

/**
 * A circular offset re-read as a place in the stack: `0` in front, `1…N-2` behind, `-1` just left.
 * The twin of `mod(offset + 1, N) - 1`.
 *
 * @complexity O(1) time and space.
 */
export function stackPlace(offset: number, count: number): number {
  'worklet'
  return wrapPlace(offset + 1, count) - 1
}

/**
 * Whether a slot at this stack place is showing: past the half place in front where a leaver has
 * gone, and short of the one place past `depth` where the back fades out.
 *
 * @complexity O(1) time and space.
 */
export function stackFace(offset: number, drift: number, count: number, depth: number): StackFace {
  'worklet'
  const ahead = stackPlace(offset, count) - drift
  return ahead > -0.5 && ahead < depth + 1 ? 'front' : 'back'
}

/** The stack's authored numbers, defaulting to the stylesheet's fallbacks. Lengths are pixels, angles degrees. */
export interface StackStyle {
  shift?: number
  rise?: number
  shrink?: number
  blur?: number
  fade?: number
  depth?: number
  /** Distance a leaver travels; defaults to `-shift`, as the stylesheet does. */
  leaveX?: number
  leaveRotate?: number
  leaveFade?: number
  restRotate?: number
  /** `-1` for `leave:swipe`, else `1`. */
  swipeSign?: number
}

export interface StackPose {
  x: number
  y: number
  scale: number
  /** Degrees. */
  rotate: number
  /** Pixels. */
  blur: number
  opacity: number
  /** Paint order: front on top, the leaver above even that. */
  zIndex: number
  place: number
}

/** The stylesheet's fallbacks for every authored number except `leaveX`, which follows `shift`. */
const STACK_DEFAULTS = {
  shift: 48, rise: 36, shrink: 0.08, blur: 2, fade: 0.2, depth: 3, leaveRotate: 0, leaveFade: 2, restRotate: 0, swipeSign: 1,
}

/**
 * The pose of one card. `place` is the continuous stack place (`stackPlace(offset) - drift`);
 * `card` is `mod(offset + step, count)`, which only seeds the resting rotation's three-way cycle.
 *
 * @complexity O(1) time and space.
 */
export function stackPose(place: number, card: number, style: StackStyle = {}): StackPose {
  'worklet'
  const { shift, rise, shrink, blur, fade, depth, leaveRotate, leaveFade, restRotate, swipeSign, leaveX = -shift } = { ...STACK_DEFAULTS, ...style }
  const behind = Math.max(0, place)
  const gone = Math.max(0, -place)
  return {
    x: behind * shift + gone * swipeSign * leaveX + 0,
    y: -place * rise + 0,
    scale: Math.max(0.05, 1 - place * shrink),
    rotate: (wrapPlace(card, 3) - 1) * restRotate + gone * swipeSign * leaveRotate + 0,
    blur: behind * blur,
    opacity: Math.min(1, Math.max(0, Math.min(1 - behind * fade, depth + 1 - place, 1 - leaveFade * gone))),
    zIndex: Math.round(100 - place * 10),
    place,
  }
}
