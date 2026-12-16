import { useLayoutEffect } from 'react'
import { StyleSheet, Text, unstable_TextAncestorContext, View } from 'react-native'
import type { TextLayoutEvent } from 'react-native'
import { act, create } from 'react-test-renderer'
import type { ReactTestInstance, ReactTestRenderer } from 'react-test-renderer'
import Svg, { LinearGradient, Stop, Text as SvgText } from 'react-native-svg'
import * as worklets from 'react-native-worklets'
import { Kui, useKui } from '../../src/native/index'
import type { KuiController, KuiTextProps } from '../../src/native/index'
import { answerOs } from './os'

jest.mock('react-native-reanimated', () => {
  const { useRef } = jest.requireActual('react')
  return Object.assign({ __esModule: true }, jest.requireActual('react-native-reanimated'), {
    useFrameCallback: () => useRef({ setActive: jest.fn() }).current,
  })
})

let mockFontScale = 1
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true, default: () => ({ width: 320, height: 640, scale: 2, fontScale: mockFontScale }),
}))

const trees: ReactTestRenderer[] = []
beforeEach(() => {
  mockFontScale = 1
  jest.spyOn(worklets, 'scheduleOnUI').mockImplementation((fn: (...args: unknown[]) => void, ...args: unknown[]) => fn(...args))
  jest.spyOn(worklets, 'scheduleOnRN').mockImplementation((fn: (...args: unknown[]) => void, ...args: unknown[]) => fn(...args))
})
afterEach(() => {
  act(() => trees.splice(0).forEach((tree) => tree.unmount()))
  jest.restoreAllMocks()
})

function mount(element: React.ReactElement) {
  let tree!: ReactTestRenderer
  act(() => { tree = create(element) })
  trees.push(tree)
  return tree
}

function controlled(fx: Parameters<typeof useKui>[0], initial: KuiTextProps, warn = jest.fn()) {
  let motion!: KuiController
  function Scene(props: KuiTextProps) {
    const controller = useKui(fx)
    useLayoutEffect(() => { motion = controller }, [controller])
    return <Kui.Provider reporter={{ warn }}><Kui.Text {...props} motion={controller} testID="paint-label" /></Kui.Provider>
  }
  const tree = mount(<Scene {...initial} />)
  return {
    tree,
    title: () => tree.root.findAllByType(Text).find((node) => node.props.testID === 'paint-label')!,
    update: (props: KuiTextProps) => act(() => tree.update(<Scene {...props} />)),
    seek: (p: number) => act(() => motion.seek(p)),
    clearSamples: () => act(() => { motion.samples.value = [] }),
    get elapsed() { return motion.elapsed.value },
    get progress() { return motion.progress.value },
  }
}

const place = (width: number) => ({ nativeEvent: { layout: { width, height: 48, x: 0, y: 0 } } })
function measured(...rows: [text: string, x: number, y: number, width: number][]): TextLayoutEvent {
  return { nativeEvent: { lines: rows.map(([text, x, y, width]) => ({
    text, x, y, width, height: 24, ascender: 18, descender: 6, capHeight: 16, xHeight: 12,
  })) } } as TextLayoutEvent
}

function textLayout(view: ReturnType<typeof controlled>, ...rows: Parameters<typeof measured>) {
  act(() => view.title().props.onTextLayout(measured(...rows)))
}

function bars(tree: ReactTestRenderer, effect: string) {
  return tree.root.findAllByType(View).filter((node) => node.props.testID === effect && node.props.jestAnimatedStyle)
}

function clip(node: ReturnType<typeof bars>[number]) {
  for (let parent = node.parent; parent; parent = parent.parent) {
    const style = StyleSheet.flatten(parent.props.style)
    if (style?.overflow === 'hidden') return style
  }
  throw new Error('Missing paint clip')
}

function expectAnimatedProps(node: ReactTestInstance, props: Record<string, unknown>) {
  expect(node.props.jestAnimatedProps.value).toMatchObject(props)
}

function expectOneLabel(tree: ReactTestRenderer, label: string) {
  const labelled = tree.root.findAll((node) => typeof node.type === 'string' && node.props.accessibilityLabel)
  expect(labelled.map((node) => node.props.accessibilityLabel)).toEqual([label])
  const decorations = tree.root.findAllByType(View).filter((node) => node.props.pointerEvents === 'none'
    && node.props.importantForAccessibility === 'no-hide-descendants')
  expect(decorations.length).toBeGreaterThan(0)
  expect(decorations.every((node) => node.props.accessible === false && node.props.accessibilityElementsHidden)).toBe(true)
}

it('[preset highlight-sweep] highlights two measured line boxes and replaces the clips on relayout', () => {
  const onTextLayout = jest.fn()
  const view = controlled('highlight-sweep 100ms linear', { children: 'First second', onTextLayout })
  expect(bars(view.tree, 'highlight')).toHaveLength(0)
  act(() => view.title().props.onLayout(place(100)))
  const oldLayout = view.title().props.onTextLayout
  textLayout(view, ['First ', 12, 0, 68], ['second', 5, 24, 92])
  view.seek(0.5)
  const first = bars(view.tree, 'highlight')
  expect(first).toHaveLength(2)
  expect(first[0]).toHaveAnimatedStyle({ width: 34, height: 24, backgroundColor: 'gold', opacity: 0.55 })
  expect(first[1]).toHaveAnimatedStyle({ width: 46, height: 24 })
  expect(clip(first[0]!)).toMatchObject({ overflow: 'hidden', left: 12, top: 0, width: 68, height: 24 })
  expect(clip(first[1]!)).toMatchObject({ overflow: 'hidden', left: 5, top: 24, width: 92, height: 24 })
  act(() => view.title().props.onLayout(place(220)))
  expect(bars(view.tree, 'highlight')).toHaveLength(0)
  act(() => oldLayout(measured(['stale', 0, 0, 80])))
  expect(bars(view.tree, 'highlight')).toHaveLength(0)
  textLayout(view, ['First second', 8, 0, 172])
  const fresh = bars(view.tree, 'highlight')
  expect(fresh).toHaveLength(1)
  expect(fresh[0]).toHaveAnimatedStyle({ width: 86 })
  expect(clip(fresh[0]!)).toMatchObject({ left: 8, top: 0, width: 172 })
  textLayout(view, ['First second', 6, 0, 164])
  expect(bars(view.tree, 'highlight')[0]).toHaveAnimatedStyle({ width: 82 })
  expect(onTextLayout).toHaveBeenCalledTimes(3)
})

it('[preset underline-draw] draws exactly half a two-point underline at an authored position and respects a timed handoff', () => {
  const view = controlled('highlight-sweep 100ms linear, underline-draw 100ms linear position:25% color:currentcolor at:after',
    { children: 'Underlined', style: { color: '#003366' } })
  textLayout(view, ['Underlined', 1, 0, 120])
  view.seek(0.25)
  const line = bars(view.tree, 'highlight')[0]
  expect(line).toHaveAnimatedStyle({ width: 60, height: 24, top: 0, backgroundColor: 'gold' })
  view.seek(0.75)
  expect(line).toHaveAnimatedStyle({ width: 60, height: 2, top: 5.5, backgroundColor: '#003366' })
  view.seek(1)
  expect(line).toHaveAnimatedStyle({ width: 120 })
  view.clearSamples()
  expect(line).toHaveAnimatedStyle({ width: 0, height: 24, backgroundColor: 'gold' })
})

it('[preset redaction-reveal] keeps the original accessible text under a redaction and uncovers it from the left', () => {
  const view = controlled([{ effect: 'redaction-reveal', duration: 100, ease: 'linear', on: 'manual' }], { children: 'Private text', style: { color: '#334455' } })
  expect(view.title().props.accessibilityLabel).toBe('Private text')
  expect(bars(view.tree, 'redaction')).toHaveLength(0)
  expect(view.title()).toHaveAnimatedStyle({ color: 'transparent' })
  expect(StyleSheet.flatten(view.title().props.style).opacity).not.toBe(0)
  act(() => view.title().props.onLayout(place(130)))
  const old = view.title().props.onTextLayout
  textLayout(view, ['Private text', 0, 0, 130])
  const cover = bars(view.tree, 'redaction')[0]
  expect(cover).toHaveAnimatedStyle({ width: 130, left: 0, backgroundColor: '#111', height: 24 })
  view.seek(0.5)
  expect(cover).toHaveAnimatedStyle({ width: 65, left: 65 })
  view.seek(1)
  expect(cover).toHaveAnimatedStyle({ width: 0, left: 130 })
  expect(view.title().props.children).toBe('Private text')
  expectOneLabel(view.tree, 'Private text')
  view.seek(0)
  act(() => view.title().props.onLayout(place(200)))
  act(() => old(measured(['Private text', 0, 0, 130])))
  expect(bars(view.tree, 'redaction')).toHaveLength(0)
  expect(view.title()).toHaveAnimatedStyle({ color: 'transparent' })
  expect(StyleSheet.flatten(view.title().props.style).opacity).not.toBe(0)
  expect(view.title().props.accessibilityLabel).toBe('Private text')
  textLayout(view, ['Private text', 0, 0, 145])
  expect(bars(view.tree, 'redaction')[0]).toHaveAnimatedStyle({ width: 145 })
  expect(view.title()).toHaveAnimatedStyle({ color: '#334455' })
})

it('[preset text-outline-fill] holds the measured SVG outline while the fill animates and remeasures on text scaling', () => {
  const props = { children: 'One glyph line', style: { color: '#123456', fontSize: 20, fontWeight: '700' as const,
    fontFamily: 'System', letterSpacing: 1 }, accessibilityLabel: 'Full title', maxFontSizeMultiplier: 2 }
  const view = controlled('text-outline-fill 100ms linear', props)
  const old = view.title().props.onTextLayout
  textLayout(view, ['One glyph line\n', 5, 0, 155])
  const glyph = view.tree.root.findByType(SvgText)
  expect(glyph.props).toMatchObject({ children: 'One glyph line', x: 0, y: 18, fontSize: 20, fontWeight: '700',
    stroke: 'currentColor', strokeWidth: 1, fill: 'currentColor', fontFamily: 'System', letterSpacing: 1 })
  expect(view.tree.root.findByType(Svg).props.color).toBe('#123456')
  expectAnimatedProps(glyph, { fillOpacity: 0 })
  view.seek(0.5)
  expectAnimatedProps(glyph, { fillOpacity: 0.5 })
  expect(view.title()).toHaveAnimatedStyle({ color: 'transparent' })
  expectOneLabel(view.tree, 'Full title')
  mockFontScale = 1.5
  view.update(props)
  act(() => old(measured(['stale', 0, 0, 60])))
  expect(view.tree.root.findAllByType(Svg)).toHaveLength(0)
  textLayout(view, ['One glyph', 4, 0, 145], ['line', 4, 24, 66])
  const glyphs = view.tree.root.findAllByType(SvgText)
  expect(glyphs.map(({ props }) => [props.children, props.fontSize])).toEqual([['One glyph', 30], ['line', 30]])
  expectAnimatedProps(glyphs[1]!, { fillOpacity: 0.5 })
  expectOneLabel(view.tree, 'Full title')
})

it.each([
  ['gradient-sweep 100ms linear color:red', [-128, 132], [[0.3, 0.2], [0.5, 0.7], [0.7, 0.2]], 'red'],
  ['gradient-sweep 100ms linear fill:true', [-50, 150], [[0.5, 1], [0.5, 0.2]], '#333'],
  ['gradient-shimmer 100ms linear repeat:1', [0, 220], [[0.4, 1], [0.5, 0.35], [0.6, 1]], '#333'],
])('[preset %s] paints the measured SVG gradient for', (fx, [x1, x2], stops, color) => {
  const view = controlled(fx, { children: 'Paint me', style: { color: '#333' } })
  textLayout(view, ['Paint me', 0, 0, 100])
  view.seek(0.5)
  const gradient = view.tree.root.findByType(LinearGradient)
  expectAnimatedProps(gradient, { x1: expect.closeTo(x1!), x2: expect.closeTo(x2!) })
  expect(view.tree.root.findAllByType(Stop).map(({ props }) => [props.offset, props.stopOpacity])).toEqual(stops)
  expect(view.tree.root.findAllByType(Stop).every(({ props }) => props.stopColor === color)).toBe(true)
  expect(view.tree.root.findByType(SvgText).props.fill).toBe('url(#kui-ink)')
  expectOneLabel(view.tree, 'Paint me')
})

it('keeps shimmer continuous and exposes unpainted text with OS reduced motion', () => {
  const looping = controlled('gradient-shimmer', { children: 'Shine' })
  expect(looping.progress).toBeUndefined()
  answerOs(true)
  act(() => trees.splice(0).forEach((tree) => tree.unmount()))
  const still = controlled('gradient-shimmer', { children: 'Shine', style: { color: 'blue' } })
  textLayout(still, ['Shine', 0, 0, 55])
  expect(still.tree.root.findAllByType(Svg)).toHaveLength(0)
  expect(still.title()).toHaveAnimatedStyle({ color: 'blue' })
  expect(still.title().props.accessibilityLabel).toBe('Shine')
})

it('reports invalid surfaces and preserves inline or rich text', () => {
  const reporter = { warn: jest.fn() }
  const tree = mount(<Kui.Provider reporter={reporter}>
    <Kui fx="highlight-sweep" />
    <Kui.Text fx="gradient-sweep"><Text>Rich</Text></Kui.Text>
    <unstable_TextAncestorContext.Provider value={true}>
      <Kui.Text fx="text-outline-fill">Inline</Kui.Text>
    </unstable_TextAncestorContext.Provider>
    <Kui.Text fx="underline-draw timeline:scroll">Time only</Kui.Text>
  </Kui.Provider>)
  expect(reporter.warn.mock.calls).toEqual([
    ['"highlight-sweep": no renderer for the "view" host'],
    ['"gradient-sweep": text paint requires string children'],
    ['"text-outline-fill": text paint requires a standalone Kui.Text'],
    ['"underline-draw": timeline:scroll has no native driver'],
  ])
  expect(tree.root.findAllByType(Text).map(({ props }) => props.children)).toEqual(expect.arrayContaining(['Rich', 'Inline', 'Time only']))
})

it('handles an empty line measurement and paints alongside split text and ordinary style motion', () => {
  const view = controlled('highlight-sweep 100ms linear, split-lines 100ms linear stagger:0ms, rotate-in 100ms linear angle:90deg',
    { children: 'One two' })
  textLayout(view)
  expect(bars(view.tree, 'highlight')).toHaveLength(0)
  act(() => view.title().props.onLayout(place(80)))
  textLayout(view, ['One ', 0, 0, 68], ['two', 0, 24, 40])
  view.seek(0.5)
  expect(bars(view.tree, 'highlight')).toHaveLength(2)
  const box = view.tree.root.findAllByType(View).find((node) => StyleSheet.flatten(node.props.style)?.flexGrow === 1)
  expect(box).toHaveAnimatedStyle({ transform: [{ rotate: '45deg' }] })
  expectOneLabel(view.tree, 'One two')
})

it('keeps color tweening on the text when native rectangles paint behind it', () => {
  const view = controlled('tween 100ms linear color:#c86428, highlight-sweep 100ms linear at:with',
    { children: 'Ink', style: { color: '#000000' } })
  textLayout(view, ['Ink', 0, 0, 50])
  view.seek(0.5)
  expect(view.title()).toHaveAnimatedStyle({ color: 'rgba(100, 50, 20, 1)' })
  expect(bars(view.tree, 'highlight')[0]).toHaveAnimatedStyle({ width: 25, backgroundColor: 'gold' })
})

it('crossfades the accessible text as a whole when reduced motion replaces paint', () => {
  answerOs(true)
  const view = controlled('underline-draw 100ms linear rm:crossfade', { children: 'Ink' })
  textLayout(view, ['Ink', 0, 0, 50])
  view.seek(0.5)
  const box = view.tree.root.findAllByType(View).find((node) => node.props.jestAnimatedStyle)
  expect(box).toHaveAnimatedStyle({ opacity: 0.5 })
  expect(bars(view.tree, 'underline')).toHaveLength(0)
  expect(view.title().props.accessibilityLabel).toBe('Ink')
})

it.each([['', 150, 0.5], [', rotate-in 100ms linear angle:90deg at:after', 200, 2 / 3]])(
  'refuses the split/outline pair and removes the refused step from the timeline (%s)', (next, elapsed, opacity) => {
    const warn = jest.fn()
    const view = controlled(`split-lines 300ms linear, text-outline-fill 300ms at:after${next}`,
      { children: 'One two' }, warn)
    expect(warn).toHaveBeenCalledWith('"text-outline-fill": cannot combine SVG text paint with split runs on one Kui.Text')
    textLayout(view, ['One two', 0, 0, 90])
    view.seek(0.5)
    expect(view.elapsed).toBe(elapsed)
    expect(view.title().findAllByType(Text).at(-1)).toHaveAnimatedStyle({ opacity })
    expect(view.tree.root.findAllByType(Svg)).toHaveLength(0)
  },
)
