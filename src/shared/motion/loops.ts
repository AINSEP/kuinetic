import type { ParameterSchema } from '../types.js'
import type { PresetDescriptor, PrimitiveDescriptor, TrackDeclaration, TrackDescriptor, TrackSet } from './descriptors.js'

/**
 * Loop descriptors: four ambient presets that repeat forever (`wave-blob`, `float`, `bob`,
 * `orbit`), on the three primitives that play them. The rest of the ambient catalog is in
 * `ambient.ts` and reuses the models here.
 *
 * A loop's period is its `duration`: the preset's own override where it has one, else the
 * primitive's default. Its repeat is `repeat: 'infinite'` on the preset, which the web renders as
 * a per-name custom property, never as a bare `animation-iteration-count` that a composed one-shot
 * track would inherit (see `descriptors.ts`).
 */

/**
 * `drift` (`ambient.ts`) with one colour slot. `scanline`, both grids, `starfield`,
 * `spotlight-follow` and `wave-blob` paint a single-colour pattern or wash and read no second
 * stop; sharing `drift` meant `to:` validated cleanly and then did nothing. A narrower schema
 * turns that silence into an unknown-parameter warning, and parameters are per-primitive, hence
 * a second primitive rather than a per-preset override.
 */
export const AMBIENT_TINT_PARAMETERS = {
  duration: { type: 'time', default: '10s', cssProperty: '--kui-duration' },
  ease: { type: 'easing', default: 'ease-in-out', cssProperty: '--kui-ease' },
  from: { type: 'color', default: '', cssProperty: '--kui-ambient-c1' },
} as const satisfies ParameterSchema

export const AMBIENT_FLOAT_PARAMETERS = {
  duration: { type: 'time', default: '4s', cssProperty: '--kui-duration' },
  ease: { type: 'easing', default: 'ease-in-out', cssProperty: '--kui-ease' },
  distance: { type: 'length', default: '14px', cssProperty: '--kui-distance' },
} as const satisfies ParameterSchema

export const AMBIENT_ORBIT_PARAMETERS = {
  duration: { type: 'time', default: '3.5s', cssProperty: '--kui-duration' },
  // `linear`: an eased rotation visibly stutters once per revolution, as the iteration restarts.
  ease: { type: 'easing', default: 'linear', cssProperty: '--kui-ease' },
  angle: { type: 'angle', default: '360deg', cssProperty: '--kui-to-angle' },
} as const satisfies ParameterSchema

export const AMBIENT_TINT_DESCRIPTOR: PrimitiveDescriptor = {
  id: 'ambient-tint',
  channels: ['background'],
  parameters: AMBIENT_TINT_PARAMETERS,
}

export const AMBIENT_FLOAT_DESCRIPTOR: PrimitiveDescriptor = {
  id: 'ambient-float',
  channels: ['translate'],
  parameters: AMBIENT_FLOAT_PARAMETERS,
}

export const AMBIENT_ORBIT_DESCRIPTOR: PrimitiveDescriptor = {
  id: 'ambient-orbit',
  channels: ['rotate'],
  parameters: AMBIENT_ORBIT_PARAMETERS,
}

const declare = (property: string, value: string): TrackDeclaration => ({ property, values: [{ literal: value }] })

/** Home at the ends, a blob position and size at the thirds: three legs, so 33% and 66%. */
export const WAVE_BLOB_TRACK: TrackDescriptor = {
  id: 'kui-wave-blob',
  stops: [
    { at: [0, 100], declarations: [declare('background-position', '20% 30%'), declare('background-size', '140% 140%')] },
    { at: 33, declarations: [declare('background-position', '70% 20%'), declare('background-size', '160% 160%')] },
    { at: 66, declarations: [declare('background-position', '50% 75%'), declare('background-size', '120% 120%')] },
  ],
}

/** Rises by `distance` at the midpoint and returns. `bob` reads the same shape from 8px, not 14px. */
const floatTrack = (id: string, fallback?: string): TrackDescriptor => ({
  id,
  stops: [
    { at: [0, 100], declarations: [declare('translate', '0 0')] },
    {
      at: 50,
      declarations: [
        {
          property: 'translate',
          values: [{ literal: '0' }, { param: 'distance', negate: true, ...(fallback ? { fallback } : {}) }],
        },
      ],
    },
  ],
})
export const FLOAT_TRACK = floatTrack('kui-float')
export const BOB_TRACK = floatTrack('kui-bob', '8px')

/** Names only `to`: the turn starts from the element's own angle, and `angle` is how far it goes. */
export const ORBIT_TRACK: TrackDescriptor = {
  id: 'kui-orbit',
  stops: [{ at: 'to', declarations: [{ property: 'rotate', values: [{ param: 'angle' }] }] }],
}

/** Each loop track, rendered against the primitive that plays it. */
export const LOOP_TRACK_SETS: readonly TrackSet[] = [
  { primitive: AMBIENT_TINT_DESCRIPTOR, tracks: [WAVE_BLOB_TRACK] },
  { primitive: AMBIENT_FLOAT_DESCRIPTOR, tracks: [FLOAT_TRACK, BOB_TRACK] },
  { primitive: AMBIENT_ORBIT_DESCRIPTOR, tracks: [ORBIT_TRACK] },
]

export const loop = (
  name: string,
  primitive: PrimitiveDescriptor,
  track: TrackDescriptor,
  params?: Readonly<Record<string, string>>,
): PresetDescriptor => ({
  name,
  phase: 'idle',
  primitive: primitive.id,
  track: track.id,
  ...(params ? { params } : {}),
  repeat: 'infinite',
})

export const WAVE_BLOB = loop('wave-blob', AMBIENT_TINT_DESCRIPTOR, WAVE_BLOB_TRACK, { duration: '12s' })
export const FLOAT = loop('float', AMBIENT_FLOAT_DESCRIPTOR, FLOAT_TRACK)
export const BOB = loop('bob', AMBIENT_FLOAT_DESCRIPTOR, BOB_TRACK, { duration: '2s', distance: '8px' })
export const ORBIT = loop('orbit', AMBIENT_ORBIT_DESCRIPTOR, ORBIT_TRACK)

export const LOOP_PRESETS: readonly PresetDescriptor[] = [WAVE_BLOB, FLOAT, BOB, ORBIT]
