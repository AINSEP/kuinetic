import type { ParameterSchema } from '../types.js'
import { SUBTREE_CHANNEL, attributeChannel } from '../types.js'
import type { PresetDescriptor, PrimitiveDescriptor, TrackDescriptor, TrackSet } from '../motion/descriptors.js'
import { SPINNER_SPIN_TRACK, SHAKE_ERROR_TRACK } from '../motion/feedback.js'
import { timingParameters } from '../motion/hover.js'

/**
 * The forms family as data: the twelve names of catalog section O and the four keyframe tracks
 * `forms.css` writes. The native-state rules (`:focus`, `:checked`, the sibling selectors), the
 * forced-colors blocks, the timing contract each primitive carries, every `prepare` hook and the
 * `requiresOwnSubtree` flags stay in `forms.css` and the web catalog.
 *
 * `carousel` is `step-progress` under a second name with `scope:self`: an index that wraps, not a
 * component. Its meaning is step progress and is deliberately not described any other way here.
 */

/** What a `cssPrimitive` reads when a family does not say otherwise: the four shared timing slots. */
const CSS_PARAMETERS = {
  ...timingParameters('600ms'),
  stagger: { type: 'time', default: '0ms', cssProperty: '--kui-stagger' },
} as const satisfies ParameterSchema

const STATE_CHANNELS = ['translate', 'scale', 'opacity', 'stroke', 'color'] as const

const jsPrimitive = (
  id: string,
  channels: readonly string[],
  parameters: ParameterSchema,
  reducedMotion: PrimitiveDescriptor['reducedMotion'] = 'disable',
): PrimitiveDescriptor => ({
  id,
  channels,
  parameters,
  timelines: ['time'],
  activations: ['load'],
  reducedMotion,
  perfClass: 'compositor',
})

const cssPrimitive = (id: string, channels: readonly string[], activations: PrimitiveDescriptor['activations']): PrimitiveDescriptor => ({
  id,
  channels,
  parameters: CSS_PARAMETERS,
  activations,
})

const siblingScale = (id: string, cssProperty: string): PrimitiveDescriptor =>
  jsPrimitive(id, STATE_CHANNELS, { scale: { type: 'number', default: '1', cssProperty } })

/** Duration, delay and easing of the primitives that publish a value off input. */
const INPUT_TIMING = timingParameters('400ms')

export const NATIVE_STATE_DESCRIPTOR = jsPrimitive('native-state', STATE_CHANNELS, {})
export const TOGGLE_MORPH_DESCRIPTOR = siblingScale('toggle-morph', '--kui-toggle-scale')
export const RADIO_FILL_DESCRIPTOR = siblingScale('radio-fill', '--kui-radio-scale')
export const FOCUS_RING_DESCRIPTOR = cssPrimitive('focus-ring', ['shadow'], ['focus', 'manual'])
export const VALIDATE_SHAKE_DESCRIPTOR = cssPrimitive('validate-shake', ['translate'], ['click', 'manual'])
export const VALIDATE_CHECK_DESCRIPTOR = cssPrimitive('validate-check', ['stroke'], ['click', 'manual'])
export const STRENGTH_METER_DESCRIPTOR = jsPrimitive(
  'strength-meter',
  ['meter', attributeChannel('data-kui-strength-level')],
  INPUT_TIMING,
)
export const RANGE_FILL_DESCRIPTOR = jsPrimitive('range-fill', ['background'], INPUT_TIMING)
export const SUBMIT_FLOW_DESCRIPTOR = jsPrimitive('submit-flow', [attributeChannel('data-kui-stage')], {
  ...INPUT_TIMING,
  start: { type: 'keyword', default: 'click', keywords: ['click', 'submit'], cssProperty: '' },
  load: { type: 'time', default: '1200ms', cssProperty: '--kui-load' },
  hold: { type: 'time', default: '1500ms', cssProperty: '--kui-hold' },
})

/**
 * The deck's knobs. `steps` has an empty default, not '4': an empty one is how the host tells
 * "unauthored" from "authored 4" and counts the elements instead; the bounds still screen an
 * authored value. `peek`, `rest` and `main` are values the stylesheet reads back, not switches.
 */
export const STEP_PROGRESS_DESCRIPTOR = jsPrimitive(
  'step-progress',
  // The host's children are its steps unless `target:` says otherwise, so the subtree is its own.
  [SUBTREE_CHANNEL, attributeChannel('data-kui-step')],
  {
    ...INPUT_TIMING,
    steps: { type: 'number', default: '', cssProperty: '--kui-steps', minimum: 1, maximum: 20, integer: true },
    target: { type: 'text', default: '', cssProperty: '--kui-target' },
    next: { type: 'text', default: '', cssProperty: '--kui-next' },
    prev: { type: 'text', default: '', cssProperty: '--kui-prev' },
    jump: { type: 'text', default: '', cssProperty: '--kui-jump' },
    controls: {
      type: 'keyword',
      default: 'none',
      cssProperty: '--kui-controls',
      keywords: ['none', 'dots', 'arrows', 'auto', 'thumbs', 'pause'],
    },
    peek: { type: 'percentage', default: '56%', cssProperty: '--kui-peek' },
    rest: { type: 'number', default: '0.78', cssProperty: '--kui-rest' },
    main: { type: 'number', default: '1', cssProperty: '--kui-main', finite: true, minimum: 0 },
    autoplay: { type: 'time', default: '0s', cssProperty: '--kui-autoplay' },
    pause: { type: 'text', default: '', cssProperty: '--kui-pause' },
    hover: { type: 'keyword', default: 'pause', keywords: ['pause', 'none'], cssProperty: '--kui-hover' },
    lightbox: { type: 'keyword', default: 'false', cssProperty: '--kui-deck-lightbox', keywords: ['true', 'false'] },
    scope: { type: 'keyword', default: '', cssProperty: '--kui-scope', keywords: ['self', 'page'] },
  },
  // The one member that keeps working under reduced motion: its output is behaviour, not a resting style.
  'shorten',
)

export const FORMS_PRIMITIVE_DESCRIPTORS: readonly PrimitiveDescriptor[] = [
  NATIVE_STATE_DESCRIPTOR,
  FOCUS_RING_DESCRIPTOR,
  VALIDATE_SHAKE_DESCRIPTOR,
  VALIDATE_CHECK_DESCRIPTOR,
  STRENGTH_METER_DESCRIPTOR,
  TOGGLE_MORPH_DESCRIPTOR,
  RADIO_FILL_DESCRIPTOR,
  RANGE_FILL_DESCRIPTOR,
  STEP_PROGRESS_DESCRIPTOR,
  SUBMIT_FLOW_DESCRIPTOR,
]

const RING = 'var(--kui-ring-color, rgb(210 105 30 / 0.55))'
const ringAt = (spread: string) => ({ property: 'box-shadow', values: [{ literal: `0 0 0 ${spread} ${RING}` }] })

export const FOCUS_RING_TRACK: TrackDescriptor = {
  id: 'kui-focus-ring-grow',
  stops: [
    { at: 'from', declarations: [ringAt('0')] },
    { at: 'to', declarations: [ringAt('5px')] },
  ],
}

/** The same jolt `shake-error` plays, under the validation name. */
export const VALIDATE_SHAKE_TRACK: TrackDescriptor = { ...SHAKE_ERROR_TRACK, id: 'kui-validate-shake' }

export const VALIDATE_CHECK_TRACK: TrackDescriptor = {
  id: 'kui-validate-check',
  stops: [{ at: 'to', declarations: [{ property: 'stroke-dashoffset', values: [{ literal: '0' }] }] }],
}

/** The submit button's loading spinner turns on a keyframe of its own, written beside its rules. */
export const SUBMIT_SPIN_TRACK: TrackDescriptor = { ...SPINNER_SPIN_TRACK, id: 'kui-spin' }

export const FORMS_TRACK_SETS: readonly TrackSet[] = [
  { primitive: FOCUS_RING_DESCRIPTOR, tracks: [FOCUS_RING_TRACK] },
  { primitive: VALIDATE_SHAKE_DESCRIPTOR, tracks: [VALIDATE_SHAKE_TRACK] },
  { primitive: VALIDATE_CHECK_DESCRIPTOR, tracks: [VALIDATE_CHECK_TRACK] },
  { primitive: SUBMIT_FLOW_DESCRIPTOR, tracks: [SUBMIT_SPIN_TRACK] },
]

const state = (name: string, primitive: string): PresetDescriptor => ({ name, primitive, phase: 'state' })

// Qualify the transitioned CSS property with the sibling part selected by forms.css.
const nativeState = (name: string, channels: readonly string[]): PresetDescriptor =>
  ({ ...state(name, 'native-state'), channels })

export const FORMS_PRESET_DESCRIPTORS: readonly PresetDescriptor[] = [
  nativeState('label-float', ['label:translate', 'label:scale']),
  nativeState('input-underline-grow', ['.kui-underline:scale']),
  { name: 'focus-ring-grow', primitive: 'focus-ring', track: FOCUS_RING_TRACK.id },
  { name: 'validate-shake', primitive: 'validate-shake', track: VALIDATE_SHAKE_TRACK.id },
  { name: 'validate-check', primitive: 'validate-check', track: VALIDATE_CHECK_TRACK.id },
  state('strength-meter', 'strength-meter'),
  state('toggle-morph', 'toggle-morph'),
  nativeState('checkbox-draw', ['svg path:stroke-dashoffset']),
  state('radio-fill', 'radio-fill'),
  state('range-fill', 'range-fill'),
  state('submit-to-spinner-to-check', 'submit-flow'),
  state('step-progress', 'step-progress'),
  { ...state('carousel', 'step-progress'), params: { scope: 'self' } },
]
