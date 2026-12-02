import type { ParameterSchema } from '../types.js'
import type { PrimitiveDescriptor } from './descriptors.js'

/**
 * Press depth, the part a second renderer can reuse: the primitive's claim on `scale` and
 * `shadow`, how far it sinks, and how quickly. The shadow (`depth`, `color`), the `:active`
 * selector and the `box-shadow` transition are web and stay in `interaction-states.ts` and
 * `interaction.css`.
 */

export const PRESS_PRESET_NAME = 'press-depth'

export const PRESS_PARAMETERS = {
  scale: { type: 'number', default: '0.96', cssProperty: '--kui-press-scale', finite: true, minimum: 0 },
} as const satisfies ParameterSchema

export const PRESS_DESCRIPTOR: PrimitiveDescriptor = {
  id: 'press',
  channels: ['scale', 'shadow'],
  parameters: PRESS_PARAMETERS,
}

/** Past about 120ms a button reads as sluggish rather than pressed. */
export const PRESS_TIMING = { duration: '120ms', ease: 'ease-out' } as const
