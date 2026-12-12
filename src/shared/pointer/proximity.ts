import type { JavascriptPrimitiveDescriptor, PresetDescriptor } from '../motion/descriptors.js'
import type { ParameterSchema } from '../types.js'

const proximityGlowParams: ParameterSchema = {
  duration: { type: 'time', default: '200ms', cssProperty: '--kui-duration' },
  ease: { type: 'easing', default: 'ease-out', cssProperty: '--kui-ease' },
  color: { type: 'color', default: '', cssProperty: '--kui-proximity-glow-color' },
  radius: { type: 'length', default: '220px', cssProperty: '--kui-proximity-glow-radius' },
  width: { type: 'length', default: '1px', cssProperty: '--kui-proximity-glow-width' },
  outset: { type: 'length', default: '0px', cssProperty: '--kui-proximity-glow-outset' },
}

export const PROXIMITY_FIELD_DESCRIPTOR: JavascriptPrimitiveDescriptor = {
  id: 'proximity-field',
  // Paints nothing of its own; see the file comment for why this channel exists anyway.
  channels: ['proximity'],
  parameters: {},
  timelines: ['time', 'pointer'],
  activations: ['load', 'manual'],
  defaultActivation: 'load',
  perfClass: 'continuous',
  // Continuous pointer tracking with no meaningful "shortened" form, the same policy
  // `catalog/interaction.ts`'s `pointerPrimitive` gives `tilt-3d`/`cursor-spotlight`/etc.
  reducedMotion: 'disable',
}

export const PROXIMITY_FIELD_PRESET_DESCRIPTORS = [
  { name: PROXIMITY_FIELD_DESCRIPTOR.id, phase: 'state', primitive: PROXIMITY_FIELD_DESCRIPTOR.id },
] as const satisfies readonly PresetDescriptor[]

export const PROXIMITY_GLOW_DESCRIPTOR: JavascriptPrimitiveDescriptor = {
  id: 'proximity-glow',
  // `pseudo-before`: joins the existing `::before` ownership token rather than minting a new one
  // — see the file comment's cost analysis for exactly what that refuses and what it still leaves
  // reachable.
  channels: ['pseudo-before'],
  parameters: proximityGlowParams,
  timelines: ['time'],
  activations: ['load'],
  defaultActivation: 'load',
  perfClass: 'paint',
  reducedMotion: 'shorten',
}

export const PROXIMITY_GLOW_PRESET_DESCRIPTORS = [
  { name: PROXIMITY_GLOW_DESCRIPTOR.id, phase: 'state', primitive: PROXIMITY_GLOW_DESCRIPTOR.id },
] as const satisfies readonly PresetDescriptor[]
