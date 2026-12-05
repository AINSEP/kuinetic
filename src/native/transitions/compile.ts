import { CSS_TIMING_PARAMETERS } from '../../shared/timing/parameters.js'
import { CURTAIN_DESCRIPTOR } from '../../shared/transitions/curtain.js'
import { VIEW_MORPH_DESCRIPTOR, VIEW_SWAP_DESCRIPTOR } from '../../shared/transitions/view.js'
import type { ParameterSchema } from '../../shared/types.js'
import type { ResolvedEffect } from '../compile/resolve.js'

const PAIRED = new Set(['page-morph', 'view-swap', VIEW_MORPH_DESCRIPTOR.id])
const DOM_OPTIONS = new Set(['controls', 'attribute', 'value', 'values', 'type', 'scenes', 'colors', 'scope', 'origin'])

export function pageParts(effect: string): readonly string[] {
  return PAIRED.has(effect) ? ['source', 'destination'] : []
}

export function pageTiming(primitive: string): ParameterSchema | undefined {
  const { duration, delay, ease } = CSS_TIMING_PARAMETERS
  if (primitive === CURTAIN_DESCRIPTOR.id) return { delay: delay!, ease: { ...ease!, default: 'ease-in-out' } }
  if (primitive === VIEW_MORPH_DESCRIPTOR.id || primitive === VIEW_SWAP_DESCRIPTOR.id) {
    return { duration: { ...duration!, default: '400ms' }, delay: delay!, ease: { ...ease!, default: 'cubic-bezier(0.4, 0, 0.2, 1)' } }
  }
}

function pageWarnings({ spec, params }: ResolvedEffect) {
  const warnings = Object.keys(spec.params).filter((key) => DOM_OPTIONS.has(key))
    .map((key) => `"${spec.name}": "${key}:" belongs to the web transition; native uses named parts and inputs.onSwap`)
  if (spec.name === 'curtain') {
    for (const phase of ['cover', 'reveal']) {
      if (!['wipe', 'fade', 'iris'].includes(params[phase]!)) {
        warnings.push(`"curtain": "${phase}:${params[phase]}" falls back to wipe on native`)
      }
    }
  }
  return warnings
}

export function preparePageRenderer(effect: ResolvedEffect) {
  const { spec, primitive } = effect
  if (spec.name === 'curtain-wipe' || primitive.id === CURTAIN_DESCRIPTOR.id || PAIRED.has(spec.name)) {
    return { renderer: 'page' as const, style: { channels: [] }, channels: [...primitive.channels, 'page-surface'], problems: pageWarnings(effect) }
  }
}
