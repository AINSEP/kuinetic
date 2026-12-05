import { View } from 'react-native'
import { nativeCatalog } from '../../src/native/index'
import type { EffectName, KuiVideoClip } from '../../src/native/index'
import { prepareDeclaration } from '../../src/native/compile/index'
import type { CompiledStep, RendererName } from '../../src/native/compile/types'
import type { Attachment } from '../../src/native/renderers'
import { buildPlan, sampleDeclaration } from '../../src/native/playhead/sample'
import { styleAt, styleSet } from '../../src/native/style'
import { ADVANCED_TIER_CATALOG, DEFAULT_TIER_CATALOG, THREE_D_TIER_CATALOG } from '../../src/shared/catalog/index'
import { normalizeFx } from '../../src/shared/fx'
import { familyCases, styleCases } from './catalog-cases'

const { existsSync } = jest.requireActual<{ existsSync(path: string): boolean }>('node:fs')

const registered = [DEFAULT_TIER_CATALOG, THREE_D_TIER_CATALOG, ADVANCED_TIER_CATALOG]
  .flatMap(({ presets }) => presets.map(({ name }) => name))
const supported = nativeCatalog.filter(({ status }) => status !== 'unsupported')
const unsupported = nativeCatalog.filter(({ status }) => status === 'unsupported')
const names = (rows: readonly { name: string }[]) => rows.map(({ name }) => name)

function requireExactly(actual: readonly string[], expected: readonly string[]) {
  const unique = new Set(actual)
  const missing = expected.filter((name) => !unique.has(name))
  const extra = actual.filter((name, i) => !expected.includes(name) || actual.indexOf(name) !== i)
  if (missing.length || extra.length) throw new Error(`Missing: ${missing.join(', ')}. Extra or duplicate: ${extra.join(', ')}.`)
}

function requireLive(name: EffectName, step: CompiledStep | undefined, renderer: RendererName, diagnostics: string[]) {
  if (step?.effect !== name || step.renderer !== renderer || step.support !== 'supported' || step.target?.kind !== 'host') {
    throw new Error(`${name} did not bind to ${renderer}. ${diagnostics.join(' ')}`)
  }
}

const part = <View />
const parts = Object.fromEntries(['front', 'back', 'content', 'anchor', 'destination', 'indicator', 'from', 'to', 'hint', 'preview',
  'field', 'source', 'label', 'section:a', 'choice:a', 'a', 'b'].map((key) => [key, part]))
const base: Attachment = { kind: 'view', styleFunction: false, parts: undefined }
const video: KuiVideoClip = { create: () => { throw new Error('Not needed to bind a clip') }, render: () => null }
const image = { uri: 'fixture:image' }
const attachment: Attachment = {
  ...base, parts, text: '12', textLines: 1, style: { backgroundColor: '#fff', borderColor: '#000', borderWidth: 1 },
  svg: { viewBox: '0 0 100 100', paths: { line: { d: 'M0 0 L100 0', pathLength: 100 } }, text: 'Line', values: [{ key: 'a', value: 3 }] },
  media: { viewBox: '0 0 100 100', image, after: image, frames: [image], destinations: { a: { x: 0, y: 0, width: 100, height: 100 } } },
  video, showcase: { media: ['a', 'b'], hotspots: { a: { x: 20, y: 30 } }, lightbox: { images: [{ key: 'a', label: 'Image', source: image }] },
    videoLightbox: { videos: [{ key: 'a', label: 'Clip', clip: video }] } },
}
const options: Partial<Record<EffectName, string>> = {
  'scroll-progress-ring': 'timeline:scroll', 'marquee-scroll-linked': 'timeline:scroll',
  'image-flight': 'destination:a', 'word-cycler': 'words:A|B', 'icon-morph': 'to:"M0 0 L0 100"',
}
const bind = (fx: string, host: Attachment) => prepareDeclaration(normalizeFx(fx)).bind(host)

it('classifies each web registration exactly once and indexes an output case for every supported name', () => {
  expect(registered).toHaveLength(346)
  expect(names(nativeCatalog)).toHaveLength(346)
  requireExactly(names(nativeCatalog), registered)
  requireExactly(names([...styleCases, ...familyCases]), names(supported))
  expect(nativeCatalog.filter(({ status }) => status === 'full')).toHaveLength(58)
  expect(nativeCatalog.filter(({ status }) => status === 'adapted')).toHaveLength(270)
  expect(unsupported).toHaveLength(18)
  for (const example of new Set(supported.map((entry) => 'example' in entry && entry.example))) {
    expect(existsSync(`examples/native/screens/${example}.tsx`)).toBe(true)
  }
  for (const suite of new Set(familyCases.map((entry) => entry.suite))) {
    expect(existsSync(`test/native/${suite}.test.tsx`)).toBe(true)
  }
})

it('rejects missing and duplicate names and a dead renderer even if the declaration resolved', () => {
  expect(() => requireExactly(['fade-up', 'fade-up'], ['fade-in', 'fade-up']))
    .toThrow('Missing: fade-in. Extra or duplicate: fade-up.')
  const { steps, diagnostics } = bind('fade-up', base)
  expect(() => requireLive('fade-up', { ...steps[0]!, renderer: null }, 'style', diagnostics)).toThrow('fade-up did not bind to style')
  expect(() => requireLive('fade-up', { ...steps[0]!, target: null }, 'style', diagnostics)).toThrow('fade-up did not bind to style')
})

function paint(compiled: ReturnType<typeof bind>, at: number, index = 0) {
  const { startMs, durationMs } = compiled.steps[index]!
  const samples = compiled.scroll ? [{ state: 'active' as const, progress: at }]
    : sampleDeclaration(buildPlan(compiled, () => {}), startMs + at * durationMs)
  return styleAt({ steps: styleSet(compiled), dir: 1, base: { opacity: 1, transform: [] } }, samples, false)
}

it.each(styleCases)('$name paints $channel at the pinned progress', ({ name, channel, expected, at, options }) => {
  const timeline = name.startsWith('scroll-') || name.startsWith('parallax-') || name === 'depth-layer' ? 'timeline:scroll' : ''
  const compiled = bind(`${name} 400ms linear ${timeline} ${options}`, base)
  requireLive(name, compiled.steps[0], 'style', compiled.diagnostics)
  const pose = paint(compiled, at)
  const observed = pose[channel] ?? (pose.transform as Record<string, unknown>[] | undefined)?.find((value) => channel in value)?.[channel]
  if (typeof expected === 'number') expect(observed).toBeCloseTo(expected, 6)
  else expect(observed).toEqual(expected)
})

it.each(familyCases)('$name binds on its $suite fixture surface', ({ name, kind, renderer }) => {
  const compiled = bind(`${name} ${options[name] ?? ''}`, { ...attachment, kind, scrollAxis: name === 'scroll-snap-x' ? 'x' : 'y' })
  requireLive(name, compiled.steps[0], renderer, compiled.diagnostics)
})

it.each(unsupported)('$name reports an explicit refusal and leaves an unrelated fade intact', (entry) => {
  if (entry.status !== 'unsupported') throw new Error('Expected an explicit refusal')
  const compiled = bind(`${entry.name} 100ms, fade-up 400ms linear at:after`, base)
  expect(compiled.steps[0]).toMatchObject({ support: 'unsupported', renderer: null, target: null })
  expect(compiled.diagnostics).toEqual([`"${entry.name}": unsupported on native (${entry.reason})`])
  requireLive('fade-up', compiled.steps[1], 'style', compiled.diagnostics)
  expect(compiled.steps[1]!.startMs).toBe(100)
  expect(paint(compiled, 0.5, 1)).toEqual({ opacity: 0.5, transform: [{ translateX: 0 }, { translateY: 12 }] })
})
