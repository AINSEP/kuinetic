import type { JavascriptPrimitiveDescriptor, PresetDescriptor } from '../shared/motion/descriptors.js'
import type { Preset, Primitive } from './types.js'

/** Bind a host-driven descriptor to the web primitive's setup. */
export function javascriptFromDescriptor(
  descriptor: JavascriptPrimitiveDescriptor,
  prepare: Primitive['prepare'],
): Primitive {
  return {
    id: descriptor.id,
    renderer: 'javascript',
    channels: [...descriptor.channels],
    parameters: descriptor.parameters,
    supportedTimelines: [...descriptor.timelines],
    supportedActivations: [...descriptor.activations],
    defaultActivation: descriptor.defaultActivation,
    perfClass: descriptor.perfClass,
    reducedMotion: descriptor.reducedMotion,
    prepare,
  }
}

/** Bind a preset to the web registry. Fixed track IDs are stylesheet keyframe names. */
export function presetFromDescriptor(descriptor: PresetDescriptor): Preset {
  const { name, primitive, track, params, cloak, phase, requiresOwnSubtree } = descriptor
  return {
    name,
    primitive,
    ...(track ? { keyframes: track } : {}),
    ...(params ? { params: { ...params } } : {}),
    ...(requiresOwnSubtree ? { requiresOwnSubtree } : {}),
    ...(cloak ? { cloak } : {}),
    ...(phase ? { phase } : {}),
  }
}
