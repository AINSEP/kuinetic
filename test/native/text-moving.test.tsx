import { useLayoutEffect } from 'react'
import type { ReactElement } from 'react'
import { ScrollView, StyleSheet, Text, unstable_TextAncestorContext, View } from 'react-native'
import { act, create } from 'react-test-renderer'
import type { ReactTestRenderer } from 'react-test-renderer'
import Animated from 'react-native-reanimated'
import * as worklets from 'react-native-worklets'
import { Kui, useKui } from '../../src/native/index'
import type { KuiController, KuiTextProps } from '../../src/native/index'
import { answerOs } from './os'

const mockAxisMappers = jest.fn()
const mockFrames = new Set<{ read(info: { timeSincePreviousFrame: number }): void; active: boolean }>()
jest.mock('react-native-reanimated', () => {
  const { useRef } = jest.requireActual('react')
  const actual = jest.requireActual('react-native-reanimated')
  return {
    __esModule: true, ...actual,
    useAnimatedProps: (...args: unknown[]) => {
      mockAxisMappers()
      return actual.useAnimatedProps(...args)
    },
    useFrameCallback(read: (info: object) => void) {
      const frame = useRef({ read, active: false, setActive(active: boolean) { this.active = active } }).current
      frame.read = read
      mockFrames.add(frame)
      return frame
    },
  }
})

const trees: ReactTestRenderer[] = []
beforeEach(() => {
  mockFrames.clear()
  mockAxisMappers.mockClear()
  jest.spyOn(worklets, 'scheduleOnUI').mockImplementation((fn: (...args: unknown[]) => void, ...args: unknown[]) => fn(...args))
})
afterEach(() => {
  act(() => trees.splice(0).forEach((tree) => tree.unmount()))
  jest.restoreAllMocks()
})

function mount(element: ReactElement) {
  let tree!: ReactTestRenderer
  act(() => { tree = create(element) })
  trees.push(tree)
  return tree
}

function label(tree: ReactTestRenderer, id = 'moving') {
  return tree.root.findAllByType(Text).find(({ props }) => props.testID === id)!
}

function controlled(fx: Parameters<typeof useKui>[0], initial: KuiTextProps) {
  let motion!: KuiController
  function Scene(props: KuiTextProps) {
    const controller = useKui(fx)
    useLayoutEffect(() => { motion = controller }, [controller])
    return <Kui.Text {...props} testID="moving" motion={controller} />
  }
  const tree = mount(<Scene {...initial} />)
  return {
    tree, label: () => label(tree),
    seek: (progress: number) => act(() => motion.seek(progress)),
    clearSamples: () => act(() => { motion.samples.value = [] }),
    update: (props: KuiTextProps) => act(() => tree.update(<Scene {...props} />)),
    get progress() { return motion.progress.value },
  }
}

function axis(tree: ReactTestRenderer) {
  return label(tree).props.jestAnimatedProps.value.fontVariationSettings
}

const layout = (width: number) => ({ nativeEvent: { layout: { x: 0, y: 0, height: 24, width } } })
const rail = (tree: ReactTestRenderer) => tree.root.findAllByType(View).find(({ props }) =>
  StyleSheet.flatten(props.style)?.flexDirection === 'row')!
const clip = (tree: ReactTestRenderer) => tree.root.findAllByType(View).find(({ props }) =>
  StyleSheet.flatten(props.style)?.overflow === 'hidden')!
const advance = (ms: number) => act(() => {
  for (const frame of mockFrames) if (frame.active) frame.read({ timeSincePreviousFrame: ms })
})

it.each([
  ['var-weight from:300 to:700 100ms linear', "'wght' 300", "'wght' 500", "'wght' 700"],
  ['var-width 100ms linear', "'wdth' 75", "'wdth' 100", "'wdth' 125"],
  ['var-slant 100ms linear to:0.25turn', "'slnt' 0", "'slnt' -45", "'slnt' -90"],
  [{ effect: 'var-axis', axis: 'GRAD', from: 0, to: 150, duration: 100, ease: 'linear' }, "'GRAD' 0", "'GRAD' 75", "'GRAD' 150"],
  ['var-axis 100ms linear', "'wght' 100", "'wght' 500", "'wght' 900"],
] as const)('[preset var-weight,var-width,var-slant,var-axis] interpolates the Fabric axis for %j', (fx, start, half, end) => {
  const view = controlled(fx, { children: 'Weight', style: { fontFamily: 'AppVariable' } })
  expect(StyleSheet.flatten(view.label().props.style).fontFamily).toBe('AppVariable')
  expect(axis(view.tree)).toBe(start)
  view.seek(0.5)
  expect(axis(view.tree)).toBe(half)
  view.seek(1)
  expect(axis(view.tree)).toBe(end)
  view.clearSamples()
  expect(axis(view.tree)).toBe(start)
})

it('hands axes off at the second step and leaves other style channels live', () => {
  const view = controlled('fade-in 200ms linear, var-weight from:300 to:700 100ms linear at:with, var-axis axis:GRAD from:0 to:100 100ms linear at:after',
    { children: 'Styled' })
  view.seek(0.25)
  expect(axis(view.tree)).toBe("'wght' 500")
  expect(view.label()).toHaveAnimatedStyle({ opacity: 0.25 })
  view.seek(0.75)
  expect(axis(view.tree)).toBe("'GRAD' 50")
})

it('reports rejected tags and endpoints and restores the authored variation after replacement', () => {
  const reporter = { warn: jest.fn() }
  const record = { wght: 425, "a'bc": 15 }
  const scene = (fx: string, base: NonNullable<KuiTextProps['style']>) => (
    <Kui.Provider reporter={reporter}><Kui.Text testID="moving" fx={fx} style={base}>Base</Kui.Text></Kui.Provider>
  )
  const tree = mount(scene('var-axis axis:GRAD from:0 to:150', { fontVariationSettings: record }))
  expect(axis(tree)).toBe("'GRAD' 0")
  act(() => tree.update(scene('var-axis axis:short', { fontVariationSettings: record })))
  expect(axis(tree)).toBeUndefined()
  expect(StyleSheet.flatten(label(tree).props.style).fontVariationSettings).toEqual(record)
  act(() => tree.update(scene('var-weight from:0', { fontVariationSettings: "'wght' 475" })))
  expect(StyleSheet.flatten(label(tree).props.style).fontVariationSettings).toBe("'wght' 475")
  act(() => tree.update(scene('var-width to:narrow', { fontVariationSettings: record })))
  expect(axis(tree)).toBeUndefined()
  expect(reporter.warn.mock.calls).toEqual([
    [expect.stringContaining('"axis:short" is not an OpenType axis tag')],
    [expect.stringContaining('parameter "from": expected at least 1')],
    [expect.stringContaining('parameter "to": not a valid percentage')],
  ])
})

it('[preset marquee] loops one measured repeat and replaces the measurement when text changes', () => {
  const view = controlled('marquee 100ms linear repeat:1', { children: 'Loop', accessibilityLabel: 'One loop' })
  act(() => clip(view.tree).props.onLayout(layout(80)))
  act(() => view.label().props.onLayout(layout(160)))
  expect(StyleSheet.flatten(view.label().props.style)).toMatchObject({ minWidth: 80 })
  expect(rail(view.tree)).toHaveAnimatedStyle({ transform: [{ translateX: 0 }] })
  view.seek(0.5)
  expect(rail(view.tree)).toHaveAnimatedStyle({ transform: [{ translateX: -80 }] })
  view.seek(1)
  expect(rail(view.tree)).toHaveAnimatedStyle({ transform: [{ translateX: -160 }] })
  const copies = view.tree.root.findAllByType(Text)
  expect(copies.map(({ props }) => props.children)).toEqual(['Loop', 'Loop'])
  expect(copies[0]!.props.accessibilityLabel).toBe('One loop')
  expect(copies[1]!.props).toMatchObject({
    accessible: false, accessibilityElementsHidden: true, importantForAccessibility: 'no-hide-descendants',
  })
  view.seek(0.5)
  act(() => clip(view.tree).props.onLayout(layout(240)))
  act(() => view.label().props.onLayout(layout(240)))
  expect(StyleSheet.flatten(view.label().props.style)).toMatchObject({ minWidth: 240 })
  expect(rail(view.tree)).toHaveAnimatedStyle({ transform: [{ translateX: -120 }] })
  const stale = view.label().props.onLayout
  view.update({ children: 'Changed' })
  act(() => stale(layout(500)))
  expect(rail(view.tree)).toHaveAnimatedStyle({ transform: [{ translateX: 0 }] })
  act(() => view.label().props.onLayout(layout(200)))
  expect(rail(view.tree)).toHaveAnimatedStyle({ transform: [{ translateX: -100 }] })
  view.clearSamples()
  expect(rail(view.tree)).toHaveAnimatedStyle({ transform: [{ translateX: 0 }] })
  const loop = controlled('marquee 100ms linear', { children: 'Infinite' })
  expect(loop.progress).toBeUndefined()
  act(() => loop.label().props.onLayout(layout(100)))
  const autoplay = mount(<Kui.Text fx="marquee 100ms linear" testID="moving">Infinite</Kui.Text>)
  act(() => label(autoplay).props.onLayout(layout(100)))
  advance(0)
  advance(50)
  expect(rail(autoplay)).toHaveAnimatedStyle({ transform: [{ translateX: -50 }] })
  advance(50)
  expect(rail(autoplay)).toHaveAnimatedStyle({ transform: [{ translateX: 0 }] })
})

it('[preset marquee-scroll-linked] moves half the measured width at the midpoint of its owning scroll source', () => {
  const tree = mount(
    <Kui.ScrollView>
      <Kui.Text fx="marquee-scroll-linked timeline:scroll" testID="moving">Scroll</Kui.Text>
    </Kui.ScrollView>,
  )
  act(() => label(tree).props.onLayout(layout(180)))
  expect(rail(tree)).toHaveAnimatedStyle({ transform: [{ translateX: 0 }] })
  const scroll = (y: number) => act(() => {
    tree.root.findByType(Animated.ScrollView).props.onScrollWorklet.workletEventHandler.worklet({
      contentOffset: { x: 0, y }, contentSize: { width: 100, height: 500 }, layoutMeasurement: { width: 100, height: 100 },
      contentInset: { top: 0, right: 0, bottom: 0, left: 0 }, eventName: 'onScroll',
    })
  })
  scroll(200)
  expect(rail(tree)).toHaveAnimatedStyle({ transform: [{ translateX: -90 }] })
  scroll(500)
  expect(rail(tree)).toHaveAnimatedStyle({ transform: [{ translateX: -180 }] })
  scroll(-20)
  expect(rail(tree)).toHaveAnimatedStyle({ transform: [{ translateX: 0 }] })
})

it('[preset text-3d-extrude] projects six decorative depth copies under one accessible extrusion face', () => {
  const view = controlled('text-3d-extrude 100ms linear', { children: 'Depth',
    style: { color: '#364152', fontSize: 24 }, allowFontScaling: false, numberOfLines: 2 })
  const copies = view.tree.root.findAllByType(Text).filter(({ props }) => !props.testID)
  expect(copies).toHaveLength(6)
  expect(copies.every(({ props }) => props.children === 'Depth' && props.allowFontScaling === false && props.numberOfLines === 2)).toBe(true)
  expect(StyleSheet.flatten(copies[0]!.props.style)).toMatchObject({
    opacity: 0.7, color: '#364152', fontSize: 24, transform: [{ translateX: 1 }, { translateY: 1 }],
  })
  expect(StyleSheet.flatten(copies[5]!.props.style)).toMatchObject({
    opacity: 0.35, transform: [{ translateX: 6 }, { translateY: 6 }],
  })
  const hidden = view.tree.root.findAllByType(View).find(({ props }) => props.pointerEvents === 'none')!
  expect(hidden.props).toMatchObject({ accessible: false, accessibilityElementsHidden: true, importantForAccessibility: 'no-hide-descendants' })
  expect(hidden.findAllByType(Text)).toEqual(copies)
  expect(view.label().props.accessibilityLabel).toBe('Depth')
  view.seek(0.5)
  const box = view.tree.root.findAllByType(View).find(({ props }) => props.jestAnimatedStyle)!
  expect(box).toHaveAnimatedStyle({ transform: [{ translateX: 0 }, { translateY: 16 }, { rotate: '-10deg' }] })
  view.seek(1)
  expect(box).toHaveAnimatedStyle({ transform: [{ translateX: 0 }, { translateY: 0 }, { rotate: '0deg' }] })
})

it('keeps one resting marquee label and the authored axes under reduced motion', () => {
  answerOs(true)
  const tree = mount(<>
    <Kui.Text fx="marquee" testID="moving">Resting</Kui.Text>
    <Kui.Text fx="var-axis 100ms rm:disable" testID="axes" style={{ fontVariationSettings: { wght: 380, "a'bc": 15 } }}>Axes</Kui.Text>
    <Kui.Text fx="var-axis rm:disable" testID="raw" style={{ fontVariationSettings: "'wght' 475" }}>Raw</Kui.Text>
  </>)
  expect(tree.root.findAllByType(Text)).toHaveLength(3)
  expect(rail(tree)).toBeUndefined()
  expect(label(tree).props.children).toBe('Resting')
  expect(label(tree, 'axes').props.jestAnimatedProps.value.fontVariationSettings).toBe(`'wght' 380, "a'bc" 15`)
  expect(label(tree, 'raw').props.jestAnimatedProps.value.fontVariationSettings).toBe("'wght' 475")
})

it('reports unsupported surfaces, timelines and native units', () => {
  const reporter = { warn: jest.fn() }
  mount(<Kui.Provider reporter={reporter}>
    <Kui fx="var-width" />
    <Kui.Text fx="marquee"><Text>Rich</Text></Kui.Text>
    <unstable_TextAncestorContext.Provider value={true}><Kui.Text fx="text-3d-extrude">Inline</Kui.Text></unstable_TextAncestorContext.Provider>
    <Kui.Text fx="var-slant timeline:scroll">Scroll axis</Kui.Text>
    <Kui.Text fx="marquee timeline:view">View marquee</Kui.Text>
    <Kui.Text fx="text-3d-extrude distance:2em">Native points</Kui.Text>
  </Kui.Provider>)
  expect(reporter.warn.mock.calls).toEqual([
    ['"var-width": no renderer for the "view" host'],
    ['"marquee": moving text requires string children'],
    ['"text-3d-extrude": moving text requires a standalone Kui.Text'],
    ['"var-slant": timeline:scroll has no native driver'],
    ['"marquee": timeline:view has no native driver'],
    [expect.stringContaining('unit "em", which native cannot convert')],
  ])
})

it('never installs an axis mapper for plain or non-axis animated labels', () => {
  mount(<><Kui.Text>Plain</Kui.Text><Kui.Text fx="fade-in">Fade</Kui.Text></>)
  expect(mockAxisMappers).not.toHaveBeenCalled()
})

it('shifts a reported 160pt repeat by 80pt at the midpoint in the 80pt clip', () => {
  const text = 'PREFIX--SUFFIX!!'
  const view = controlled('marquee 100ms linear repeat:1', { children: text, style: { width: 80 } })
  expect(view.tree.root.findByType(ScrollView).props).toMatchObject({ horizontal: true, scrollEnabled: false })
  act(() => clip(view.tree).props.onLayout(layout(80)))
  act(() => view.label().props.onLayout(layout(160)))
  const copies = rail(view.tree).findAllByType(Text)
  expect(copies.map(({ props }) => props.children)).toEqual([text, text])
  expect(StyleSheet.flatten(copies[1]!.props.style).width).toBe(160)
  view.seek(0.5)
  expect(rail(view.tree)).toHaveAnimatedStyle({ transform: [{ translateX: -80 }] })
  // This verifies source content, not native shaping. The physical fixture verifies the visible suffix.
  expect(copies[0]!.props.children.slice(8)).toBe('SUFFIX!!')
})
