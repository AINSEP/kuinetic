import type { ParameterSchema } from '../../types.js'
import type { PresetDescriptor } from '../../motion/descriptors.js'

/**
 * Ring placement and facing: the numbers behind `carousel-3d`, `carousel-orbit` and their
 * siblings. Where a slot sits on the ring, which way it faces, which way the cards travel on
 * screen, and the rows that name the ring. Everything here is a number in and a number out;
 * the measurements (computed transforms, item widths, container size) are inputs, and
 * `preserve-3d`, the DOM and the frame loop stay in the web.
 *
 * The pose functions are the numeric twins of the formulas in `carousel.css`
 * (`--kui-ring-spacing` through the slot `transform`); a test evaluates the stylesheet's own
 * expressions and pins the two together.
 */

/** A slot's own plane points backwards from this many degrees off the camera. */
const QUARTER_TURN_DEG = 90

/** A flat ring is clamped to this half-angle (degrees) so `tan` stays finite. */
const MAX_HALF_SPACING_DEG = 60

/** The camera tilt the stylesheet allows either way, in degrees. */
const MAX_TILT_DEG = 80

/** Below this a projected quantity counts as zero. */
const EPSILON = 1e-10

/**
 * Bring an angle onto `(-180, 180]`, the range where "how far from facing me" is a magnitude.
 * A slot at `+350deg` is 10 degrees from front, not further away than one at `+100deg`.
 *
 * @complexity O(1) time and space.
 */
export function normaliseDegrees(angleDeg: number): number {
  const wrapped = ((angleDeg % 360) + 360) % 360
  return wrapped > 180 ? wrapped - 360 : wrapped
}

/**
 * Whether a slot at this ring angle has its own plane turned away from the camera. `>=` at exactly
 * a quarter turn: an edge-on slot has zero projected width and could only swallow a click aimed at
 * something else, so it counts as back.
 *
 * @param angleDeg - Signed degrees from the camera-facing position, drift included.
 * @complexity O(1) time and space.
 */
export function faceAt(angleDeg: number): 'front' | 'back' {
  return Math.abs(normaliseDegrees(angleDeg)) >= QUARTER_TURN_DEG ? 'back' : 'front'
}

/** The face of a slot on a ring: a flat (`screen`) ring is never turned away. */
export function ringFace(plane: string, place: number, arcDeg: number, count: number): 'front' | 'back' {
  return plane === 'screen' ? 'front' : faceAt(place * (arcDeg / count))
}

/** The face of a cover-flow slot: only the two nearest places are shown. */
export function coverflowFace(place: number): 'front' | 'back' {
  'worklet'
  return Math.abs(place) < 1.5 ? 'front' : 'back'
}

/**
 * Which way a deck's cards travel across the screen as its position grows: `1` when the next card
 * sits to the right of the live one, `-1` when to the left. `null` for a side with no card (a
 * one-card deck) and a tie both answer `1`, the outside ring's long-standing direction.
 *
 * @complexity O(1) time and space.
 */
export function travelSign(liveX: number, nextX: number | null, previousX: number | null): 1 | -1 {
  if (nextX !== null) return nextX < liveX ? -1 : 1
  if (previousX !== null) return previousX > liveX ? -1 : 1
  return 1
}

/**
 * Whether a slot's offset moved further than any real step can: it wrapped round the deck. A step
 * moves every offset by at most half the deck; only a re-numbering from one end to the other moves
 * one by more.
 *
 * @complexity O(1) time and space.
 */
export function offsetWrapped(previous: number, next: number, count: number): boolean {
  return Math.abs(next - previous) > count / 2
}

function clamp(low: number, value: number, high: number): number {
  'worklet'
  return Math.max(low, Math.min(value, high))
}

/** Degrees between neighbours: the spread divided by how many places share it. */
export function ringSpacing(arcDeg: number, count: number): number {
  return arcDeg / Math.max(1, count)
}

/** A slot's angle from the camera: its offset less the ring's drift, times the spacing. */
export function ringAngle(offset: number, drift: number, spacingDeg: number): number {
  'worklet'
  return (offset - drift) * spacingDeg
}

/** The camera's attitude in degrees: the authored tilt negated and clamped to +-80. */
export function ringTilt(tiltDeg: number): number {
  'worklet'
  return clamp(-MAX_TILT_DEG, -tiltDeg, MAX_TILT_DEG)
}

/**
 * The radius at which neighbouring depth-ring cards just touch: the circumradius of a regular
 * polygon whose sides are a card plus its gap. The half-angle is clamped to `[0.5, 60]` degrees so
 * one- and two-card rings space like a triangle.
 */
export function ringWantedRadius(itemWidth: number, gap: number, spacingDeg: number): number {
  const half = clamp(0.5, spacingDeg / 2, MAX_HALF_SPACING_DEG)
  return (itemWidth + gap) / (2 * Math.tan((half * Math.PI) / 180))
}

/** The radius a ring gets: the one it wanted, unless the fit solved for its page is smaller. */
export function ringRadius(wanted: number, fit?: number): number {
  return Math.min(wanted, fit ?? wanted)
}

/** The flat ring's radius where neighbours just touch: the chord rule, half-angle capped at 90. */
export function orbitWantedRadius(itemWidth: number, gap: number, arcDeg: number, count: number): number {
  const half = clamp(0.5, ringSpacing(arcDeg, count) / 2, QUARTER_TURN_DEG)
  return (itemWidth + gap) / (2 * Math.sin((half * Math.PI) / 180))
}

/** A flat slot's radius, clamped into the square the host actually got (`50cqi`). */
export function orbitRadius(wanted: number, extent: number, containerInline: number): number {
  return Math.max(0, Math.min(wanted, containerInline / 2 - extent / 2))
}

/** A depth slot's transform functions, in order: tilt, turn to the place, push out (`inside` pulls in). */
export interface DepthPose {
  rotateX: number
  rotateY: number
  translateZ: number
  /** The `facing:camera` counter-rotation, `null` otherwise. */
  billboard: { rotateY: number; rotateX: number } | null
}

export function depthPose(tiltDeg: number, angleDeg: number, radius: number, mode: { inside: boolean; camera: boolean }): DepthPose {
  'worklet'
  const rotateX = ringTilt(tiltDeg)
  return {
    rotateX,
    rotateY: angleDeg,
    translateZ: mode.inside ? -radius : radius,
    billboard: mode.camera ? { rotateY: -angleDeg, rotateX: -rotateX } : null,
  }
}

/** A flat slot's transform functions: rotate to the place, push up the radius, then turn in place. */
export interface OrbitPose {
  rotate: number
  translateY: number
  /** `0` radial, `180` inward, `-angle` camera. */
  rotateAfter: number
}

export function orbitPose(angleDeg: number, radius: number, facing: string): OrbitPose {
  'worklet'
  const after: Record<string, number> = { inward: 180, camera: -angleDeg }
  return { rotate: angleDeg, translateY: -radius, rotateAfter: after[facing] ?? 0 }
}

/** A 3x3 linear part, row-major. */
export type Matrix3 = readonly number[]

export const IDENTITY_MATRIX: Matrix3 = [1, 0, 0, 0, 1, 0, 0, 0, 1]

/** The linear part of a resolved `matrix()`/`matrix3d()` string; anything else is the identity. */
export function linearOf(value: string): Matrix3 {
  const v = value.slice(value.indexOf('(') + 1, -1).split(',').map(Number)
  if (value.startsWith('matrix3d(')) return [0, 4, 8, 1, 5, 9, 2, 6, 10].map(i => v[i]!)
  if (value.startsWith('matrix(')) return [v[0]!, v[2]!, 0, v[1]!, v[3]!, 0, 0, 0, 1]
  return IDENTITY_MATRIX
}

/** `a * b` for two 3x3 matrices. */
export function multiply3(a: Matrix3, b: Matrix3): number[] {
  return Array.from({ length: 9 }, (_, i) => {
    const row = i - (i % 3)
    const col = i % 3
    return a[row]! * b[col]! + a[row + 1]! * b[col + 3]! + a[row + 2]! * b[col + 6]!
  })
}

/** Whether a composed ancestor transform differs from the identity at all. */
export function isTurned(m: Matrix3): boolean {
  return m.some((value, i) => Math.abs(value - IDENTITY_MATRIX[i]!) > EPSILON)
}

/** Whether a slot at `angleRad` on a depth ring faces the camera, through the ancestors' `m`. */
export function ringFacesCamera(m: Matrix3, tiltRad: number, angleRad: number): boolean {
  'worklet'
  const c = Math.cos(tiltRad)
  const s = Math.sin(tiltRad)
  return m[6]! * Math.sin(angleRad) + (c * m[8]! - s * m[7]!) * Math.cos(angleRad) > EPSILON
}

/** Whether a sphere slot with this unit normal faces the camera through `m`. */
export function sphereFacesCamera(m: Matrix3, normal: readonly [number, number, number]): boolean {
  'worklet'
  return m[6]! * normal[0] + m[7]! * normal[1] + m[8]! * normal[2] > EPSILON
}

/** How the ring's pole projects across the screen, or `undefined` when it points at the viewer. */
export function ringPole(m: Matrix3, tiltRad: number): number | undefined {
  const c = Math.cos(tiltRad)
  const s = Math.sin(tiltRad)
  const pole = (c * m[8]! - s * m[7]!) * m[0]! - (c * m[2]! - s * m[1]!) * m[6]!
  return Math.abs(pole) < EPSILON ? undefined : pole
}

/** The screen travel sign from a pole, the arc, the inside flip and the finished picture's x scale. */
export function ringTravelSign(pole: number, arcDeg: number, inside: boolean, pictureX: number): 1 | -1 {
  const flip = inside ? -1 : 1
  return pole * arcDeg * flip * pictureX < 0 ? -1 : 1
}

/** The ring's own parameters, layered over the shared deck ones. */
export const RING_OWN_PARAMETERS = {
  copies: { type: 'number', default: '1', cssProperty: '--kui-copies', integer: true, finite: true, minimum: 1 },
  shape: { type: 'keyword', default: 'ring', keywords: ['ring', 'helix', 'sphere', 'coverflow', 'curve'], cssProperty: '--kui-ring-shape' },
  'drag-axis': { type: 'keyword', default: 'x', keywords: ['x', 'both'], cssProperty: '--kui-drag-axis' },
  /** `y` turns about a vertical pole; `x` turns an outward ring or helix about a horizontal one. */
  axis: { type: 'keyword', default: 'y', keywords: ['y', 'x'], cssProperty: '--kui-ring-axis' },
  rise: { type: 'length', default: '32px', cssProperty: '--kui-helix-rise' },
  /** A real angle; positive tilts the camera up and over the ring, the opposite sign of the `rotateX()` it compiles to. */
  tilt: { type: 'angle', default: '0deg', cssProperty: '--kui-tilt' },
  /** How far the ring spreads: `360deg` is a full ring, less is a slice. */
  arc: { type: 'angle', default: '360deg', cssProperty: '--kui-arc' },
  /** Empty means derived from the content (`ringWantedRadius`); an authored radius is a ceiling the fit may pull in. */
  radius: { type: 'length', default: '', cssProperty: '--kui-radius' },
  gap: { type: 'length', default: '24px', cssProperty: '--kui-gap' },
  perspective: { type: 'length', default: '1600px', cssProperty: '--kui-perspective' },
  /** `radial` faces outward along the radius, `camera` stays square to the viewer, `inward` needs the screen plane. */
  facing: { type: 'keyword', default: 'radial', cssProperty: '--kui-facing', keywords: ['radial', 'camera', 'inward'] },
  /** `depth` turns about a vertical pole; `screen` is a clock face. */
  plane: { type: 'keyword', default: 'depth', cssProperty: '--kui-ring-plane', keywords: ['depth', 'screen'] },
} as const satisfies ParameterSchema

/** A ring preset row: every ring name is cloaked, idle and keeps its own subtree. */
export interface RingPresetDescriptor extends PresetDescriptor {
  readonly params: Readonly<Record<string, string>>
  readonly requiresOwnSubtree: true
  readonly phase: 'idle'
  readonly cloak: true
}

const ring = (name: string, params: Record<string, string>): RingPresetDescriptor => ({
  name,
  primitive: 'spatial-ring',
  params,
  requiresOwnSubtree: true,
  phase: 'idle',
  cloak: true,
})

/** The ring names in catalog order. */
export const RING_PRESET_DESCRIPTORS: readonly RingPresetDescriptor[] = [
  ring('carousel-3d', { tilt: '12deg' }),
  ring('carousel-3d-high', { tilt: '30deg', perspective: '1200px' }),
  ring('carousel-3d-low', { tilt: '-18deg', perspective: '1800px' }),
  ring('carousel-3d-inside', { arc: '120deg', facing: 'camera', perspective: '900px' }),
  ring('carousel-orbit', { plane: 'screen', facing: 'camera' }),
]
