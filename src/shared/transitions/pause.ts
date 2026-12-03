import { attributeChannel } from '../types.js'
import type { ParamSpec, ParameterSchema } from '../types.js'
import type { PresetDescriptor, PrimitiveDescriptor } from '../motion/descriptors.js'

/**
 * The pause scope: one author button holds everything beneath a container. The attribute it
 * writes, its parameters and the label each control shows are shared; animations, the event and
 * the DOM writes stay web.
 */

/** The ancestor marker a pause control writes on the container whose subtree it pauses. */
export const PAUSE_SCOPE_ATTR = 'data-kui-paused'

/** `pause:` names the control. The same parameter every effect that can be paused by a button reads. */
export const PAUSE_PARAMETER: ParamSpec = { type: 'text', default: '', cssProperty: '--kui-pause' }

/** A control, so it keeps working under reduced motion (`shorten`). */
export const PAUSE_SCOPE_DESCRIPTOR: PrimitiveDescriptor = {
  id: 'pause-scope',
  channels: [attributeChannel(PAUSE_SCOPE_ATTR)],
  parameters: {
    pause: PAUSE_PARAMETER,
    paused: { type: 'keyword', default: 'false', cssProperty: '--kui-paused', keywords: ['false', 'true'] },
  } as const satisfies ParameterSchema,
  timelines: ['time'],
  activations: ['load', 'manual'],
  perfClass: 'compositor',
  reducedMotion: 'shorten',
}

export const PAUSE_SCOPE_PRESET_DESCRIPTORS: readonly PresetDescriptor[] = [
  { name: 'pause-scope', primitive: PAUSE_SCOPE_DESCRIPTOR.id, phase: 'state' },
]

/** What a pause control shows: pressed while paused, and the word for what a click does next. */
export const pauseControlState = (paused: boolean): { pressed: string; label: string; text: string } => ({
  pressed: String(paused),
  label: 'Pause motion',
  text: paused ? 'Play' : 'Pause',
})
