// Commit 57: the shared catalog, per tier, checked against what the web registers.
//
// The comparison reads `Registry`'s public surface and the catalog's data only (see
// `support/catalog-parity.ts`), so it does not rely on the binding code that builds web rows from
// descriptors. What the shared catalog does not describe is pinned as an explicit list of web-only
// names: a row that moves into shared shrinks a list here, and a new web-only row grows one.
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { register3D } from '../src/3d/index.js'
import * as advancedEntry from '../src/advanced/index.js'
import { registerAdvanced } from '../src/advanced/index.js'
import * as core from '../src/core/index.js'
import { describeEffect } from '../src/core/describe.js'
import { Registry } from '../src/core/registry.js'
import { generatedKeyframeTargets } from '../src/effects/catalog/track-css.js'
import * as effects from '../src/effects/index.js'
import { createRegistry } from '../src/effects/index.js'
import * as root from '../src/index.js'
import * as notes from '../src/notes/index.js'
import * as react from '../src/react/index.js'
import { ADVANCED_TIER_CATALOG, DEFAULT_TIER_CATALOG, THREE_D_TIER_CATALOG } from '../src/shared/catalog/index.js'
import { tweenBlocks } from '../src/shared/tween/tracks.js'
import { catalogDefaults } from './fixtures/catalog-defaults.js'
import { compareTier, COMMON_PARAMETERS } from './support/catalog-parity.js'

const read = (path: string) => readFileSync(join(process.cwd(), path))
const pins = JSON.parse(read('test/fixtures/shared-core-pins.json').toString('utf8')) as {
  exports: Record<string, string[]>
  css: Record<string, string>
}

const tiers = {
  default: { catalog: DEFAULT_TIER_CATALOG, registry: createRegistry() },
  threeD: { catalog: THREE_D_TIER_CATALOG, registry: register3D(new Registry()) as Registry },
  advanced: { catalog: ADVANCED_TIER_CATALOG, registry: registerAdvanced(new Registry()) as Registry },
}
const reports = {
  default: compareTier(tiers.default.catalog, tiers.default.registry),
  threeD: compareTier(tiers.threeD.catalog, tiers.threeD.registry),
  advanced: compareTier(tiers.advanced.catalog, tiers.advanced.registry),
}

describe('shared catalog — parity with the registered tiers', () => {
  it('registers the counts the plan names', () => {
    const registered = Object.values(tiers).map(({ registry }) => registry.names().length)
    expect(registered).toEqual([318, 1, 27])
    expect(registered.reduce((total, count) => total + count, 0)).toBe(346)
  })

  for (const tier of ['default', 'threeD', 'advanced'] as const) {
    it(`${tier}: every descriptor is registered and agrees (names, schemas, defaults, channels, activations, phases)`, () => {
      expect(reports[tier].unregistered).toEqual([])
      expect(reports[tier].mismatches).toEqual([])
    })

    it(`${tier}: no preset or primitive is described twice`, () => {
      const { presets, primitives } = tiers[tier].catalog
      expect(new Set(presets.map(({ name }) => name)).size).toBe(presets.length)
      expect(new Set(primitives.map(({ id }) => id)).size).toBe(primitives.length)
    })
  }

  it('counts the names and primitives that have a shared descriptor', () => {
    // The plan targets 346 shared preset descriptors. The current web-only gaps are listed below.
    const presets = Object.values(tiers).map(({ catalog }) => catalog.presets.length)
    expect(presets).toEqual([279, 0, 16])
    expect(presets.reduce((total, count) => total + count, 0)).toBe(295)
    expect(Object.values(tiers).map(({ catalog }) => catalog.primitives.length)).toEqual([141, 0, 0])
  })

  it('lists the default-tier names that stay web-only', () => {
    expect(reports.default.webOnlyNames).toEqual([
      'accordion-height',
      'background',
      'bg',
      'carousel-loop',
      'carousel-stack',
      'count-compact',
      'count-currency',
      'count-down',
      'count-percent',
      'count-up',
      'hamburger-to-x',
      'horizontal-scroll',
      'image-flight',
      'line-boil',
      'number-formatting',
      'odometer-roll',
      'pin-section',
      'pin-spacer',
      'pin-until',
      'play-to-pause',
      'plus-to-minus',
      'proximity-field',
      'proximity-glow',
      'scroll-progress',
      'scroll-snap-x',
      'scroll-snap-y',
      'scroll-spy',
      'scrollytelling-step',
      'sequence-scrub',
      'slat-assemble',
      'smooth-scroll-to',
      'stacking-cards',
      'tab-indicator-slide',
      'tween',
      'tween-from',
      'video',
      'video-backdrop',
      'video-hero',
      'video-scrub',
    ])
  })

  it('lists the default-tier primitives that stay web-only', () => {
    expect(reports.default.webOnlyPrimitives).toEqual([
      'background-media',
      'spatial-ring',
      'slideshow',
      'spatial-row',
      'spatial-stack',
      'compare',
      'count',
      'cursor-spotlight',
      'device-frame',
      'horizontal-track',
      'hotspots',
      'image-flight',
      'lightbox',
      'line-boil',
      'number-tokens',
      'count-odometer',
      'pin',
      'proximity-field',
      'proximity-glow',
      'scroll-progress',
      'scroll-snap',
      'scroll-spy',
      'scroll-story',
      'media-scrub',
      'slat-assemble',
      'slow-mo',
      'smooth-scroll',
      'tween',
      'tween-from',
      'video',
      'youtube',
    ])
  })

  it('lists the 3D and advanced names and primitives that stay web-only', () => {
    expect(reports.threeD.webOnlyNames).toEqual(['model-3d'])
    expect(reports.threeD.webOnlyPrimitives).toEqual(['model-3d'])
    expect(reports.advanced.webOnlyNames).toEqual([
      'audio-mic',
      'audio-reactive',
      'audio-source',
      'camera-layer',
      'camera-scene',
      'cursor-fluid',
      'fluid-cursor',
      'fluid-trail',
      'particle-dissolve',
      'scene',
      'scene-step',
    ])
    expect(reports.advanced.webOnlyPrimitives).toEqual([
      'audio-source',
      'camera-layer',
      'camera-scene',
      'fluid-trail',
      'shaders',
      'particle-dissolve',
      'scene',
      'scene-step',
    ])
  })

  it('names what the web adds to a descriptor: timing parameters, press options, extra channels', () => {
    expect(COMMON_PARAMETERS).toEqual(['delay', 'duration', 'ease', 'stagger'])
    expect(reports.default.extraParameters).toEqual(['press.depth', 'press.color'])
    expect(reports.default.extraChannels).toEqual([
      'hover-intent: +attr:data-kui-hint-place',
      'hover-intent: +attr:data-kui-hint-tease',
      'anchored-preview: +attr:data-kui-preview-place',
      'anchored-preview: +attr:data-kui-preview-tease',
      'typewriter: +subtree',
      'scramble-text: +subtree',
      'word-cycler: +subtree',
      'split-text: +subtree',
      'split-text-motion: +subtree',
    ])
  })
})

describe('shared catalog — alias targets and resolved defaults on main', () => {
  for (const tier of ['default', 'threeD', 'advanced'] as const) {
    it.each(catalogDefaults[tier])(`${tier}: %s resolves to %s with its pinned defaults`, (name, primitive, defaults) => {
      const effect = describeEffect(tiers[tier].registry, name)!
      expect(effect.primitive).toBe(primitive)
      expect(Object.fromEntries(effect.params.map((param) => [param.name, param.default]))).toEqual(defaults)
    })
  }
})

describe('shared catalog — keyframe tracks', () => {
  it('gives a shared track to 158 of the 165 css-keyframes registrations', () => {
    const { registry } = tiers.default
    const css = registry.names().filter((name) => registry.resolve(name)!.primitive.renderer === 'css-keyframes')
    expect(css).toHaveLength(165)
    expect(reports.default.untracked).toEqual([
      'motion-path/kui-motion-travel',
      'path-arc/kui-motion-travel',
      'path-loop/kui-motion-travel',
      'path-swoop/kui-motion-travel',
      'path-wave/kui-motion-travel',
      'tween/undefined',
      'tween-from/undefined',
    ])
    expect(css.length - reports.default.untracked.length).toBe(158)
  })

  it('has bare shared tracks for presets the stylesheet binds to a keyframe itself', () => {
    expect(reports.default.stylesheetBound).toEqual([
      'shine-sweep',
      'split-flap',
      'beam-border',
      'icon-wiggle',
      'icon-spin',
      'icon-bounce',
      'beam-border-auto',
    ])
    const ids = new Set(DEFAULT_TIER_CATALOG.tracks.map(({ id }) => id))
    for (const name of reports.default.stylesheetBound) {
      expect(ids.has(DEFAULT_TIER_CATALOG.presets.find((preset) => preset.name === name)!.track!)).toBe(true)
    }
  })

  it('shares one keyframe ident between the meter ring and the scroll ring, in different stylesheets', () => {
    const ids = DEFAULT_TIER_CATALOG.tracks.map(({ id }) => id)
    expect(ids.filter((id, index) => ids.indexOf(id) !== index)).toEqual(['kui-progress-ring'])
  })

  it('accounts for every generated block: a catalog track or a tween block, and nothing else', () => {
    const generated = generatedKeyframeTargets().flatMap(({ blocks }) => Object.keys(blocks))
    const expected = [...DEFAULT_TIER_CATALOG.tracks.map(({ id }) => id), ...tweenBlocks().map(({ id }) => id)]
    expect(Object.values(tiers).map(({ catalog }) => catalog.tracks.length)).toEqual([179, 0, 0])
    expect(generated).toHaveLength(251)
    expect(new Set(generated)).toEqual(new Set(expected))
    expect(tweenBlocks()).toHaveLength(72)
  })
})

describe('shared catalog — CSS bytes', () => {
  const targets = generatedKeyframeTargets()

  for (const { file, blocks } of targets) {
    it(`${file} holds every regenerated block verbatim and matches its pinned hash`, () => {
      const bytes = read(file)
      const text = bytes.toString('utf8')
      expect(Object.values(blocks).filter((block) => !text.includes(block))).toEqual([])
      expect(createHash('sha256').update(bytes).digest('hex')).toBe(pins.css[file])
    })
  }

  it('generates into 16 distinct stylesheets', () => {
    expect(new Set(targets.map(({ file }) => file)).size).toBe(16)
  })
})

describe('shared catalog — public exports', () => {
  const entries: Record<string, object> = {
    'src/index.ts': root,
    'src/core/index.ts': core,
    'src/effects/index.ts': effects,
    'src/advanced/index.ts': advancedEntry,
    'src/notes/index.ts': notes,
    'src/react/index.ts': react,
  }
  for (const [label, namespace] of Object.entries(entries)) {
    it(`${label} still exports exactly the pinned names, and none of the catalog's`, () => {
      expect(new Set(Object.keys(namespace))).toEqual(new Set(pins.exports[label]))
      expect(Object.keys(namespace).filter((name) => name.endsWith('_TIER_CATALOG'))).toEqual([])
    })
  }
})

/** Every `src` module a file reaches through relative `from '...'` imports (types included). */
function reachable(entry: string): Set<string> {
  const seen = new Set<string>()
  const queue = [resolve(process.cwd(), entry)]
  while (queue.length) {
    const file = queue.pop()!
    if (seen.has(file)) continue
    seen.add(file)
    const source = readFileSync(file, 'utf8')
    for (const [, specifier] of source.matchAll(/from '(\.[^']*)'/g)) {
      const base = resolve(dirname(file), specifier!.replace(/\.js$/, ''))
      const target = [`${base}.ts`, `${base}.tsx`, join(base, 'index.ts')].find((candidate) => existsSync(candidate))
      if (target) queue.push(target)
    }
  }
  return new Set([...seen].map((file) => relative(process.cwd(), file)))
}
const under = (files: Set<string>, prefix: string) => [...files].filter((file) => file.startsWith(prefix))

describe('shared catalog — independent tiers', () => {
  const defaultGraph = reachable('src/shared/catalog/default.ts')
  const advancedGraph = reachable('src/shared/catalog/advanced.ts')

  it('the default tier catalog reaches no 3D or advanced descriptor', () => {
    for (const prefix of ['src/shared/shader/', 'src/shared/scene/', 'src/shared/simulation/', 'src/shared/geometry/three-d/model.ts']) {
      expect(under(defaultGraph, prefix)).toEqual([])
    }
    expect(under(defaultGraph, 'src/shared/catalog/').sort((a, b) => a.localeCompare(b))).toEqual(['src/shared/catalog/default.ts', 'src/shared/catalog/tier.ts'])
  })

  it('the advanced tier catalog reaches only the shader options and the shared descriptor types', () => {
    expect(under(advancedGraph, 'src/shared/catalog/').sort((a, b) => a.localeCompare(b))).toEqual(['src/shared/catalog/advanced.ts', 'src/shared/catalog/tier.ts'])
    expect(under(advancedGraph, 'src/shared/motion/')).toEqual(['src/shared/motion/descriptors.ts'])
    expect(under(advancedGraph, 'src/shared/shader/')).toEqual(['src/shared/shader/options.ts'])
  })

  it('the web default entries reach no 3D or advanced module', () => {
    for (const entry of ['src/index.ts', 'src/core/index.ts', 'src/effects/index.ts']) {
      const graph = reachable(entry)
      expect(under(graph, 'src/advanced/')).toEqual([])
      expect(under(graph, 'src/3d/')).toEqual([])
      expect(under(graph, 'src/shared/catalog/')).toEqual([])
    }
  })
})
