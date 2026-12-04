import type { ParameterSchema } from '../types.js'
import type { PresetDescriptor, PrimitiveDescriptor } from './descriptors.js'
import { timingParameters } from './hover.js'

/**
 * The `@starting-style` discrete-open family (catalog section J) as data: six names that animate
 * an element into and out of the DOM. The stylesheet transition, the `cycle` that flips a host
 * open and closed, and the timing contract each primitive carries are web.
 */

const DISCRETE_PARAMETERS = {
  ...timingParameters('240ms'),
  backdrop: { type: 'color', default: '', cssProperty: '--kui-open-backdrop' },
  'backdrop-blur': { type: 'length', default: '', cssProperty: '--kui-open-backdrop-blur' },
} as const satisfies ParameterSchema

/** The properties every name keeps in its transition list so the host stays rendered until it ends. */
export const DISCRETE_PROPERTIES = ['display', 'overlay'] as const

const primitive = (id: string, channels: readonly string[], extra: ParameterSchema = {}): PrimitiveDescriptor => ({
  id,
  channels: [...channels, 'discrete'],
  parameters: { ...DISCRETE_PARAMETERS, ...extra },
  timelines: ['time'],
  activations: ['manual'],
  // A brief functional state change, not a vestibular trigger: shortened, not disabled.
  reducedMotion: 'shorten',
  perfClass: 'compositor',
})

/** `scale`, namespaced per primitive so one name's override never leaks into another. */
const scaleParameter = (cssProperty: string, scale: string): ParameterSchema => ({
  scale: { type: 'number', default: scale, cssProperty, finite: true, minimum: 0 },
})

const distanceParameter = (cssProperty: string, distance: string): ParameterSchema => ({
  distance: { type: 'length', default: distance, cssProperty },
})

export const FADE_OPEN_DESCRIPTOR = primitive('fade-open', ['opacity'], {
  'enter-delay': { type: 'time', default: '0ms', cssProperty: '--kui-fade-open-enter-delay' },
  shape: { type: 'keyword', default: 'none', keywords: ['none', 'circle', 'inset'], cssProperty: '--kui-open-shape' },
  origin: {
    type: 'keyword',
    default: 'center',
    keywords: ['center', 'top', 'bottom', 'left', 'right', 'top left', 'top right', 'bottom left', 'bottom right'],
    cssProperty: '--kui-open-origin',
  },
  radius: { type: 'length', default: '16px', cssProperty: '--kui-open-radius' },
})
/** Opacity with scale, the popover/toast pop-in; 0.92 is plenty of travel beside a fade. */
export const POP_OPEN_DESCRIPTOR = primitive('pop-open', ['opacity', 'scale'], scaleParameter('--kui-pop-open-scale', '0.92'))
/** Scale alone, so it needs to go further than the pop to register. */
export const SCALE_OPEN_DESCRIPTOR = primitive('scale-open', ['scale'], scaleParameter('--kui-scale-open-scale', '0.85'))
export const DROP_OPEN_DESCRIPTOR = primitive('drop-open', ['opacity', 'translate'], {
  ...distanceParameter('--kui-drop-open-distance', '12px'),
  radius: { type: 'length', default: '0px', cssProperty: '--kui-fan-radius' },
  angle: { type: 'angle', default: '-90deg', cssProperty: '--kui-fan-start' },
  step: { type: 'angle', default: '60deg', cssProperty: '--kui-fan-step' },
})
/** `-up` and `-down` name the direction of travel, as `fade-up` and `fade-down` do. */
export const SLIDE_OPEN_UP_DESCRIPTOR = primitive(
  'slide-open-up',
  ['opacity', 'translate'],
  distanceParameter('--kui-slide-open-up-distance', '16px'),
)
export const SLIDE_OPEN_DOWN_DESCRIPTOR = primitive(
  'slide-open-down',
  ['opacity', 'translate'],
  distanceParameter('--kui-slide-open-down-distance', '16px'),
)

export const DISCRETE_PRIMITIVE_DESCRIPTORS: readonly PrimitiveDescriptor[] = [
  FADE_OPEN_DESCRIPTOR,
  POP_OPEN_DESCRIPTOR,
  SCALE_OPEN_DESCRIPTOR,
  DROP_OPEN_DESCRIPTOR,
  SLIDE_OPEN_UP_DESCRIPTOR,
  SLIDE_OPEN_DOWN_DESCRIPTOR,
]

/** One preset per primitive under the primitive's own name. */
export const DISCRETE_PRESET_DESCRIPTORS: readonly PresetDescriptor[] = DISCRETE_PRIMITIVE_DESCRIPTORS.map(({ id }) => ({
  name: id,
  primitive: id,
}))

/** The visible properties each name transitions, ahead of {@link DISCRETE_PROPERTIES}. */
export const DISCRETE_VISIBLE_PROPERTIES: Readonly<Record<string, readonly string[]>> = {
  'fade-open': ['opacity'],
  'pop-open': ['opacity', 'scale'],
  'scale-open': ['scale'],
  'drop-open': ['opacity', 'translate'],
  'slide-open-up': ['opacity', 'translate'],
  'slide-open-down': ['opacity', 'translate'],
}

/** The clip-path a non-plain `fade-open` shape opens along, read through its custom properties. */
export interface DiscreteClip {
  readonly start: string
  readonly end: string
}

/** `undefined` for the plain fade, which clips nothing. */
export function discreteClipFor(shape: unknown): DiscreteClip | undefined {
  if (shape !== 'circle' && shape !== 'inset') return undefined
  return shape === 'circle'
    ? { start: 'circle(0% at var(--kui-open-origin, center))', end: 'circle(150% at var(--kui-open-origin, center))' }
    : { start: 'inset(50% round var(--kui-open-radius, 16px))', end: 'inset(0% round var(--kui-open-radius, 16px))' }
}
