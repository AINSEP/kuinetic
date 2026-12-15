import type { ParameterSchema } from '../types.js'
import { attributeChannel } from '../types.js'
import type { PresetDescriptor, PrimitiveDescriptor } from '../motion/descriptors.js'

/**
 * The gesture catalog as data: four primitives and their parameter defaults, and the twelve
 * names that are the drag, swipe and long-press rows. `magnetic` is a fifth family member and
 * its two names are listed separately. A host binds each primitive to its own recogniser and
 * renderer; none of these rows says how a pointer is read or a frame is requested.
 *
 * The drag family differs only in where a release goes: back to the origin (elastic), onward with
 * momentum (throwable), or nowhere (plain drag). That is one primitive with two booleans.
 */

/** Spring constants an author may set on a gesture. Defaults mirror `DEFAULT_SPRING`. */
export const SPRING_PARAMETERS = {
  stiffness: {
    type: 'number',
    default: '180',
    cssProperty: '--kui-stiffness',
    finite: true,
    minimum: 1,
    maximum: 10_000,
  },
  damping: {
    type: 'number',
    default: '24',
    cssProperty: '--kui-damping',
    finite: true,
    minimum: 0.1,
    maximum: 1_000,
  },
  mass: { type: 'number', default: '1', cssProperty: '--kui-mass', finite: true, minimum: 0.1 },
} as const satisfies ParameterSchema

export const DRAGGABLE_PARAMETERS = {
  ...SPRING_PARAMETERS,
  publish: { type: 'keyword', default: 'false', keywords: ['true', 'false'], cssProperty: '--kui-drag-publish' },
  detents: { type: 'text', default: '', cssProperty: '--kui-drag-detents' },
  axis: { type: 'keyword', default: 'both', cssProperty: '--kui-axis', keywords: ['x', 'y', 'both'] },
  handle: { type: 'text', default: '', cssProperty: '--kui-drag-handle' },
  bounds: { type: 'number', default: '0', cssProperty: '--kui-bounds' },
  limits: { type: 'text', default: '', cssProperty: '--kui-drag-limits' },
  lock: { type: 'keyword', default: 'none', keywords: ['none', 'dominant'], cssProperty: '--kui-drag-lock' },
  wrap: { type: 'text', default: '', cssProperty: '--kui-drag-wrap' },
  return: {
    type: 'keyword',
    default: 'false',
    cssProperty: '--kui-return',
    keywords: ['true', 'false', 'edge'],
  },
  inertia: { type: 'keyword', default: 'false', cssProperty: '--kui-inertia', keywords: ['true', 'false'] },
  resistance: {
    type: 'number',
    default: '0.55',
    cssProperty: '--kui-resistance',
    finite: true,
    minimum: 0,
    maximum: 1,
  },
  momentum: { type: 'number', default: '0.2', cssProperty: '--kui-momentum', finite: true },
} as const satisfies ParameterSchema

export const SWIPEABLE_PARAMETERS = {
  axis: { type: 'keyword', default: 'both', cssProperty: '--kui-axis', keywords: ['x', 'y', 'both'] },
  velocity: { type: 'number', default: '300', cssProperty: '--kui-velocity' },
} as const satisfies ParameterSchema

export const PRESSABLE_PARAMETERS = {
  duration: { type: 'time', default: '500ms', cssProperty: '--kui-duration' },
  held: { type: 'keyword', default: 'false', keywords: ['true', 'false'], cssProperty: '--kui-held' },
} as const satisfies ParameterSchema

export const MAGNETIC_PARAMETERS = {
  ...SPRING_PARAMETERS,
  radius: { type: 'number', default: '120', cssProperty: '--kui-radius' },
  strength: { type: 'number', default: '0.35', cssProperty: '--kui-strength' },
} as const satisfies ParameterSchema

/** Facts every gesture primitive shares: driven by the pointer, never reduced to a shorter motion. */
const SHARED = {
  timelines: ['time', 'pointer'],
  activations: ['load', 'manual'],
  perfClass: 'continuous',
  reducedMotion: 'disable',
} as const

export const DRAGGABLE_DESCRIPTOR: PrimitiveDescriptor = {
  id: 'draggable',
  channels: ['translate', attributeChannel('data-kui-dragging')],
  parameters: DRAGGABLE_PARAMETERS,
  ...SHARED,
}

export const SWIPEABLE_DESCRIPTOR: PrimitiveDescriptor = {
  id: 'swipeable',
  channels: [attributeChannel('data-kui-swipe')],
  parameters: SWIPEABLE_PARAMETERS,
  ...SHARED,
}

export const PRESSABLE_DESCRIPTOR: PrimitiveDescriptor = {
  id: 'pressable',
  channels: [attributeChannel('data-kui-pressed')],
  parameters: PRESSABLE_PARAMETERS,
  ...SHARED,
}

export const MAGNETIC_DESCRIPTOR: PrimitiveDescriptor = {
  id: 'magnetic',
  channels: ['translate'],
  parameters: MAGNETIC_PARAMETERS,
  ...SHARED,
}

/**
 * The twelve v1 gesture names. All are `phase: 'state'`: they hold their channel while a visitor
 * drives them and rest on it between gestures, which is the counterpart of an entrance.
 */
export const GESTURE_PRESETS: readonly PresetDescriptor[] = [
  { name: 'drag', primitive: 'draggable', phase: 'state' },
  { name: 'drag-x', primitive: 'draggable', params: { axis: 'x' }, phase: 'state' },
  { name: 'drag-y', primitive: 'draggable', params: { axis: 'y' }, phase: 'state' },
  { name: 'drag-inertia', primitive: 'draggable', params: { inertia: 'true' }, phase: 'state' },
  { name: 'throwable', primitive: 'draggable', params: { inertia: 'true', damping: '18' }, phase: 'state' },
  { name: 'elastic-pull', primitive: 'draggable', params: { return: 'true', bounds: '80' }, phase: 'state' },
  { name: 'rubber-band', primitive: 'draggable', params: { return: 'true', bounds: '120' }, phase: 'state' },
  { name: 'snap-back', primitive: 'draggable', params: { return: 'true', stiffness: '260' }, phase: 'state' },
  { name: 'swipe', primitive: 'swipeable', phase: 'state' },
  { name: 'swipe-x', primitive: 'swipeable', params: { axis: 'x' }, phase: 'state' },
  { name: 'swipe-y', primitive: 'swipeable', params: { axis: 'y' }, phase: 'state' },
  { name: 'long-press', primitive: 'pressable', phase: 'state' },
]

export const MAGNETIC_PRESETS: readonly PresetDescriptor[] = [
  { name: 'magnetic', primitive: 'magnetic', phase: 'state' },
  { name: 'magnetic-snap', primitive: 'magnetic', params: { strength: '0.6', radius: '160' }, phase: 'state' },
]
