import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { presetFromDescriptor } from '../src/effects/catalog/descriptor-bindings.js'
import { generatedKeyframeTargets } from '../src/effects/catalog/track-css.js'
import {
  VIEW_MORPH_DESCRIPTOR,
  VIEW_SWAP_DESCRIPTOR,
  VIEW_TRANSITION_PRESET_DESCRIPTORS,
  VIEW_TRANSITION_TRACKS,
} from '../src/shared/transitions/view.js'
import { catalogRegistry } from './support/registry.js'

const viewCss = readFileSync(join(process.cwd(), 'src/css/view-transitions.css'), 'utf8')
const registry = catalogRegistry()
const blocks = generatedKeyframeTargets().find((target) => target.file === 'src/css/view-transitions.css')!.blocks

describe('view transition names', () => {
  it('describes page-morph and view-swap, in catalog order', () => {
    expect(VIEW_TRANSITION_PRESET_DESCRIPTORS.map((preset) => preset.name)).toEqual(['page-morph', 'view-swap'])
  })

  it('registers each preset as its descriptor says', () => {
    for (const descriptor of VIEW_TRANSITION_PRESET_DESCRIPTORS) {
      expect(registry.resolve(descriptor.name)!.preset, descriptor.name).toEqual(presetFromDescriptor(descriptor))
    }
    expect(registry.resolve('page-morph')!.preset).toEqual({ name: 'page-morph', primitive: 'view-morph' })
    expect(registry.resolve('view-swap')!.preset).toEqual({ name: 'view-swap', primitive: 'view-swap', phase: 'state' })
  })

  it('registers view-morph with its channel, policies and its one parameter', () => {
    const primitive = registry.getPrimitive(VIEW_MORPH_DESCRIPTOR.id)!
    expect(primitive.channels).toEqual(['view-transition-name'])
    expect(primitive.parameters).toEqual({ name: { type: 'text', default: 'auto', cssProperty: '--kui-view-transition-name' } })
    expect([primitive.supportedTimelines, primitive.supportedActivations]).toEqual([['time'], ['load', 'manual']])
    expect([primitive.defaultActivation, primitive.perfClass, primitive.reducedMotion]).toEqual(['load', 'compositor', 'disable'])
  })

  it('registers view-swap with its own channel and the registry-namespaced delay', () => {
    const primitive = registry.getPrimitive(VIEW_SWAP_DESCRIPTOR.id)!
    expect(primitive.channels).toEqual(['view-transition-run'])
    expect(Object.fromEntries(Object.entries(primitive.parameters).map(([name, spec]) => [name, spec.cssProperty]))).toEqual({
      controls: '--kui-view-swap-controls',
      attribute: '--kui-view-swap-attribute',
      value: '--kui-view-swap-value',
      values: '--kui-view-swap-values',
      type: '--kui-view-swap-type',
      delay: '--kui-view-swap-delay',
    })
    expect(primitive.parameters.attribute!.default).toBe('data-open')
    expect([primitive.supportedTimelines, primitive.supportedActivations]).toEqual([['time'], ['load', 'manual']])
    expect([primitive.defaultActivation, primitive.perfClass, primitive.reducedMotion]).toEqual(['load', 'layout', 'shorten'])
  })
})

describe('view transition keyframes in view-transitions.css', () => {
  const css: Record<string, string> = {
    'kui-vt-slide-x-out': "  @keyframes kui-vt-slide-x-out {\n      to { opacity: 0; translate: calc(-1 * var(--kui-vt-direction, 1) * var(--kui-vt-distance, 40px)) 0; filter: blur(var(--kui-vt-blur, 0px)); }\n    }",
    'kui-vt-slide-x-in': "  @keyframes kui-vt-slide-x-in {\n      from { opacity: 0; translate: calc(var(--kui-vt-direction, 1) * var(--kui-vt-distance, 40px)) 0; filter: blur(var(--kui-vt-blur, 0px)); }\n    }",
    'kui-vt-fade-out': '  @keyframes kui-vt-fade-out {\n      to {\n        opacity: 0;\n      }\n    }',
    'kui-vt-fade-in': '  @keyframes kui-vt-fade-in {\n      from {\n        opacity: 0;\n      }\n    }',
    'kui-vt-slide-out': '  @keyframes kui-vt-slide-out {\n      to {\n        opacity: 0;\n        translate: 0 calc(-1 * var(--kui-vt-distance, 40px));\n      }\n    }',
    'kui-vt-slide-in': '  @keyframes kui-vt-slide-in {\n      from {\n        opacity: 0;\n        translate: 0 var(--kui-vt-distance, 40px);\n      }\n    }',
    'kui-vt-hold': '  @keyframes kui-vt-hold {\n      from,\n      to {\n        opacity: 1;\n      }\n    }',
    'kui-vt-wipe-in': '  @keyframes kui-vt-wipe-in {\n      from {\n        clip-path: inset(0 0 100% 0);\n      }\n      to {\n        clip-path: inset(0 0 0 0);\n      }\n    }',
  }

  it('generates exactly the eight tracks, in order', () => {
    expect(Object.keys(blocks)).toEqual(Object.keys(css))
    expect(VIEW_TRANSITION_TRACKS.map((track) => track.id)).toEqual(Object.keys(css))
  })

  it.each(Object.entries(css))('%s is written byte for byte, once', (id, block) => {
    expect(blocks[id]).toBe(block)
    expect(viewCss.split(`@keyframes ${id} {`).length).toBe(2)
    expect(viewCss).toContain(block)
  })
})
