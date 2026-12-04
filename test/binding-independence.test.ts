// A registered row owns its data: nothing a caller does to one row, through the registry's public
// `getPrimitive`/`resolve`, may reach a sibling row, another registry, the exported catalog row it
// was registered from, or the shared descriptor behind that.
import { readdirSync } from 'node:fs'
import { beforeAll, describe, expect, it } from 'vitest'
import { register3D } from '../src/3d/index.js'
import { registerAdvanced } from '../src/advanced/index.js'
import { cloneData } from '../src/core/descriptor-bindings.js'
import { Registry } from '../src/core/registry.js'
import type { Preset, Primitive } from '../src/core/types.js'
import { createRegistry } from '../src/effects/index.js'
import { TWEEN_PRIMITIVES } from '../src/effects/tween/index.js'
import { SCROLL_PROGRESS_DESCRIPTOR, PIN_DESCRIPTOR } from '../src/shared/scroll/mechanics.js'
import { SHADERS_PRESETS } from '../src/shared/shader/options.js'
import { TWEEN_DESCRIPTOR, TWEEN_FROM_DESCRIPTOR } from '../src/shared/tween/descriptors.js'

const SCROLL = ['scroll-progress', 'horizontal-track', 'media-scrub', 'scroll-spy', 'scroll-snap']

const primitive = (registry: Registry, id: string): Primitive => registry.getPrimitive(id)!
/** The same row with its spec objects made writable, as a careless caller would see them. */
const writable = (row: Primitive) => row as unknown as {
  parameters: Record<string, { default: string; keywords: string[] }>
  supportedTimelines: string[]
}
const snapshot = (value: unknown) => JSON.stringify(value)

describe('registered rows own their parameter specs', () => {
  it('mutating a tween row leaves tween-from and the shared descriptors untouched', () => {
    const registry = createRegistry()
    const sibling = primitive(registry, 'tween-from')
    const before = snapshot([sibling.parameters, sibling.supportedTimelines])
    const sharedBefore = snapshot([TWEEN_DESCRIPTOR, TWEEN_FROM_DESCRIPTOR])

    const row = writable(primitive(registry, 'tween'))
    row.parameters.toggle!.default = 'true'
    row.parameters.origin!.keywords.push('diagonal')
    row.parameters.toggle!.keywords.length = 0
    row.supportedTimelines.push('pointer')

    expect(snapshot([sibling.parameters, sibling.supportedTimelines])).toBe(before)
    expect(snapshot([TWEEN_DESCRIPTOR, TWEEN_FROM_DESCRIPTOR])).toBe(sharedBefore)
    expect(writable(sibling).parameters.toggle!.default).toBe('false')
    expect(writable(sibling).parameters.origin!.keywords).not.toContain('diagonal')
    expect(writable(sibling).parameters.toggle!.keywords).toEqual(['true', 'false'])
    expect(writable(sibling).supportedTimelines).toEqual(['time', 'view', 'scroll', 'pin'])
  })

  it('mutating one scroll primitive leaves the other four and the shared descriptors untouched', () => {
    const registry = createRegistry()
    const siblings = SCROLL.slice(1).map((id) => primitive(registry, id))
    const before = snapshot(siblings.map((row) => [row.parameters, row.supportedTimelines]))
    const sharedBefore = snapshot([SCROLL_PROGRESS_DESCRIPTOR, PIN_DESCRIPTOR])

    // `target` and `scope` are on all five rows, so each mutation has four siblings to leak into.
    const row = writable(primitive(registry, 'scroll-progress'))
    row.parameters.target!.default = 'section'
    row.parameters.scope!.keywords.push('viewport')
    row.supportedTimelines.length = 0

    expect(snapshot(siblings.map((r) => [r.parameters, r.supportedTimelines]))).toBe(before)
    expect(snapshot([SCROLL_PROGRESS_DESCRIPTOR, PIN_DESCRIPTOR])).toBe(sharedBefore)
    for (const sibling of siblings.map(writable)) {
      expect(sibling.parameters.target!.default).toBe('')
      expect(sibling.parameters.scope!.keywords).toEqual(['self', 'page'])
      expect(sibling.supportedTimelines.length).toBeGreaterThan(0)
    }
  })

  it('mutating one registry reaches neither a fresh registry nor the exported catalog rows', () => {
    const first = createRegistry()
    const row = writable(primitive(first, 'tween'))
    row.parameters.origin!.default = 'MUTATED'
    row.parameters.origin!.keywords.push('MUTATED')
    row.supportedTimelines.push('pointer')

    const exported = TWEEN_PRIMITIVES.find((p) => p.id === 'tween')!
    for (const other of [writable(primitive(createRegistry(), 'tween')), writable(exported)]) {
      expect(other.parameters.origin!.default).not.toBe('MUTATED')
      expect(other.parameters.origin!.keywords).not.toContain('MUTATED')
      expect(other.supportedTimelines).not.toContain('pointer')
    }
  })

  it('mutating a preset in one registry reaches neither a fresh registry nor the shared presets', () => {
    const sharedBefore = snapshot(SHADERS_PRESETS)
    const preset = (registerAdvanced(new Registry()) as Registry).resolve('shader-displace')!.preset
    const fresh = (registerAdvanced(new Registry()) as Registry).resolve('shader-displace')!.preset
    const before = snapshot(fresh)
    preset.params!.mode = 'MUTATED'

    expect(snapshot(fresh)).toBe(before)
    expect(snapshot(SHADERS_PRESETS)).toBe(sharedBefore)
  })
})

/** Every array and plain object reachable from `value`: the data a row owns. */
function* dataObjects(value: unknown, seen = new Set<object>()): Generator<object> {
  if (typeof value !== 'object' || value === null || seen.has(value)) return
  const prototype = Object.getPrototypeOf(value) as unknown
  if (!Array.isArray(value) && prototype !== Object.prototype && prototype !== null) return
  seen.add(value)
  yield value
  for (const item of Object.values(value)) yield* dataObjects(item, seen)
}

/** Every module's exports under `src/<dir>`, test files excluded. */
async function loadModules(...dirs: string[]): Promise<Record<string, Record<string, unknown>>> {
  const root = new URL('../src/', import.meta.url)
  const files = dirs.flatMap((dir) =>
    (readdirSync(new URL(`${dir}/`, root), { recursive: true }) as string[])
      .filter((file) => file.endsWith('.ts') && !file.endsWith('.d.ts') && !file.endsWith('.test.ts') && !file.includes('__tests__'))
      .map((file) => `${dir}/${file}`),
  )
  const loaded = await Promise.all(files.map(async (file) => [file, (await import(new URL(file, root).href)) as Record<string, unknown>] as const))
  return Object.fromEntries(loaded)
}

/** Records which owner first reached each data object, and every object a second owner reaches. */
function ownership() {
  const owner = new Map<object, string>()
  const clashes: string[] = []
  const claim = (value: unknown, name: string) => {
    for (const object of dataObjects(value)) {
      const previous = owner.get(object)
      if (previous === undefined) owner.set(object, name)
      else if (previous !== name) clashes.push(`${previous} <-> ${name}`)
    }
  }
  return { owner, clashes, claim }
}

/** Every exported `*_PRIMITIVE`/`*_PRIMITIVES` row of the given modules, once each by identity. */
function exportedRows(modules: Record<string, Record<string, unknown>>): Set<Primitive> {
  const values = Object.values(modules)
    .flatMap((exports) => Object.entries(exports))
    .filter(([name]) => /_PRIMITIVES?$/.test(name))
    .flatMap(([, value]) => [value].flat() as unknown[])
  return new Set(values.filter((row): row is Primitive => row !== null && typeof row === 'object' && 'renderer' in row))
}

describe('no registered row shares a data object with anything else', () => {
  let sharedModules: Record<string, Record<string, unknown>> = {}
  let webModules: Record<string, Record<string, unknown>> = {}
  beforeAll(async () => {
    sharedModules = await loadModules('shared')
    webModules = await loadModules('core', 'effects', 'showcase', '3d', 'advanced')
  }, 60_000)

  it('across every row, preset and registry of every tier, and every src/shared export', () => {
    const registries: [string, Registry][] = [
      ['default', createRegistry()],
      ['default#2', createRegistry()],
      ['threeD', register3D(new Registry()) as Registry],
      ['advanced', registerAdvanced(new Registry()) as Registry],
    ]
    const { owner, clashes, claim } = ownership()

    // The shared modules are one owner: they may reuse each other's data, a row may not reuse any.
    for (const exports of Object.values(sharedModules)) claim(exports, 'src/shared')
    expect(Object.keys(sharedModules).length).toBeGreaterThan(100)
    const sharedObjects = owner.size

    let rows = 0
    for (const [tier, registry] of registries) {
      const presets = registry.names().map((name) => registry.resolve(name)!.preset as Preset)
      for (const id of new Set(presets.map((preset) => preset.primitive))) {
        claim(primitive(registry, id), `${tier}:primitive:${id}`)
        rows += 1
      }
      for (const preset of presets) claim(preset, `${tier}:preset:${preset.name}`)
    }

    expect(rows).toBeGreaterThan(300)
    expect(owner.size - sharedObjects).toBeGreaterThan(5000)
    expect(clashes).toEqual([])
  })

  // The exported catalog rows (`TWEEN_PRIMITIVES` and every other `*_PRIMITIVE(S)` a web module
  // exports) are bound from the same shared descriptors, so they are held to the same rule.

  it('across every exported web catalog row and every src/shared export', () => {
    const { clashes, claim } = ownership()
    for (const exports of Object.values(sharedModules)) claim(exports, 'src/shared')

    // A row re-exported under two names is still one row: each object is claimed once, by identity.
    const rows = exportedRows(webModules)
    for (const [index, row] of [...rows].entries()) claim(row, `export#${index}:${row.id}`)

    expect(rows.size).toBeGreaterThan(150)
    expect([...rows].map((row) => row.id)).toEqual(expect.arrayContaining(['tween', 'tween-from', ...SCROLL]))
    expect(clashes).toEqual([])
  })
})

describe('cloneData', () => {
  it('copies arrays and plain objects as a tree, and keeps everything else as is', () => {
    const shared = ['a', 'b']
    const bare = Object.assign(Object.create(null) as Record<string, unknown>, { list: shared })
    const instance = new Date(0)
    const run = () => 'ran'
    const source = { one: shared, two: shared, bare, instance, run, n: -0, missing: undefined }

    const copy = cloneData(source)

    expect(copy).toEqual(source)
    expect(copy.one).not.toBe(shared)
    expect(copy.two).not.toBe(copy.one)
    expect(copy.bare).not.toBe(bare)
    expect(copy.bare.list).not.toBe(shared)
    expect(copy.instance).toBe(instance)
    expect(copy.run).toBe(run)
    expect(Object.is(copy.n, -0)).toBe(true)
    expect('missing' in copy).toBe(true)
  })
})
