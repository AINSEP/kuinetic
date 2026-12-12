import type { ParameterSchema } from '../types.js'
import { attributeChannel, SUBTREE_CHANNEL } from '../types.js'
import type { PresetDescriptor, PrimitiveDescriptor } from '../motion/descriptors.js'

/**
 * The pointer-driven catalog as data: `tilt-3d`, `tilt-parallax`, `cursor-trail` and the four
 * cursor-dot names, including the spotlight's supported gradient modes. `magnetic` lives with the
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

export const CURSOR_SPOTLIGHT_DESCRIPTOR: PrimitiveDescriptor = {
  id: 'cursor-spotlight',
  channels: ['spotlight', 'pseudo-before', 'position'],
  parameters: {
    gradient: { type: 'keyword', default: 'radial', keywords: ['radial', 'conic', 'flashlight'], cssProperty: '--kui-spotlight-gradient' },
  },
  timelines: ['time', 'pointer'],
  activations: ['load', 'manual'],
  defaultActivation: 'load',
  perfClass: 'continuous',
  reducedMotion: 'disable',
}

export const POINTER_PRESET_DESCRIPTORS: readonly PresetDescriptor[] = [
  { name: 'cursor-trail', primitive: 'cursor-trail' },
  { name: 'tilt-3d', primitive: 'tilt-3d' },
  { name: 'tilt-parallax', primitive: 'tilt-parallax' },
  { name: 'cursor-follow', primitive: 'cursor-follow', params: { stiffness: '300', damping: '30' } },
  { name: 'cursor-lag', primitive: 'cursor-lag', params: { stiffness: '80', damping: '14' } },
  { name: 'cursor-label', primitive: 'cursor-label', params: { stiffness: '260', damping: '26', label: 'View' } },
  { name: CURSOR_SPOTLIGHT_DESCRIPTOR.id, primitive: CURSOR_SPOTLIGHT_DESCRIPTOR.id },
  { name: 'cursor-invert', primitive: 'cursor-invert', params: { stiffness: '260', damping: '26' } },
]

/** The 3D catalog uses the same pointer drivers as the single-card hover effects. */
export const POINTER_SCENE_PRESET_DESCRIPTORS: readonly PresetDescriptor[] = [
  { name: 'depth-layers-pointer', primitive: TILT_PARALLAX_DESCRIPTOR.id },
  { name: 'perspective-grid', primitive: TILT_3D_DESCRIPTOR.id },
]

/** Facts the four reveal families share: a time-driven, load-activated state that only shortens. */
const REVEAL_SHARED = {
  timelines: ['time'],
  activations: ['load'],
  reducedMotion: 'shorten',
} as const

export const LABEL_SWAP_PARAMETERS = {
  stagger: { type: 'time', default: '0ms', cssProperty: '--kui-label-stagger' },
  duration: { type: 'time', default: '320ms', cssProperty: '--kui-duration' },
  delay: { type: 'time', default: '0ms', cssProperty: '--kui-delay' },
  ease: { type: 'easing', default: 'ease-out', cssProperty: '--kui-ease' },
  distance: { type: 'length|percentage', default: '100%', cssProperty: '--kui-label-swap-distance' },
} as const satisfies ParameterSchema

export const HOVER_INTENT_PARAMETERS = {
  duration: { type: 'time', default: '160ms', cssProperty: '--kui-duration' },
  delay: { type: 'time', default: '1000ms', cssProperty: '--kui-delay' },
  ease: { type: 'easing', default: 'ease-out', cssProperty: '--kui-ease' },
  distance: { type: 'length', default: '4px', cssProperty: '--kui-hover-intent-distance' },
  color: { type: 'color', default: '#f4f4f0', cssProperty: '--kui-hover-intent-color' },
  'bg-color': { type: 'color', default: '#111111', cssProperty: '--kui-hover-intent-bg-color' },
  radius: { type: 'length', default: '12px', cssProperty: '--kui-hover-intent-radius' },
  place: {
    type: 'keyword',
    default: 'top',
    keywords: ['top', 'bottom', 'auto'],
    cssProperty: '--kui-hover-intent-place',
  },
  tease: { type: 'time', default: '0ms', cssProperty: '--kui-hover-intent-tease' },
  target: { type: 'text', default: '', cssProperty: '--kui-target' },
} as const satisfies ParameterSchema

export const ANCHORED_PREVIEW_PARAMETERS = {
  duration: { type: 'time', default: '220ms', cssProperty: '--kui-duration' },
  delay: { type: 'time', default: '0ms', cssProperty: '--kui-delay' },
  ease: { type: 'easing', default: 'ease-out', cssProperty: '--kui-ease' },
  distance: { type: 'length', default: '10px', cssProperty: '--kui-anchored-preview-distance' },
  gap: { type: 'length', default: '10px', cssProperty: '--kui-anchored-preview-gap' },
  scale: {
    type: 'number',
    default: '0.85',
    cssProperty: '--kui-anchored-preview-scale',
    finite: true,
    minimum: 0,
    maximum: 1,
  },
  color: { type: 'color', default: 'currentcolor', cssProperty: '--kui-anchored-preview-color' },
  'bg-color': { type: 'color', default: 'transparent', cssProperty: '--kui-anchored-preview-bg-color' },
  radius: { type: 'length', default: '0px', cssProperty: '--kui-anchored-preview-radius' },
  place: {
    type: 'keyword',
    default: 'top',
    keywords: ['top', 'bottom', 'left', 'right', 'auto'],
    cssProperty: '--kui-anchored-preview-place',
  },
  tease: { type: 'time', default: '0ms', cssProperty: '--kui-anchored-preview-tease' },
  target: { type: 'text', default: '', cssProperty: '--kui-target' },
} as const satisfies ParameterSchema

export const SEARCH_EXPAND_PARAMETERS = {
  duration: { type: 'time', default: '260ms', cssProperty: '--kui-duration' },
  delay: { type: 'time', default: '0ms', cssProperty: '--kui-delay' },
  ease: { type: 'easing', default: 'ease-out', cssProperty: '--kui-ease' },
  collapsed: { type: 'length|percentage', default: '2.5em', cssProperty: '--kui-search-expand-collapsed' },
  width: { type: 'length|percentage', default: '240px', cssProperty: '--kui-search-expand-width' },
} as const satisfies ParameterSchema

export const LABEL_SWAP_DESCRIPTOR: PrimitiveDescriptor = {
  id: 'label-swap',
  channels: ['discrete', 'label-swap'],
  parameters: LABEL_SWAP_PARAMETERS,
  perfClass: 'compositor',
  ...REVEAL_SHARED,
}

export const HINT_PLACEMENT = { attribute: 'data-kui-hint-place', tease: 'data-kui-hint-tease' } as const
export const PREVIEW_PLACEMENT = { attribute: 'data-kui-preview-place', tease: 'data-kui-preview-tease' } as const

export const HOVER_INTENT_DESCRIPTOR: PrimitiveDescriptor = {
  id: 'hover-intent',
  channels: ['hint', attributeChannel(HINT_PLACEMENT.attribute), attributeChannel(HINT_PLACEMENT.tease)],
  parameters: HOVER_INTENT_PARAMETERS,
  perfClass: 'compositor',
  ...REVEAL_SHARED,
}

export const ANCHORED_PREVIEW_DESCRIPTOR: PrimitiveDescriptor = {
  id: 'anchored-preview',
  channels: ['preview', attributeChannel(PREVIEW_PLACEMENT.attribute), attributeChannel(PREVIEW_PLACEMENT.tease)],
  parameters: ANCHORED_PREVIEW_PARAMETERS,
  perfClass: 'compositor',
  ...REVEAL_SHARED,
}

/** `inline-size` transitions trigger reflow every frame, so this one is classified `layout`. */
export const SEARCH_EXPAND_DESCRIPTOR: PrimitiveDescriptor = {
  id: 'search-expand',
  channels: ['expand', 'discrete', 'search-field'],
  parameters: SEARCH_EXPAND_PARAMETERS,
  perfClass: 'layout',
  ...REVEAL_SHARED,
}

/** The nine reveal names, in catalog order. `phase: 'state'` is declared where no transition implies it. */
export const REVEAL_PRESET_DESCRIPTORS: readonly PresetDescriptor[] = [
  { name: 'masked-label-swap', phase: 'state', primitive: 'label-swap' },
  { name: 'masked-label-swap-x', phase: 'state', primitive: 'label-swap' },
  { name: 'masked-label-swap-diagonal', phase: 'state', primitive: 'label-swap' },
  { name: 'hover-intent', phase: 'state', primitive: 'hover-intent' },
  { name: 'anchored-preview', phase: 'state', primitive: 'anchored-preview' },
  { name: 'anchored-preview-bottom', phase: 'state', primitive: 'anchored-preview', params: { place: 'bottom' } },
  { name: 'anchored-preview-left', phase: 'state', primitive: 'anchored-preview', params: { place: 'left' } },
  { name: 'anchored-preview-right', phase: 'state', primitive: 'anchored-preview', params: { place: 'right' } },
  { name: 'search-expand', primitive: 'search-expand' },
]
