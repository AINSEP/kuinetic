import type { ParameterSchema } from '../types.js'
import type {
  PresetDescriptor,
  PrimitiveDescriptor,
  TrackDeclaration,
  TrackDescriptor,
  TrackSet,
  TrackStop,
  TrackValue,
} from './descriptors.js'
import { loop } from './loops.js'

/**
 * The feedback loops and notices: `skeleton-shimmer`, `skeleton-to-content`, the three spinners,
 * `progress-indeterminate`, the two toasts, `shake-error` and `wobble`. The bursts (ripple,
 * badge bump, confetti, copy, pull-to-refresh) are not described here.
 *
 * The five loading indicators repeat forever and reuse `loop` from `loops.ts`; they also ship
 * `reducedMotion: 'disable'`, because an infinite loop shortened to 1ms strobes rather than stops.
 *
 * Not described here, on purpose: the static rules in `feedback.css` (the shimmer gradient, the
 * ring borders, the dot's box-shadow) and the `forced-colors` block stay hand-written. So does
 * every web binding: the placeholder swap behind `skeleton-to-content placeholder:` and the pointer
 * variant of `wobble` are DOM work in `effects/catalog/feedback.ts`.
 */

const timing = (duration: string, ease: string) =>
  ({
    duration: { type: 'time', default: duration, cssProperty: '--kui-duration' },
    ease: { type: 'easing', default: ease, cssProperty: '--kui-ease' },
  }) as const

const LOOP_FEEDBACK_PARAMETERS = timing('1.6s', 'linear')
const SPIN_PARAMETERS = timing('900ms', 'linear')
const DOT_PULSE_PARAMETERS = {
  ...timing('1.2s', 'ease-in-out'),
  dotSize: { type: 'length', default: '8px', cssProperty: '--kui-dot-size' },
} as const satisfies ParameterSchema
const PROGRESS_PARAMETERS = timing('1.4s', 'ease-in-out')
const TOAST_PARAMETERS = {
  ...timing('420ms', 'back-out'),
  distance: { type: 'length', default: '24px', cssProperty: '--kui-distance' },
} as const satisfies ParameterSchema
const SHAKE_PARAMETERS = timing('500ms', 'linear')
const WOBBLE_PARAMETERS = {
  y: { type: 'length', default: '0px', cssProperty: '--kui-wobble-y' },
  direction: { type: 'keyword', default: '', keywords: ['pointer'], cssProperty: '' },
} as const satisfies ParameterSchema
const FADE_PARAMETERS = {
  placeholder: { type: 'text', default: '', cssProperty: '' },
} as const satisfies ParameterSchema

const indicator = (
  id: string,
  channels: readonly string[],
  parameters: ParameterSchema,
): PrimitiveDescriptor => ({ id, channels, parameters, reducedMotion: 'disable', perfClass: 'continuous' })

export const FEEDBACK_SHIMMER_DESCRIPTOR = indicator('feedback-shimmer', ['background'], LOOP_FEEDBACK_PARAMETERS)
export const FEEDBACK_FADE_DESCRIPTOR: PrimitiveDescriptor = {
  id: 'feedback-fade',
  channels: ['opacity'],
  parameters: FADE_PARAMETERS,
}
/** `discrete` too: the ring rules pin `display: inline-block` so the ring sizes to its own box. */
export const FEEDBACK_SPIN_DESCRIPTOR = indicator('feedback-spin', ['rotate', 'discrete'], SPIN_PARAMETERS)
/** Also paints `background`, the other two dots' `box-shadow` and `display` outside the keyframe. */
export const FEEDBACK_DOT_PULSE_DESCRIPTOR = indicator(
  'feedback-dot-pulse',
  ['scale', 'opacity', 'background', 'shadow', 'discrete'],
  DOT_PULSE_PARAMETERS,
)
/** Also paints `background` and pins `transform-origin` on the bar outside the keyframe. */
export const FEEDBACK_PROGRESS_TRACK_DESCRIPTOR = indicator(
  'feedback-progress-track',
  ['translate', 'scale', 'background', 'transform-origin'],
  PROGRESS_PARAMETERS,
)
export const FEEDBACK_TOAST_DESCRIPTOR: PrimitiveDescriptor = {
  id: 'feedback-toast',
  channels: ['opacity', 'translate'],
  parameters: TOAST_PARAMETERS,
}
export const FEEDBACK_SHAKE_DESCRIPTOR: PrimitiveDescriptor = {
  id: 'feedback-shake',
  channels: ['translate'],
  parameters: SHAKE_PARAMETERS,
}
export const FEEDBACK_WOBBLE_DESCRIPTOR: PrimitiveDescriptor = {
  id: 'feedback-wobble',
  channels: ['translate', 'rotate'],
  parameters: WOBBLE_PARAMETERS,
}

export const FEEDBACK_PRIMITIVE_DESCRIPTORS: readonly PrimitiveDescriptor[] = [
  FEEDBACK_SHIMMER_DESCRIPTOR,
  FEEDBACK_FADE_DESCRIPTOR,
  FEEDBACK_SPIN_DESCRIPTOR,
  FEEDBACK_DOT_PULSE_DESCRIPTOR,
  FEEDBACK_PROGRESS_TRACK_DESCRIPTOR,
  FEEDBACK_TOAST_DESCRIPTOR,
  FEEDBACK_SHAKE_DESCRIPTOR,
  FEEDBACK_WOBBLE_DESCRIPTOR,
]

const declare = (property: string, value: string): TrackDeclaration => ({ property, values: [{ literal: value }] })
const lit = (value: string): TrackValue => ({ literal: value })
const at = (percent: number | readonly number[], ...declarations: TrackDeclaration[]): TrackStop => ({
  at: percent,
  declarations,
})

export const SKELETON_SHIMMER_TRACK: TrackDescriptor = {
  id: 'kui-skeleton-shimmer',
  stops: [
    { at: 'from', declarations: [declare('background-position', '150% 0')] },
    { at: 'to', declarations: [declare('background-position', '-50% 0')] },
  ],
}

/** Names only `from`: a swapped-in skeleton's resting end is whatever the element's own CSS says. */
export const SKELETON_TO_CONTENT_TRACK: TrackDescriptor = {
  id: 'kui-skeleton-to-content',
  stops: [{ at: 'from', declarations: [declare('opacity', '0')] }],
}

const spinTrack = (id: string): TrackDescriptor => ({
  id,
  stops: [{ at: 'to', declarations: [declare('rotate', '360deg')] }],
})
export const SPINNER_SPIN_TRACK = spinTrack('kui-spinner-spin')
export const SPINNER_RING_SPIN_TRACK = spinTrack('kui-spinner-ring-spin')

export const SPINNER_DOTS_TRACK: TrackDescriptor = {
  id: 'kui-spinner-dots',
  stops: [
    at([0, 80, 100], declare('scale', '0.7'), declare('opacity', '0.5')),
    at(40, declare('scale', '1.15'), declare('opacity', '1')),
  ],
}

/** The bar leaves from the left edge, fills the track at the midpoint (no `translate` there) and exits right. */
export const PROGRESS_INDETERMINATE_TRACK: TrackDescriptor = {
  id: 'kui-progress-indeterminate',
  stops: [
    at(0, declare('translate', '-100% 0'), declare('scale', '0.4 1')),
    at(50, declare('scale', '1 1')),
    at(100, declare('translate', '100% 0'), declare('scale', '0.4 1')),
  ],
}

const gap = (): TrackDeclaration => ({ property: 'translate', values: [lit('0'), { param: 'distance' }] })

/** Both ends explicit: a toast's resting CSS is `opacity: 0`, so an implicit end would never show it. */
export const TOAST_SLIDE_IN_TRACK: TrackDescriptor = {
  id: 'kui-toast-slide-in',
  stops: [
    { at: 'from', declarations: [declare('opacity', '0'), gap()] },
    { at: 'to', declarations: [declare('opacity', '1'), declare('translate', '0 0')] },
  ],
}
export const TOAST_SLIDE_OUT_TRACK: TrackDescriptor = {
  id: 'kui-toast-slide-out',
  stops: [
    { at: 'from', declarations: [declare('opacity', '1'), declare('translate', '0 0')] },
    { at: 'to', declarations: [declare('opacity', '0'), gap()] },
  ],
}

const jolt = (percent: number | readonly number[], x: string): TrackStop =>
  at(percent, declare('translate', `${x} 0`))
export const SHAKE_ERROR_TRACK: TrackDescriptor = {
  id: 'kui-shake-error',
  stops: [jolt([10, 90], '-1px'), jolt([20, 80], '2px'), jolt([30, 50, 70], '-4px'), jolt([40, 60], '4px')],
}

/**
 * One damped swing. `y` is the vertical reach (`--kui-wobble-y`); each later step reads it again
 * scaled by a decaying fraction. The horizontal and angular factors (`--kui-wobble-x`,
 * `--kui-wobble-angle`) are set per element by the pointer variant, so they stay in the literals:
 * they are web custom properties with no parameter behind them.
 */
const swing = (percent: number, x: number, angle: number, y?: number): TrackStop =>
  at(
    percent,
    {
      property: 'translate',
      values: [lit(`calc(${x}px * var(--kui-wobble-x, 1))`), y === undefined ? { param: 'y' } : { param: 'y', scale: y }],
    },
    declare('rotate', `calc(${angle}deg * var(--kui-wobble-angle, 1))`),
  )
export const WOBBLE_TRACK: TrackDescriptor = {
  id: 'kui-wobble',
  stops: [
    at(0, declare('translate', '0 0'), declare('rotate', '0deg')),
    swing(15, -6, -6),
    swing(30, 4, 4, -0.6667),
    swing(45, -3, -3, 0.5),
    swing(60, 2, 2, -0.3333),
    swing(75, -1, -1, 0.1667),
    at(100, declare('translate', '0 0'), declare('rotate', '0deg')),
  ],
}

/** Every feedback track beyond the bursts, rendered against the primitive that plays it. */
export const FEEDBACK_TRACK_SETS: readonly TrackSet[] = [
  { primitive: FEEDBACK_SHIMMER_DESCRIPTOR, tracks: [SKELETON_SHIMMER_TRACK] },
  { primitive: FEEDBACK_FADE_DESCRIPTOR, tracks: [SKELETON_TO_CONTENT_TRACK] },
  { primitive: FEEDBACK_SPIN_DESCRIPTOR, tracks: [SPINNER_SPIN_TRACK, SPINNER_RING_SPIN_TRACK] },
  { primitive: FEEDBACK_DOT_PULSE_DESCRIPTOR, tracks: [SPINNER_DOTS_TRACK] },
  { primitive: FEEDBACK_PROGRESS_TRACK_DESCRIPTOR, tracks: [PROGRESS_INDETERMINATE_TRACK] },
  { primitive: FEEDBACK_TOAST_DESCRIPTOR, tracks: [TOAST_SLIDE_IN_TRACK, TOAST_SLIDE_OUT_TRACK] },
  { primitive: FEEDBACK_SHAKE_DESCRIPTOR, tracks: [SHAKE_ERROR_TRACK] },
  { primitive: FEEDBACK_WOBBLE_DESCRIPTOR, tracks: [WOBBLE_TRACK] },
]

/** The ten names in catalog order; the loading indicators repeat forever, the rest play once. */
export const FEEDBACK_PRESET_DESCRIPTORS: readonly PresetDescriptor[] = [
  loop('skeleton-shimmer', FEEDBACK_SHIMMER_DESCRIPTOR, SKELETON_SHIMMER_TRACK),
  { name: 'skeleton-to-content', primitive: 'feedback-fade', track: SKELETON_TO_CONTENT_TRACK.id },
  loop('spinner', FEEDBACK_SPIN_DESCRIPTOR, SPINNER_SPIN_TRACK),
  loop('spinner-dots', FEEDBACK_DOT_PULSE_DESCRIPTOR, SPINNER_DOTS_TRACK),
  loop('spinner-ring', FEEDBACK_SPIN_DESCRIPTOR, SPINNER_RING_SPIN_TRACK),
  loop('progress-indeterminate', FEEDBACK_PROGRESS_TRACK_DESCRIPTOR, PROGRESS_INDETERMINATE_TRACK),
  { name: 'toast-slide-in', primitive: 'feedback-toast', track: TOAST_SLIDE_IN_TRACK.id },
  { name: 'toast-slide-out', primitive: 'feedback-toast', track: TOAST_SLIDE_OUT_TRACK.id, params: { ease: 'ease-in' } },
  { name: 'shake-error', primitive: 'feedback-shake', track: SHAKE_ERROR_TRACK.id },
  {
    name: 'wobble',
    primitive: 'feedback-wobble',
    track: WOBBLE_TRACK.id,
    params: { duration: '600ms', ease: 'ease-in-out' },
  },
]
