import type { PresetDescriptor, PrimitiveDescriptor } from '../motion/descriptors.js'
import { CSS_TIMING_PARAMETERS } from '../timing/parameters.js'
import type { ParamSpec, ParameterSchema, Timeline } from '../types.js'
import { TWEEN_SCHEMA } from './properties.js'

export const TWEEN_ORIGINS = ['top', 'right', 'bottom', 'left', 'center']

const geometryLength: ParamSpec = { type: 'length', default: '', cssProperty: '' }

/** Web geometry uses CSS lengths and a separate track for each property. */
export const TWEEN_GEOMETRY_PARAMS: ParameterSchema = {
  width: geometryLength, height: geometryLength,
  cx: geometryLength, cy: geometryLength, r: geometryLength, rx: geometryLength, ry: geometryLength,
  'svg-x': geometryLength, 'svg-y': geometryLength,
}

const parameters: ParameterSchema = {
  ...CSS_TIMING_PARAMETERS,
  ...TWEEN_SCHEMA,
  ...TWEEN_GEOMETRY_PARAMS,
  offsets: { type: 'text', default: '', cssProperty: '' },
  origin: { type: 'keyword', default: '', keywords: TWEEN_ORIGINS, cssProperty: 'transform-origin' },
  perspective: { type: 'length', default: '', cssProperty: '' },
  toggle: { type: 'keyword', default: 'false', keywords: ['true', 'false'], cssProperty: '--kui-tween-toggle' },
}
const timelines: readonly Timeline[] = ['time', 'view', 'scroll', 'pin']

// Authored properties select both the tracks and the channel claims.
export const TWEEN_DESCRIPTOR: PrimitiveDescriptor = {
  id: 'tween', channels: [], parameters, timelines, perfClass: 'paint',
}
export const TWEEN_FROM_DESCRIPTOR: PrimitiveDescriptor = { ...TWEEN_DESCRIPTOR, id: 'tween-from' }

export const TWEEN_PRESET_DESCRIPTORS = [
  { name: 'tween', primitive: TWEEN_DESCRIPTOR.id, tweenDirection: 'to' },
  { name: 'tween-from', primitive: TWEEN_FROM_DESCRIPTOR.id, tweenDirection: 'from', cloak: true },
] as const satisfies readonly PresetDescriptor[]
