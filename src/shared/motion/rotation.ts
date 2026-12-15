import type { ParameterSchema } from '../types.js'
import type { PresetDescriptor, PrimitiveDescriptor, TrackDeclaration, TrackSet, TrackValue } from './descriptors.js'
import {
  DISTANCE_PARAMETERS,
  ENTRANCE_TIMELINES,
  FAR,
  NEAR,
  NONE,
  presetsOf,
  trackFrom,
  trackOut,
  trackTo,
  translate,
} from './entrances.js'

/**
 * Rotation descriptors: the 3D flips, the plain rotations, `swing-in` and the roll pair.
 *
 * The flips write the whole `transform` shorthand, because `perspective()` only gives an element
 * depth on itself as a transform function, never as the `perspective` property. That makes the
 * order of a flip's values load-bearing: `perspective(...)` first, then the axis rotation.
 */

export const ROTATE_PARAMETERS = {
  angle: { type: 'angle', default: '-8deg', cssProperty: '--kui-from-angle' },
  // The pivot: `right-angle` is a web variant that pins the transform box and origin; the
  // keyword itself writes no custom property, so it declares none.
  origin: { type: 'keyword', default: '', keywords: ['right-angle'], cssProperty: '' },
} as const satisfies ParameterSchema

export const ROTATE_DESCRIPTOR: PrimitiveDescriptor = {
  id: 'rotate',
  channels: ['rotate'],
  parameters: ROTATE_PARAMETERS,
  timelines: ENTRANCE_TIMELINES,
}

/** `distance` only: `kui-roll-in`/`-out` write `rotate` and `translate`, never `opacity`. */
export const ROLL_DESCRIPTOR: PrimitiveDescriptor = {
  id: 'roll',
  channels: ['rotate', 'translate'],
  parameters: {
    distance: DISTANCE_PARAMETERS.distance,
    angle: { type: 'angle', default: '-120deg', cssProperty: '--kui-from-angle' },
  },
  timelines: ENTRANCE_TIMELINES,
}

/** `skew` is this catalog's name for "claims the whole `transform` shorthand". */
export const FLIP_DESCRIPTOR: PrimitiveDescriptor = {
  id: 'flip-3d',
  channels: ['skew'],
  parameters: {
    angle: { type: 'angle', default: '90deg', cssProperty: '--kui-from-angle' },
    perspective: { type: 'length', default: '1200px', cssProperty: '--kui-perspective' },
  },
  timelines: ENTRANCE_TIMELINES,
}

const ANGLE: TrackValue = { param: 'angle' }

const flipTransform = (axis: 'rotateX' | 'rotateY'): TrackDeclaration => ({
  property: 'transform',
  values: [
    { fn: 'perspective', arg: { param: 'perspective' } },
    { fn: axis, arg: ANGLE },
  ],
})

const rotate = (angle: TrackValue): TrackDeclaration => ({ property: 'rotate', values: [angle] })

const FLIP_IN_X_TRACK = trackFrom('kui-flip-in-x', [flipTransform('rotateX')])
const FLIP_IN_Y_TRACK = trackFrom('kui-flip-in-y', [flipTransform('rotateY')])
const FLIP_OUT_X_TRACK = trackTo('kui-flip-out-x', [flipTransform('rotateX')])
const FLIP_OUT_Y_TRACK = trackTo('kui-flip-out-y', [flipTransform('rotateY')])
const ROTATE_IN_TRACK = trackFrom('kui-rotate-in', [rotate(ANGLE)])
const ROTATE_OUT_TRACK = trackOut('kui-rotate-out', rotate(ANGLE))
// Starts from its own -15deg rather than the primitive's -8deg default.
const SWING_IN_TRACK = trackFrom('kui-swing-in', [rotate({ param: 'angle', fallback: '-15deg' })])
const ROLL_IN_TRACK = trackFrom('kui-roll-in', [rotate(ANGLE), translate(NEAR, NONE)])
const ROLL_OUT_TRACK = trackTo('kui-roll-out', [rotate(ANGLE), translate(FAR, NONE)])

/** Each primitive's tracks, rendered against that primitive's own parameters and angle default. */
export const ROTATION_TRACK_SETS: readonly TrackSet[] = [
  {
    primitive: FLIP_DESCRIPTOR,
    tracks: [FLIP_IN_X_TRACK, FLIP_IN_Y_TRACK, FLIP_OUT_X_TRACK, FLIP_OUT_Y_TRACK],
  },
  { primitive: ROTATE_DESCRIPTOR, tracks: [ROTATE_IN_TRACK, ROTATE_OUT_TRACK, SWING_IN_TRACK] },
  { primitive: ROLL_DESCRIPTOR, tracks: [ROLL_IN_TRACK, ROLL_OUT_TRACK] },
]

const flip = presetsOf('flip-3d')
const rotated = presetsOf('rotate')
const roll = presetsOf('roll')

export const FLIP_PRESETS: readonly PresetDescriptor[] = [
  flip('flip-in-x', FLIP_IN_X_TRACK, 'entrance'),
  flip('flip-in-y', FLIP_IN_Y_TRACK, 'entrance'),
  flip('flip-out-x', FLIP_OUT_X_TRACK, 'exit'),
  flip('flip-out-y', FLIP_OUT_Y_TRACK, 'exit'),
]

export const ROTATE_PRESETS: readonly PresetDescriptor[] = [
  rotated('rotate-in', ROTATE_IN_TRACK, 'entrance'),
  { ...rotated('rotate-out', ROTATE_OUT_TRACK, 'exit'), channels: ['rotate', 'opacity'] },
  rotated('rotate-in-left', ROTATE_IN_TRACK, 'entrance', { angle: '-45deg' }),
  rotated('rotate-in-right', ROTATE_IN_TRACK, 'entrance', { angle: '45deg' }),
  roll('roll-in', ROLL_IN_TRACK, 'entrance'),
  roll('roll-out', ROLL_OUT_TRACK, 'exit'),
  rotated('swing-in', SWING_IN_TRACK, 'entrance', { angle: '-15deg', ease: 'back-out' }),
]
