import type { ParameterSchema } from '../types.js'
import { SUBTREE_CHANNEL } from '../types.js'
import type { PresetDescriptor, PrimitiveDescriptor } from '../motion/descriptors.js'

/**
 * The pointer-driven catalog as data: `tilt-3d`, `tilt-parallax`, `cursor-trail` and the four
 * cursor-dot names. `cursor-spotlight` is listed among the presets but its primitive stays web,
 * because it paints through a stylesheet gradient chosen per variant. `magnetic` lives with the
 * gesture family (`../gesture/descriptors.ts`).
 */

/** Spring constants for the cursor dot; softer defaults than a gesture's, so the dot visibly trails. */
const CURSOR_SPRING_PARAMETERS = {
  stiffness: {
    type: 'number',
    default: '260',
    cssProperty: '--kui-stiffness',
    finite: true,
    minimum: 1,
    maximum: 10_000,
  },
  damping: {
    type: 'number',
    default: '26',
    cssProperty: '--kui-damping',
    finite: true,
    minimum: 0.1,
    maximum: 1_000,
  },
  mass: { type: 'number', default: '1', cssProperty: '--kui-mass', finite: true, minimum: 0.1 },
} as const satisfies ParameterSchema

export const TILT_PARAMETERS = {
  maxAngle: { type: 'number', default: '14', cssProperty: '--kui-max-angle' },
  perspective: { type: 'length', default: '800px', cssProperty: '--kui-perspective' },
} as const satisfies ParameterSchema

export const PARALLAX_PARAMETERS = {
  strength: { type: 'number', default: '24', cssProperty: '--kui-strength' },
} as const satisfies ParameterSchema

export const CURSOR_DOT_PARAMETERS = {
  ...CURSOR_SPRING_PARAMETERS,
  label: { type: 'text', default: '', cssProperty: '--kui-label' },
  over: { type: 'text', default: '', cssProperty: '--kui-cursor-over' },
  match: { type: 'keyword', default: 'none', keywords: ['none', 'rect', 'text'], cssProperty: '--kui-cursor-match' },
  snap: { type: 'keyword', default: 'pointer', keywords: ['pointer', 'center'], cssProperty: '--kui-cursor-snap' },
  'dot-class': { type: 'text', default: '', cssProperty: '--kui-cursor-class' },
} as const satisfies ParameterSchema

export const CURSOR_TRAIL_PARAMETERS = {
  images: { type: 'text', default: '', cssProperty: '' },
  spacing: { type: 'length', default: '60px', cssProperty: '' },
} as const satisfies ParameterSchema

/** Facts every pointer primitive shares: continuous, pointer-driven, never reduced to a shorter motion. */
const SHARED = {
  timelines: ['time', 'pointer'],
  activations: ['load', 'manual'],
  perfClass: 'continuous',
  reducedMotion: 'disable',
} as const

export const CURSOR_TRAIL_DESCRIPTOR: PrimitiveDescriptor = {
  id: 'cursor-trail',
  // The trail drops images into a layer it appends under the host, so it claims the subtree.
  channels: ['position', 'isolation', SUBTREE_CHANNEL],
  parameters: CURSOR_TRAIL_PARAMETERS,
  ...SHARED,
}

export const TILT_3D_DESCRIPTOR: PrimitiveDescriptor = {
  id: 'tilt-3d',
  // `skew` is the `transform` shorthand's channel: a perspective and two axis rotations, written
  // beside an inline `transition` for the settle.
  channels: ['skew', 'transition'],
  parameters: TILT_PARAMETERS,
  ...SHARED,
}

export const TILT_PARALLAX_DESCRIPTOR: PrimitiveDescriptor = {
  id: 'tilt-parallax',
  channels: ['translate'],
  parameters: PARALLAX_PARAMETERS,
  ...SHARED,
}

function cursorDotDescriptor(id: string): PrimitiveDescriptor {
  return { id, channels: ['translate'], parameters: CURSOR_DOT_PARAMETERS, ...SHARED }
}

export const CURSOR_FOLLOW_DESCRIPTOR = cursorDotDescriptor('cursor-follow')
export const CURSOR_LAG_DESCRIPTOR = cursorDotDescriptor('cursor-lag')
export const CURSOR_LABEL_DESCRIPTOR = cursorDotDescriptor('cursor-label')
export const CURSOR_INVERT_DESCRIPTOR = cursorDotDescriptor('cursor-invert')

/** The eight pointer names, in catalog order. */
export const POINTER_PRESET_DESCRIPTORS: readonly PresetDescriptor[] = [
  { name: 'cursor-trail', primitive: 'cursor-trail' },
  { name: 'tilt-3d', primitive: 'tilt-3d' },
  { name: 'tilt-parallax', primitive: 'tilt-parallax' },
  { name: 'cursor-follow', primitive: 'cursor-follow', params: { stiffness: '300', damping: '30' } },
  { name: 'cursor-lag', primitive: 'cursor-lag', params: { stiffness: '80', damping: '14' } },
  { name: 'cursor-label', primitive: 'cursor-label', params: { stiffness: '260', damping: '26', label: 'View' } },
  { name: 'cursor-spotlight', primitive: 'cursor-spotlight' },
  { name: 'cursor-invert', primitive: 'cursor-invert', params: { stiffness: '260', damping: '26' } },
]
