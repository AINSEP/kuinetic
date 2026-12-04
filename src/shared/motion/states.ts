import type { ParameterSchema } from '../types.js'
import { SUBTREE_CHANNEL } from '../types.js'
import type { PresetDescriptor, PrimitiveDescriptor } from './descriptors.js'
import { timingParameters } from './hover.js'
import { PRESS_DESCRIPTOR, PRESS_PRESET_NAME } from './press.js'

/**
 * The state family as data: `press-depth` (its primitive and timing are in `press.ts`), `group-dim`
 * and `group-expand`. The `:active` and `:has()` selectors, the shadow knobs, `requiresOwnSubtree`
 * and the children's own transition stay in `interaction.css` and the web catalog.
 */

/**
 * `group-dim`'s one knob: how far the un-hovered members recede. `'number|percentage'` because
 * `0.4` and `40%` are one request; the union normalises to the number so the bounds hold for both.
 */
export const GROUP_DIM_PARAMETERS = {
  opacity: {
    type: 'number|percentage',
    default: '0.4',
    cssProperty: '--kui-group-dim-opacity',
    finite: true,
    minimum: 0,
    maximum: 1,
  },
} as const satisfies ParameterSchema

export const GROUP_EXPAND_PARAMETERS = {
  grow: { type: 'number', default: '4', cssProperty: '--kui-group-expand-grow', finite: true, minimum: 1 },
} as const satisfies ParameterSchema

const FACTS = {
  timelines: ['time'],
  activations: ['load'],
  // Shorten, not disable: it still lands on its end value, so no resting state is stranded.
  reducedMotion: 'shorten',
  perfClass: 'compositor',
} as const

/**
 * `group` is a channel of its own: it paints the container's children, a different box from the
 * one `data-kui-fx` sits on, so `fade-in, group-dim` composes and only a second `group-*` refuses.
 */
export const GROUP_DIM_DESCRIPTOR: PrimitiveDescriptor = {
  id: 'group-dim',
  channels: ['group'],
  parameters: { ...timingParameters('260ms'), ...GROUP_DIM_PARAMETERS },
  ...FACTS,
}

export const GROUP_EXPAND_DESCRIPTOR: PrimitiveDescriptor = {
  id: 'group-expand',
  channels: ['group', SUBTREE_CHANNEL, 'discrete'],
  parameters: { ...timingParameters('400ms'), ...GROUP_EXPAND_PARAMETERS },
  ...FACTS,
  perfClass: 'layout',
}

export const GROUP_DESCRIPTORS: readonly PrimitiveDescriptor[] = [GROUP_DIM_DESCRIPTOR, GROUP_EXPAND_DESCRIPTOR]

export const STATE_PRESET_DESCRIPTORS: readonly PresetDescriptor[] = [
  { name: PRESS_PRESET_NAME, primitive: PRESS_DESCRIPTOR.id },
  { name: 'group-dim', primitive: 'group-dim', phase: 'state' },
  { name: 'group-expand', primitive: 'group-expand', phase: 'state' },
]
