import type { JavascriptPrimitiveDescriptor, PresetDescriptor } from '../shared/motion/descriptors.js'
import type { ParameterSchema, Preset, Primitive } from './types.js'

/**
 * A deep copy of plain data: arrays and plain objects are fresh at every depth, as a tree, so two
 * places that pointed at one array come out with one each. Scalars and functions are kept as is,
 * and so is any other object (a class instance is not data to copy and would lose its prototype).
 */
export function cloneData<T>(value: T): T {
  return copyData(value) as T
}

function copyData(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(copyData)
  if (value === null || typeof value !== 'object') return value
  const prototype: object | null = Object.getPrototypeOf(value)
  if (prototype !== Object.prototype && prototype !== null) return value
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, copyData(item)]))
}

/**
 * A row's own deep copy of a parameter schema: every spec, and every nested array and object
 * (`keywords`, `note`), is a fresh object. Every binding that turns a shared descriptor (or any
 * shared schema constant) into a registered row goes through here, so no two rows, and no row and
 * the shared descriptor module, can share a mutable spec. The shared descriptors stay plain data.
 *
 * Cloned spec by spec rather than as one graph, so two specs of one schema that point at the same
 * `keywords` array come out with an array each. (Not `structuredClone`: the IIFE bundles run in
 * hosts that lack it.)
 */
export function cloneParameters(schema: ParameterSchema): ParameterSchema {
  return Object.fromEntries(Object.entries(schema).map(([key, spec]) => [key, cloneData(spec)])) as ParameterSchema
}

/** Bind a host-driven descriptor to the web primitive's setup. */
export function javascriptFromDescriptor(
  descriptor: JavascriptPrimitiveDescriptor,
  prepare: Primitive['prepare'],
): Primitive {
  return {
    id: descriptor.id,
    renderer: 'javascript',
    channels: [...descriptor.channels],
    parameters: cloneParameters(descriptor.parameters),
    // Each row gets its own copy of the timelines on purpose: rows must never propagate by mutation.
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
  const { name, primitive, channels, track, params, cloak, phase, requiresOwnSubtree } = descriptor
  return {
    name,
    primitive,
    ...(channels ? { channels: [...channels] } : {}),
    ...(track ? { keyframes: track } : {}),
    ...(params ? { params: { ...params } } : {}),
    ...(requiresOwnSubtree ? { requiresOwnSubtree } : {}),
    ...(cloak ? { cloak } : {}),
    ...(phase ? { phase } : {}),
  }
}
