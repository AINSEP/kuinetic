import type { Registry } from '../../src/core/registry.js'
import type { Primitive } from '../../src/core/types.js'
import type { TierCatalog } from '../../src/shared/motion/descriptors.js'
import type { PresetDescriptor, PrimitiveDescriptor } from '../../src/shared/motion/descriptors.js'
import { timingProperty } from '../../src/shared/naming.js'

/**
 * Compare one tier's shared catalog against the registry the web builds for it.
 *
 * Reads only `Registry`'s public surface (`names`, `resolve`, `getPrimitive`) and the catalog's own
 * data, so it does not go through any of the web binding code that builds rows from descriptors.
 * Every list it returns is a list of disagreements: an empty list is parity.
 *
 * The registry namespaces the three timing parameters per primitive (`--kui-<id>-duration`), so a
 * descriptor's timing spec is expected under that name; every other spec must match as written.
 * Fields a descriptor leaves out are not compared.
 */
const TIMING = ['duration', 'delay', 'ease']

/** The registry's parameters that no descriptor declares: the web's shared timing set. */
export const COMMON_PARAMETERS = ['delay', 'duration', 'ease', 'stagger']

export interface TierReport {
  /** Registered names with no shared preset descriptor. */
  readonly webOnlyNames: string[]
  /** Registered primitive ids with no shared primitive descriptor. */
  readonly webOnlyPrimitives: string[]
  /** Descriptor names or ids the registry does not have. */
  readonly unregistered: string[]
  /** Human-readable disagreements on a name both sides have. */
  readonly mismatches: string[]
  /** Registered css-keyframes names with neither a fixed shared track nor a shared tween direction. */
  readonly untracked: string[]
  /** Registry parameters beyond the descriptor's, other than the shared timing set. */
  readonly extraParameters: string[]
  /** Channels the web registers beyond the descriptor's (`id: +channel`). */
  readonly extraChannels: string[]
  /** Names whose descriptor has a track but whose registered preset names no keyframes (the stylesheet binds it). */
  readonly stylesheetBound: string[]
}

type Facts = Pick<TierReport, 'mismatches' | 'extraParameters' | 'extraChannels' | 'stylesheetBound'>

function agree(facts: Facts, label: string, actual: unknown, expected: unknown): void {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    facts.mismatches.push(`${label}: ${JSON.stringify(actual)} !== ${JSON.stringify(expected)}`)
  }
}

function comparePreset(facts: Facts, registry: Registry, descriptor: PresetDescriptor): void {
  const resolved = registry.resolve(descriptor.name)
  if (!resolved) return
  const { name } = descriptor
  const { preset } = resolved
  agree(facts, `${name} primitive`, preset.primitive, descriptor.primitive)
  if (preset.keyframes === undefined && descriptor.track) facts.stylesheetBound.push(name)
  else agree(facts, `${name} keyframes`, preset.keyframes, descriptor.track)
  agree(facts, `${name} params`, preset.params, descriptor.params)
  agree(facts, `${name} cloak`, preset.cloak ?? false, descriptor.cloak ?? false)
  agree(facts, `${name} phase`, preset.phase, descriptor.phase)
  if (descriptor.requiresOwnSubtree !== undefined) agree(facts, `${name} subtree`, preset.requiresOwnSubtree, descriptor.requiresOwnSubtree)
}

function compareParameters(facts: Facts, primitive: Primitive, descriptor: PrimitiveDescriptor): void {
  const { id } = descriptor
  for (const [key, spec] of Object.entries(descriptor.parameters)) {
    const cssProperty = TIMING.includes(key) ? timingProperty(id, key) : spec.cssProperty
    agree(facts, `${id} parameter ${key}`, primitive.parameters[key], { ...spec, cssProperty })
  }
  for (const key of Object.keys(primitive.parameters)) {
    if (!(key in descriptor.parameters) && !COMMON_PARAMETERS.includes(key)) facts.extraParameters.push(`${id}.${key}`)
  }
}

function comparePrimitive(facts: Facts, registry: Registry, descriptor: PrimitiveDescriptor): void {
  const primitive = registry.getPrimitive(descriptor.id)
  if (!primitive) return
  const { id, channels } = descriptor
  agree(facts, `${id} channels`, primitive.channels.slice(0, channels.length), channels)
  for (const channel of primitive.channels.slice(channels.length)) facts.extraChannels.push(`${id}: +${channel}`)
  if (descriptor.timelines) agree(facts, `${id} timelines`, primitive.supportedTimelines, descriptor.timelines)
  if (descriptor.activations) agree(facts, `${id} activations`, primitive.supportedActivations, descriptor.activations)
  if (descriptor.defaultActivation) agree(facts, `${id} default activation`, primitive.defaultActivation, descriptor.defaultActivation)
  if (descriptor.reducedMotion) agree(facts, `${id} reducedMotion`, primitive.reducedMotion, descriptor.reducedMotion)
  if (descriptor.perfClass) agree(facts, `${id} perfClass`, primitive.perfClass, descriptor.perfClass)
  compareParameters(facts, primitive, descriptor)
}

export function compareTier(catalog: TierCatalog, registry: Registry): TierReport {
  const facts: Facts = { mismatches: [], extraParameters: [], extraChannels: [], stylesheetBound: [] }
  for (const descriptor of catalog.presets) comparePreset(facts, registry, descriptor)
  for (const descriptor of catalog.primitives) comparePrimitive(facts, registry, descriptor)

  const names = registry.names()
  const presetNames = new Set(catalog.presets.map(({ name }) => name))
  const primitiveIds = new Set(catalog.primitives.map(({ id }) => id))
  const trackIds = new Set(catalog.tracks.map(({ id }) => id))
  const tweenNames = new Set(catalog.presets.filter(({ tweenDirection }) => tweenDirection !== undefined).map(({ name }) => name))
  const resolved = names.map((name) => ({ name, ...registry.resolve(name)! }))
  const registeredIds = [...new Set(resolved.map(({ preset }) => preset.primitive))]
  const css = resolved.filter(({ primitive }) => primitive.renderer === 'css-keyframes')
  return {
    ...facts,
    webOnlyNames: names.filter((name) => !presetNames.has(name)),
    webOnlyPrimitives: registeredIds.filter((id) => !primitiveIds.has(id)),
    unregistered: [
      ...[...presetNames].filter((name) => !registry.has(name)),
      ...[...primitiveIds].filter((id) => !registry.getPrimitive(id)),
    ],
    untracked: css
      .filter(({ name, preset }) => preset.keyframes ? !trackIds.has(preset.keyframes) : !tweenNames.has(name))
      .map(({ name, preset }) => `${name}/${preset.keyframes}`),
  }
}
