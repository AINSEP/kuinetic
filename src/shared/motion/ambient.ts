import type { ParameterSchema } from '../types.js'
import type {
  PresetDescriptor,
  PrimitiveDescriptor,
  TrackDeclaration,
  TrackDescriptor,
  TrackSet,
  TrackValue,
} from './descriptors.js'
import {
  AMBIENT_FLOAT_DESCRIPTOR,
  AMBIENT_TINT_DESCRIPTOR,
  BOB,
  FLOAT,
  ORBIT,
  WAVE_BLOB,
  loop,
} from './loops.js'

/**
 * The rest of the ambient catalog: the gradient washes, the two ring borders, the patterns that
 * pan, `floating-shapes` and `glow-pulse`. Each plays forever like the four loops in `loops.ts`
 * and reuses their models: `ambient-tint` for single-colour washes, `ambient-float` for the
 * `translate` drift.
 *
 * Not described here, on purpose: the pre-JS cloak animation and the commented-out
 * `kui-noise-overlay` block stay hand-written in `ambient.css`.
 */

/** Two colour slots (`from:`/`to:`) on the colour-wash and ring primitives; `ambient-tint` has one. */
export const AMBIENT_DRIFT_PARAMETERS = {
  duration: { type: 'time', default: '10s', cssProperty: '--kui-duration' },
  ease: { type: 'easing', default: 'ease-in-out', cssProperty: '--kui-ease' },
  from: { type: 'color', default: '', cssProperty: '--kui-ambient-c1' },
  to: { type: 'color', default: '', cssProperty: '--kui-ambient-c2' },
} as const satisfies ParameterSchema

export const AMBIENT_PULSE_PARAMETERS = {
  duration: { type: 'time', default: '2.2s', cssProperty: '--kui-duration' },
  ease: { type: 'easing', default: 'ease-in-out', cssProperty: '--kui-ease' },
  scale: { type: 'number', default: '1.15', cssProperty: '--kui-pulse-scale', finite: true, minimum: 1 },
} as const satisfies ParameterSchema

export const AMBIENT_GRADIENT_DESCRIPTOR: PrimitiveDescriptor = {
  id: 'ambient-gradient',
  channels: ['background'],
  parameters: AMBIENT_DRIFT_PARAMETERS,
}

/** The host positions the overlay and animates its inherited gradient position. */
export const AMBIENT_GRADIENT_RING_DESCRIPTOR: PrimitiveDescriptor = {
  id: 'ambient-gradient-ring',
  channels: ['pseudo-before', 'position'],
  parameters: AMBIENT_DRIFT_PARAMETERS,
}

export const AMBIENT_PULSE_DESCRIPTOR: PrimitiveDescriptor = {
  id: 'ambient-pulse',
  channels: ['scale', 'opacity'],
  parameters: AMBIENT_PULSE_PARAMETERS,
}

const declare = (property: string, value: string): TrackDeclaration => ({ property, values: [{ literal: value }] })
const position = (value: string): TrackDeclaration => declare('background-position', value)

/** Home at both ends and one waypoint at the midpoint: `background-position` is the only mover. */
const drift = (id: string, home: string, middle: string): TrackDescriptor => ({
  id,
  stops: [
    { at: [0, 100], declarations: [position(home)] },
    { at: 50, declarations: [position(middle)] },
  ],
})

/** A single pan from one background position to another. */
const pan = (id: string, from: string, to: string): TrackDescriptor => ({
  id,
  stops: [
    { at: 'from', declarations: [position(from)] },
    { at: 'to', declarations: [position(to)] },
  ],
})

export const GRADIENT_MESH_TRACK = drift('kui-gradient-mesh', '0% 0%, 100% 0%, 50% 100%', '25% 35%, 75% 30%, 35% 70%')
export const AURORA_TRACK = drift('kui-aurora', '0% 50%, 100% 50%, 50% 0%', '60% 30%, 40% 70%, 55% 60%')
export const SPOTLIGHT_FOLLOW_TRACK: TrackDescriptor = {
  id: 'kui-spotlight-follow',
  stops: [
    { at: [0, 100], declarations: [position('10% 15%')] },
    { at: 25, declarations: [position('85% 20%')] },
    { at: 50, declarations: [position('80% 80%')] },
    { at: 75, declarations: [position('15% 75%')] },
  ],
}
/** Both rings slide the strip by its own width, so the loop closes on the repeated first colour. */
const ringPan = (id: string): TrackDescriptor => ({
  id,
  stops: [
    { at: 'from', declarations: [declare('--kui-gradient-border-position', '0%')] },
    { at: 'to', declarations: [declare('--kui-gradient-border-position', '300%')] },
  ],
})
export const GRADIENT_ROTATE_BORDER_TRACK = ringPan('kui-gradient-rotate-border')
export const GRADIENT_BORDER_TRACK = ringPan('kui-gradient-border')
export const SCANLINE_TRACK = pan('kui-scanline', '0 -120%', '0 120%')
/** Each pan travels whole tiles (22px, 26px, and per-layer multiples of the starfield tiles). */
export const DOT_GRID_DRIFT_TRACK = pan('kui-dot-grid-drift', '0 0', '22px 22px')
export const LINE_GRID_DRIFT_TRACK = pan('kui-line-grid-drift', '0 0, 0 0', '0 26px, 26px 0')
export const STARFIELD_TRACK = pan(
  'kui-starfield',
  '0 0, 0 0, 0 0, 0 0, 0 0, 0 0, 0 0',
  '170px 170px, 380px 380px, 210px 210px, 230px 230px, 250px 250px, 540px 540px, 290px 290px',
)

/** `distance` (10px where this track rests) scaled by `scale` when given, mirrored when `negate`. */
const reach = (scale?: number, negate?: boolean): TrackValue => ({
  param: 'distance',
  fallback: '10px',
  ...(scale === undefined ? {} : { scale }),
  ...(negate ? { negate } : {}),
})

const shape = (x: TrackValue, y: TrackValue): TrackDeclaration => ({ property: 'translate', values: [x, y] })

/** Out and up by a fraction of `distance` at a third, back and down at two thirds, then home. */
export const FLOATING_SHAPES_TRACK: TrackDescriptor = {
  id: 'kui-floating-shapes',
  stops: [
    { at: [0, 100], declarations: [declare('translate', '0 0')] },
    { at: 33, declarations: [shape(reach(0.6), reach(undefined, true))] },
    { at: 66, declarations: [shape(reach(-0.6), reach(-0.4))] },
  ],
}

/** Breathes from rest to `scale` at the midpoint, brightening as it swells. */
export const GLOW_PULSE_TRACK: TrackDescriptor = {
  id: 'kui-glow-pulse',
  stops: [
    { at: [0, 100], declarations: [declare('scale', '1'), declare('opacity', '0.6')] },
    {
      at: 50,
      declarations: [{ property: 'scale', values: [{ param: 'scale' }] }, declare('opacity', '1')],
    },
  ],
}

/** Every ambient track beyond the four loops, rendered against the primitive that plays it. */
export const AMBIENT_TRACK_SETS: readonly TrackSet[] = [
  {
    primitive: AMBIENT_GRADIENT_DESCRIPTOR,
    tracks: [GRADIENT_MESH_TRACK, AURORA_TRACK],
  },
  {
    primitive: AMBIENT_GRADIENT_RING_DESCRIPTOR,
    tracks: [GRADIENT_ROTATE_BORDER_TRACK, GRADIENT_BORDER_TRACK],
  },
  {
    primitive: AMBIENT_TINT_DESCRIPTOR,
    tracks: [SCANLINE_TRACK, DOT_GRID_DRIFT_TRACK, LINE_GRID_DRIFT_TRACK, STARFIELD_TRACK, SPOTLIGHT_FOLLOW_TRACK],
  },
  { primitive: AMBIENT_FLOAT_DESCRIPTOR, tracks: [FLOATING_SHAPES_TRACK] },
  { primitive: AMBIENT_PULSE_DESCRIPTOR, tracks: [GLOW_PULSE_TRACK] },
]

const RING_TIMING = { duration: '6s', ease: 'linear' } as const
const tint = (name: string, track: TrackDescriptor, params?: Readonly<Record<string, string>>): PresetDescriptor =>
  loop(name, AMBIENT_TINT_DESCRIPTOR, track, params)

/**
 * All fifteen ambient names in catalog order. The four loops are the descriptors from `loops.ts`,
 * not restated, so a period or an amplitude is written once.
 */
export const AMBIENT_PRESET_DESCRIPTORS: readonly PresetDescriptor[] = [
  loop('gradient-mesh', AMBIENT_GRADIENT_DESCRIPTOR, GRADIENT_MESH_TRACK),
  loop('aurora', AMBIENT_GRADIENT_DESCRIPTOR, AURORA_TRACK),
  loop('gradient-rotate-border', AMBIENT_GRADIENT_RING_DESCRIPTOR, GRADIENT_ROTATE_BORDER_TRACK, RING_TIMING),
  // Not `gradient`: this rule masks its own content box away (`mask-composite: exclude`) to leave
  // a ring, so putting the name on real content deletes the content. `-border` says that out loud.
  loop('gradient-border', AMBIENT_GRADIENT_RING_DESCRIPTOR, GRADIENT_BORDER_TRACK, RING_TIMING),
  tint('scanline', SCANLINE_TRACK, { duration: '3.5s', ease: 'linear' }),
  tint('dot-grid-drift', DOT_GRID_DRIFT_TRACK, { duration: '16s', ease: 'linear' }),
  tint('line-grid-drift', LINE_GRID_DRIFT_TRACK, { duration: '16s', ease: 'linear' }),
  tint('starfield', STARFIELD_TRACK, { duration: '40s', ease: 'linear' }),
  tint('spotlight-follow', SPOTLIGHT_FOLLOW_TRACK, { duration: '9s' }),
  WAVE_BLOB,
  FLOAT,
  BOB,
  loop('floating-shapes', AMBIENT_FLOAT_DESCRIPTOR, FLOATING_SHAPES_TRACK, { duration: '6s', distance: '10px' }),
  ORBIT,
  loop('glow-pulse', AMBIENT_PULSE_DESCRIPTOR, GLOW_PULSE_TRACK),
]
