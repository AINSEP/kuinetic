// Compare the shared catalog with the public surface of each web registry.
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { register3D } from '../src/3d/index.js'
import * as advancedEntry from '../src/advanced/index.js'
import { registerAdvanced } from '../src/advanced/index.js'
import * as core from '../src/core/index.js'
import { compile } from '../src/core/compile.js'
import { parse } from '../src/core/parse.js'
import { describeEffect } from '../src/core/describe.js'
import { Registry } from '../src/core/registry.js'
import { generatedKeyframeTargets } from '../src/effects/catalog/track-css.js'
import * as effects from '../src/effects/index.js'
import { createRegistry } from '../src/effects/index.js'
import * as root from '../src/index.js'
import * as notes from '../src/notes/index.js'
import * as react from '../src/react/index.js'
import { ADVANCED_TIER_CATALOG, DEFAULT_TIER_CATALOG, THREE_D_TIER_CATALOG } from '../src/shared/catalog/index.js'
import { geometryTweenBlocks, tweenBlocks, tweenKeyframesFor } from '../src/shared/tween/tracks.js'
import { catalogBounds } from './fixtures/catalog-bounds.js'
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
  it('registers the default catalog and the pinned optional tier counts', () => {
    const registered = Object.values(tiers).map(({ registry }) => registry.names().length)
    const expected = [DEFAULT_TIER_CATALOG.presets.length, 1, 27]
    expect(registered).toEqual(expected)
    expect(registered.reduce((total, count) => total + count, 0)).toBe(expected.reduce((total, count) => total + count, 0))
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
    const presets = Object.values(tiers).map(({ catalog }) => catalog.presets.length)
    const expected = [tiers.default.registry.names().length, 1, 27]
    expect(presets).toEqual(expected)
    expect(presets.reduce((total, count) => total + count, 0)).toBe(expected.reduce((total, count) => total + count, 0))
    expect(Object.values(tiers).map(({ catalog }) => catalog.primitives.length)).toEqual([174, 1, 8])
  })

  it('describes all registered names, primitives, non-timing parameters and channel claims', () => {
    expect(COMMON_PARAMETERS).toEqual(['delay', 'duration', 'ease', 'stagger'])
    for (const { webOnlyNames, webOnlyPrimitives, extraParameters, extraChannels } of Object.values(reports)) {
      expect(webOnlyNames).toEqual([])
      expect(webOnlyPrimitives).toEqual([])
      expect(extraParameters).toEqual([])
      expect(extraChannels).toEqual([])
    }
  })
})

describe('shared catalog — alias targets and resolved defaults', () => {
  it('covers the expected number of pinned registrations per tier', () => {
    expect(Object.values(catalogDefaults).map((rows) => rows.length)).toEqual([99, 1, 27])
  })

  for (const tier of ['default', 'threeD', 'advanced'] as const) {
    it.each(catalogDefaults[tier])(`${tier}: %s resolves to %s with its pinned defaults`, (name, primitive, defaults) => {
      const effect = describeEffect(tiers[tier].registry, name)!
      expect(effect.primitive).toBe(primitive)
      expect(Object.fromEntries(effect.params.map((param) => [param.name, param.default]))).toEqual(defaults)
    })
  }
})

describe('shared catalog — validation bounds', () => {
  // Bounds as literals from the pre-change registries (fixtures/catalog-bounds.ts), not from the shared descriptors.
  const BOUNDS = ['minimum', 'maximum', 'integer', 'finite'] as const
  const registeredBounds = (registry: Registry) => {
    const found: Record<string, Record<string, unknown>> = {}
    for (const id of new Set(registry.names().map((name) => registry.resolve(name)!.preset.primitive))) {
      for (const [key, spec] of Object.entries(registry.getPrimitive(id)!.parameters)) {
        const bounds = Object.fromEntries(BOUNDS.filter((field) => spec[field] !== undefined).map((field) => [field, spec[field]]))
        if (Object.keys(bounds).length > 0) found[`${id}.${key}`] = bounds
      }
    }
    return found
  }

  for (const tier of ['default', 'threeD', 'advanced'] as const) {
    it(`${tier}: every parameter bound matches the pinned literal, and nothing else is bounded`, () => {
      expect(registeredBounds(tiers[tier].registry)).toEqual(catalogBounds[tier])
    })
  }

  it('registers audio-source.smoothing with bounds 0..0.99', () => {
    // Read off the live registry, against literals from 93d8ec3's web row, not off the fixture.
    const smoothing = tiers.advanced.registry.getPrimitive('audio-source')!.parameters.smoothing!
    expect(smoothing).toMatchObject({ default: '0.8', minimum: 0, maximum: 0.99 })
  })
})

describe('shared catalog — keyframe tracks', () => {
  it('covers every CSS-keyframes registration with fixed-track presets and two tweens', () => {
    const { registry } = tiers.default
    const css = registry.names().filter((name) => registry.resolve(name)!.primitive.renderer === 'css-keyframes')
    expect(css).toHaveLength(168)
    expect(reports.default.untracked).toEqual([])
    expect(css.filter((name) => registry.resolve(name)!.preset.keyframes !== undefined)).toHaveLength(css.length - 2)
    expect(DEFAULT_TIER_CATALOG.presets.filter(({ tweenDirection }) => tweenDirection).map(({ name }) => name))
      .toEqual(['tween', 'tween-from'])
  })

  it.each([
    ['tween', 'to', 'kui-tween-to-opacity'],
    ['tween-from', 'from', 'kui-tween-from-opacity'],
  ] as const)('%s selects the registered scalar and waypoint tracks', (name, expectedDirection, scalarTrack) => {
    const { catalog, registry } = tiers.default
    const direction = catalog.presets.find((preset) => preset.name === name)!.tweenDirection!
    expect(direction).toBe(expectedDirection)
    const animationName = (args: string) => compile(parse(`${name} ${args}`), registry, 'time').declarations['animation-name']
    expect(animationName('opacity:0.5')).toBe(scalarTrack)
    expect(tweenKeyframesFor('opacity', direction, undefined)).toBe(scalarTrack)
    expect(animationName("opacity:'0,0.5,1'")).toBe('kui-tween-keys3-opacity')
    expect(tweenKeyframesFor('opacity', direction, 3)).toBe('kui-tween-keys3-opacity')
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
    const catalogTracks = Object.values(tiers).flatMap(({ catalog }) => catalog.tracks)
    const expected = [...catalogTracks, ...tweenBlocks(), ...geometryTweenBlocks()].map(({ id }) => id)
    const compareIds = (a: string, b: string): number => {
      if (a === b) return 0
      return a < b ? -1 : 1
    }
    generated.sort(compareIds)
    expected.sort(compareIds)
    expect(generated).toEqual(expected)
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

  it('generates into 17 distinct stylesheets', () => {
    expect(new Set(targets.map(({ file }) => file)).size).toBe(17)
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
    for (const prefix of ['src/shared/shader/', 'src/shared/scene/', 'src/shared/simulation/', 'src/shared/geometry/three-d/model.ts', 'src/shared/geometry/three-d/model-descriptor.ts']) {
      expect(under(defaultGraph, prefix)).toEqual([])
    }
    expect(under(defaultGraph, 'src/shared/catalog/').sort((a, b) => a.localeCompare(b))).toEqual(['src/shared/catalog/default.ts', 'src/shared/catalog/tier.ts'])
  })

  it('the advanced tier catalog reaches the advanced families and the shared descriptor types', () => {
    expect(under(advancedGraph, 'src/shared/catalog/').sort((a, b) => a.localeCompare(b))).toEqual(['src/shared/catalog/advanced.ts', 'src/shared/catalog/tier.ts'])
    expect(under(advancedGraph, 'src/shared/motion/')).toEqual(['src/shared/motion/descriptors.ts'])
    expect(under(advancedGraph, 'src/shared/shader/')).toEqual(['src/shared/shader/options.ts'])
    expect(under(advancedGraph, 'src/shared/geometry/three-d/model-descriptor.ts')).toEqual([])
    expect(under(advancedGraph, 'src/shared/scene/').sort((a, b) => a.localeCompare(b))).toEqual(['src/shared/scene/camera.ts', 'src/shared/scene/scenes.ts'])
    expect(under(advancedGraph, 'src/shared/simulation/').sort((a, b) => a.localeCompare(b))).toEqual([
      'src/shared/simulation/audio.ts', 'src/shared/simulation/fluid.ts', 'src/shared/simulation/particles.ts',
    ])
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
