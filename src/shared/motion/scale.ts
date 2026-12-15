import type { ParameterSchema } from '../types.js'
import type { PresetDescriptor, PrimitiveDescriptor, TrackSet } from './descriptors.js'
import {
  DISTANCE_PARAMETERS,
  ENTRANCE_TIMELINES,
  FAR,
  IN_DOWN_TRACK,
  IN_UP_TRACK,
  NEAR,
  NONE,
  presetsOf,
  trackFrom,
  trackOut,
  translate,
} from './entrances.js'

/**
 * Scale descriptors: the zoom and pop pairs, the two `zoom-in-*` travel variants, and the
 * character presets (`bounce-in`, `bounce-in-*`, `back-in-*`), which are existing tracks played
 * with a different easing and distance.
 */

export const SCALE_PARAMETERS = {
  scale: { type: 'number', default: '0.92', cssProperty: '--kui-from-scale' },
} as const satisfies ParameterSchema

export const SCALE_DESCRIPTOR: PrimitiveDescriptor = {
  id: 'scale',
  channels: ['scale'],
  parameters: SCALE_PARAMETERS,
  timelines: ENTRANCE_TIMELINES,
}

/**
 * Separate from `scale` because it claims translate as well and so composes differently.
 * `distance` only, not the whole shared object: these tracks never read `--kui-from-opacity`, so
 * exposing `opacity:` would be an apparently valid, silently inert parameter.
 */
export const SCALE_MOVE_DESCRIPTOR: PrimitiveDescriptor = {
  id: 'scale-move',
  channels: ['scale', 'translate'],
  parameters: { distance: DISTANCE_PARAMETERS.distance, scale: SCALE_PARAMETERS.scale },
  timelines: ENTRANCE_TIMELINES,
}

export const FADE_ZOOM_DESCRIPTOR: PrimitiveDescriptor = {
  id: 'fade-zoom',
  channels: ['opacity', 'translate', 'scale'],
  parameters: { ...DISTANCE_PARAMETERS, ...SCALE_PARAMETERS },
  timelines: ENTRANCE_TIMELINES,
}

const SCALE_FROM = { property: 'scale', values: [{ param: 'scale' }] }
const FADE_ZOOM_RISE_TRACK = trackFrom('kui-fade-zoom-rise', [
  { property: 'opacity', values: [{ param: 'opacity' }] },
  translate(NONE, FAR),
  SCALE_FROM,
])

/** Grows in from `scale`. The resting end stays implicit. */
const ZOOM_IN_TRACK = trackFrom('kui-zoom-in', [SCALE_FROM])
const ZOOM_OUT_TRACK = trackOut('kui-zoom-out', SCALE_FROM)
const ZOOM_IN_UP_TRACK = trackFrom('kui-zoom-in-up', [SCALE_FROM, translate(NONE, FAR)])
const ZOOM_IN_DOWN_TRACK = trackFrom('kui-zoom-in-down', [SCALE_FROM, translate(NONE, NEAR)])

/** Scale tracks, each rendered against its own primitive's parameters. */
export const SCALE_TRACK_SETS: readonly TrackSet[] = [
  { primitive: SCALE_DESCRIPTOR, tracks: [ZOOM_IN_TRACK, ZOOM_OUT_TRACK] },
  { primitive: SCALE_MOVE_DESCRIPTOR, tracks: [ZOOM_IN_UP_TRACK, ZOOM_IN_DOWN_TRACK] },
  { primitive: FADE_ZOOM_DESCRIPTOR, tracks: [FADE_ZOOM_RISE_TRACK] },
]

const scale = presetsOf('scale')
const scaleMove = presetsOf('scale-move')
const reveal = presetsOf('reveal')

export const FADE_ZOOM_RISE = presetsOf(FADE_ZOOM_DESCRIPTOR.id)('fade-zoom-rise', FADE_ZOOM_RISE_TRACK, 'entrance')

/** An alias: the same track as `zoom-in`, with its own start scale and easing. */
const POP_IN = scale('pop-in', ZOOM_IN_TRACK, 'entrance', { scale: '0.6', ease: 'back-out' })

export const ZOOM_PRESETS: readonly PresetDescriptor[] = [
  scale('zoom-in', ZOOM_IN_TRACK, 'entrance'),
  { ...scale('zoom-out', ZOOM_OUT_TRACK, 'exit'), channels: ['scale', 'opacity'] },
  POP_IN,
  { ...scale('pop-out', ZOOM_OUT_TRACK, 'exit', { scale: '0.6', ease: 'back-in' }), channels: ['scale', 'opacity'] },
  scaleMove('zoom-in-up', ZOOM_IN_UP_TRACK, 'entrance'),
  scaleMove('zoom-in-down', ZOOM_IN_DOWN_TRACK, 'entrance'),
]

/**
 * Character variants: identical keyframes, different easing. Zero extra CSS.
 *
 * `bounce-in` used to differ from `pop-in` only in `scale` (0.3 vs 0.6) — both rode the same
 * `back-out` cubic-bezier, which overshoots once and settles, i.e. a pop, not a bounce. `bounce`
 * is `--kui-ease-bounce` in base.css: a `linear()` easing that crosses back over 1 twice with
 * shrinking amplitude — overshoot, undershoot, a smaller overshoot, a smaller undershoot, settle —
 * which is what a dropped ball actually looks like. `--kui-ease-spring` next to it in base.css was
 * the first thing tried here; it turned out to be one overshoot with an eased approach, not a
 * multi-peak bounce, so this got its own token instead of misusing that one.
 */
export const CHARACTER_PRESETS: readonly PresetDescriptor[] = [
  scale('bounce-in', ZOOM_IN_TRACK, 'entrance', { scale: '0.3', ease: 'bounce' }),
  reveal('bounce-in-up', IN_UP_TRACK, 'entrance', { distance: '60px', ease: 'back-out' }),
  reveal('bounce-in-down', IN_DOWN_TRACK, 'entrance', { distance: '60px', ease: 'back-out' }),
  reveal('back-in-up', IN_UP_TRACK, 'entrance', { distance: '120px', ease: 'expo-out' }),
  reveal('back-in-down', IN_DOWN_TRACK, 'entrance', { distance: '120px', ease: 'expo-out' }),
]
