import { useContext } from 'react'
import type { ReactElement } from 'react'
import { Dimensions, Modal, StyleSheet, Text, View } from 'react-native'
import { createGestureController, getByGestureTestId } from 'react-native-gesture-handler/jest-utils'
import type { PanGesture, TapGesture } from 'react-native-gesture-handler'
import { act, create } from 'react-test-renderer'
import type { ReactTestInstance, ReactTestRenderer } from 'react-test-renderer'
import * as worklets from 'react-native-worklets'
import { Kui, useKui } from '../../src/native/index'
import type { Fx, KuiController, KuiProps } from '../../src/native/index'
import { KuiPlayheadContext } from '../../src/native/context'
import { boundsOf, nearestDivider, startPhase, sweepPercent } from '../../src/shared/showcase/compare'
import { answerOs } from './os'

const mockFrames: ((info: object) => void)[] = []
jest.mock('react-native-reanimated', () => {
  const { useRef } = jest.requireActual('react')
  return { __esModule: true, ...jest.requireActual('react-native-reanimated'),
    useFrameCallback: (frame: (info: object) => void) => {
      mockFrames.push(frame)
      return useRef({ setActive() {} }).current
    },
  }
})

const trees: ReactTestRenderer[] = []
const parts = { a: <Text>A</Text>, b: <Text>B</Text>, c: <Text>C</Text>, note: <Text>A measured note</Text>, other: <Text>Another note</Text> }
const compare = { parts, inputs: { showcase: { media: ['a', 'b', 'c'] } } }
const paint = (node: ReactTestInstance) => StyleSheet.flatten(node.props.style)
const layout = (node: ReactTestInstance, width = 200, height = 160) => act(() => {
  node.props.onLayout({ nativeEvent: { layout: { x: 0, y: 0, width, height } } })
})

beforeEach(() => {
  mockFrames.length = 0
  jest.spyOn(worklets, 'scheduleOnUI').mockImplementation((fn: (...args: unknown[]) => void, ...args: unknown[]) => fn(...args))
  jest.spyOn(worklets, 'scheduleOnRN').mockImplementation((fn: (...args: unknown[]) => void, ...args: unknown[]) => fn(...args))
})
afterEach(() => {
  act(() => trees.splice(0).forEach(tree => tree.unmount()))
  jest.restoreAllMocks()
})

function mount(element: ReactElement, { provider = true, focused = true } = {}) {
  let tree!: ReactTestRenderer
  const warn = jest.fn()
  const wrap = (content: ReactElement) => provider ? <Kui.Provider reporter={{ warn }} focused={focused}>{content}</Kui.Provider> : content
  act(() => { tree = create(wrap(element)) })
  trees.push(tree)
  const views = () => tree.root.findAllByType(View)
  const dividers = () => views().filter(node => node.props.accessibilityRole === 'adjustable')
  const box = () => views().find(node => node.props.onLayout && paint(node)?.overflow === 'hidden')!
  return { root: tree.root, warn, views, dividers, box, measure: (w?: number, h?: number) => layout(box(), w, h),
    positions: () => dividers().map(node => node.props.accessibilityValue?.now),
    update: (next: ReactElement) => act(() => tree.update(wrap(next))),
  }
}

const gesture = (kind: 'pan' | 'tap') => getByGestureTestId(`widget-compare-${kind}`)
const pan = () => createGestureController(gesture('pan') as PanGesture)
const tap = () => createGestureController(gesture('tap') as TapGesture)
const scene = (fx: Fx, props: KuiProps = compare) => <Kui testID="widget" fx={fx} {...props} />

it('[preset compare] shows three keyed layers at 33% and 67%, using the whole measured box for each clipped layer', () => {
  const view = mount(scene('compare'))
  expect(gesture('pan').config.enabled).toBe(false)
  view.measure()
  view.measure()
  expect(gesture('pan').config.enabled).toBe(true)
  expect(view.positions()).toEqual([33, 67])
  expect(view.dividers().map(node => node.props.accessibilityLabel)).toEqual(['Divider 1 of 2', 'Divider 2 of 2'])
  expect(view.dividers().map(node => node.props.accessibilityValue)).toEqual([
    { min: 0, max: 67, now: 33, text: '33%' }, { min: 33, max: 100, now: 67, text: '67%' },
  ])
  const text = view.root.findAllByType(Text)
  expect(text.map(node => node.props.children)).toEqual(['A', 'B', 'C'])
  expect(view.views().filter(node => paint(node)?.right === 0 && paint(node)?.width === 200)).toHaveLength(2)
  expect(view.views().map(node => node.props.jestAnimatedStyle?.value.left).filter(left => typeof left === 'string'))
    .toEqual(['33%', '67%'])
  expect(paint(view.dividers()[0]!)).toMatchObject({ width: 44 })
  expect(view.dividers()[0]!.props.jestAnimatedStyle.value).toEqual({ left: 44, paddingLeft: 22 })
  view.measure(300, 180)
  expect(view.views().filter(node => paint(node)?.right === 0 && paint(node)?.width === 300)).toHaveLength(2)
  expect(view.warn).not.toHaveBeenCalled()
})

it('grabs the later coincident divider at the original touch point and never crosses its neighbour', () => {
  const view = mount(<Kui.ScrollView>{scene("compare positions:'50% 50%'")}</Kui.ScrollView>)
  view.measure()
  const config = gesture('pan').config as PanGesture['config']
  expect(config).toMatchObject({ activeOffsetXStart: -4, activeOffsetXEnd: 4, failOffsetYStart: -4, failOffsetYEnd: 4 })
  expect((gesture('pan') as PanGesture).gestureRelations.blocksHandlers).toHaveLength(1)
  const drag = pan()
  act(() => {
    drag.begin({ x: 100, y: 10 })
    drag.activate({ x: 90, y: 10, translationX: -10, translationY: 0 })
  })
  expect(view.positions()).toEqual([50, 50])
  act(() => drag.update({ x: 160, y: 10 }))
  expect(view.positions()).toEqual([50, 80])
  act(() => drag.update({ x: 60, y: 10 }))
  expect(view.positions()).toEqual([50, 50])
  act(() => drag.cancel())
  for (const fn of [config.onBegin, config.onActivate, config.onUpdate, boundsOf, nearestDivider, startPhase, sweepPercent]) {
    expect(fn).toHaveProperty('__workletHash', expect.any(Number))
  }
})

it('moves a vertical divider with tap and accessibility actions, ignoring cancellation and unknown actions', () => {
  const view = mount(<Kui.ScrollView horizontal>{scene('compare axis:y position:30%', { ...compare, inputs: { showcase: { media: ['a', 'c'] } } })}</Kui.ScrollView>)
  view.measure(200, 100)
  const config = gesture('pan').config as PanGesture['config']
  expect(config).toMatchObject({ activeOffsetYStart: -4, activeOffsetYEnd: 4, failOffsetXStart: -4, failOffsetXEnd: 4 })
  const touch = tap()
  act(() => { touch.begin(); touch.activate(); touch.cancel({ x: 10, y: 90 }) })
  expect(view.positions()).toEqual([30])
  act(() => { touch.begin(); touch.activate(); touch.end({ x: 10, y: 70 }) })
  expect(view.positions()).toEqual([70])
  const divider = view.dividers()[0]!
  expect(divider.props.jestAnimatedStyle.value).toEqual({ top: 48, paddingTop: 22 })
  expect(divider.props.accessibilityActions).toEqual([{ name: 'increment' }, { name: 'decrement' }])
  act(() => divider.props.onFocus())
  const adjust = (actionName: string) => act(() => divider.props.onAccessibilityAction({ nativeEvent: { actionName } }))
  adjust('increment')
  expect(view.positions()).toEqual([71])
  adjust('decrement')
  adjust('unknown')
  expect(view.positions()).toEqual([70])
})

it('keeps divider actions available without a gesture root and disables drag on an unfocused screen', () => {
  const standalone = mount(scene('compare'), { provider: false })
  standalone.measure()
  act(() => standalone.dividers()[0]!.props.onAccessibilityAction({ nativeEvent: { actionName: 'increment' } }))
  expect(standalone.positions()).toEqual([34, 67])
  const inactive = mount(scene('compare'), { focused: false })
  inactive.measure()
  expect(gesture('pan').config.enabled).toBe(false)
})

it.each([
  ['device-frame', { radius: 10, top: 30, mark: '•••', screen: 8, color: '#111', warnings: [] }],
  ['device-frame kind:phone radius:40px screen-radius:16px color:#123456',
    { radius: 40, top: 16, mark: '━━', screen: 16, color: '#123456', warnings: [] }],
  ['device-frame kind:tablet radius:2rem screen-radius:20%', { radius: 22, top: 18, mark: null, screen: 8, color: '#111', warnings: [
    '"device-frame": radius needs a nonnegative native length; using 22',
    '"device-frame": screen-radius needs a nonnegative native length; using 8',
  ] }],
  ['device-frame kind:laptop', { radius: 12, top: 10, mark: '━━━━', screen: 8, color: '#111', warnings: [] }],
] as const)('[preset device-frame] renders %s chrome and clips the media inside it', (fx, { radius, top, mark, screen, color, warnings }) => {
  const view = mount(scene(fx, { parts: { media: <Text>Media</Text> } }))
  expect(view.views().map(paint)).toContainEqual(expect.objectContaining({
    borderRadius: radius, paddingTop: top, backgroundColor: color,
  }))
  expect(paint(view.box())).toMatchObject({ borderRadius: screen, overflow: 'hidden' })
  expect(view.root.findAllByType(Text).map(node => node.props.children)).toEqual(mark ? [mark, 'Media'] : ['Media'])
  expect(view.warn.mock.calls.flat()).toEqual(warnings)
})

it('[preset hotspots] places an edge note inside the framed media box and gives its marker exactly one accessible name', () => {
  const view = mount(scene('device-frame, hotspots', {
    parts, inputs: { showcase: { hotspots: { note: { x: 98, y: 4, label: ' Live filters ' }, other: { x: 0, y: 100 } } } },
    children: <Text>Media</Text>,
  }))
  const markers = () => view.root.findAll(node => node.props.accessibilityRole === 'button' && typeof node.props.onPress === 'function')
  expect(markers()).toHaveLength(0)
  view.measure()
  expect(markers().map(node => node.props.accessibilityLabel)).toEqual(['1: Live filters', 'Note 2'])
  const [first, other] = markers()
  expect(paint(first!)).toMatchObject({ left: 156, top: 0, width: 44, height: 44 })
  expect(first!.findByType(Text).props.accessible).toBe(false)
  act(() => first!.props.onPress())
  const note = () => view.views().find(node => node.props.onLayout && node.props.accessibilityElementsHidden !== undefined)!
  expect(note().props.accessibilityElementsHidden).toBe(true)
  layout(note(), 184, 48)
  expect(note().props.accessibilityElementsHidden).toBe(false)
  expect(paint(note())).toMatchObject({ left: 8, top: 52, opacity: 1 })
  expect(first!.props.accessibilityState).toEqual({ expanded: true })
  act(() => other!.props.onPress())
  layout(note(), 184, 60)
  expect(paint(note())).toMatchObject({ left: 8, top: 48, opacity: 1 })
  expect(first!.props.accessibilityState).toEqual({ expanded: false })
  act(() => other!.props.onPress())
  expect(note()).toBeUndefined()
})

it('uses a single media box for dot hotspots and compare and keeps keyed notes when the list reorders', () => {
  const note = { x: 60, y: 50, label: 'Palette' }
  const other = { x: 20, y: 25 }
  const combined = (hotspots: { note: typeof note; other: typeof other }) =>
    scene('compare, hotspots marker:dot', { parts, inputs: { showcase: { media: ['a', 'b', 'c'], hotspots } } })
  const view = mount(combined({ note, other }))
  view.measure()
  const marker = () => view.root.findAll(node => node.props.accessibilityRole === 'button' && typeof node.props.onPress === 'function').find(node => node.props.accessibilityLabel === 'Palette')!
  expect(marker().findByType(Text).props.children).toBe('•')
  act(() => marker().props.onPress())
  view.update(combined({ other, note }))
  expect(view.positions()).toEqual([33, 67])
  expect(marker().props.accessibilityState).toEqual({ expanded: true })
  expect(view.root.findAllByType(Text).map(node => node.props.children)).toContain('A measured note')
})

it.each([
  ['compare', { parts }, /two distinct keys/],
  ['compare', { inputs: compare.inputs }, /two distinct keys/],
  ['compare', { parts, inputs: { showcase: { media: ['a', 'a'] } } }, /two distinct keys/],
  ['compare', { parts, inputs: { showcase: { media: ['a', 'missing'] } } }, /two distinct keys/],
  ['hotspots', { parts }, /coordinates/],
  ['hotspots', { parts, inputs: { showcase: { hotspots: { note: { x: 50, y: Number.NaN } } } } }, /coordinates/],
  ['compare timeline:scroll', compare, /timeline:scroll/],
  ['hotspots target:.notes', { parts }, /browser-only/],
] satisfies [string, KuiProps, RegExp][])('preserves fallback content for an unavailable %s binding', (fx, props, diagnostic) => {
  const view = mount(scene(fx, { ...props, children: <Text>Fallback</Text> }))
  expect(view.root.findByType(Text).props.children).toBe('Fallback')
  expect(view.warn).toHaveBeenCalledWith(expect.stringMatching(diagnostic))
})

it('warns about invalid authored positions and unsupported hosts', () => {
  const fallback = mount(scene("compare positions:'70% 20%'"))
  expect(fallback.positions()).toEqual([33, 67])
  expect(fallback.warn).toHaveBeenCalledWith(expect.stringContaining('using an even split'))
  const view = mount(<Kui.Text fx="device-frame">Inline</Kui.Text>)
  expect(view.root.findByType(Text).props.children).toBe('Inline')
  expect(view.warn).toHaveBeenCalledWith('"device-frame": no renderer for the "text" host')
})

function controlled(fx: Fx, props: KuiProps) {
  let motion!: KuiController
  function Fixture() {
    motion = useKui(fx)
    return <Kui testID="widget" motion={motion} {...props} />
  }
  return { ...mount(<Fixture />), seek: (fraction: number) => act(() => motion.seek(fraction)) }
}

it('uses the shared cosine sweep on the one playhead, then leaves the position in the user’s control', () => {
  const view = controlled('compare autoplay:always 200ms', { ...compare, inputs: { showcase: { media: ['a', 'b'] } } })
  expect(view.warn).toHaveBeenCalledWith('"compare": sweep duration clamped to 250ms')
  expect(view.positions()).toEqual([50])
  view.seek(0.25)
  expect(view.positions()).toEqual([100])
  const divider = view.dividers()[0]!
  act(() => divider.props.onAccessibilityAction({ nativeEvent: { actionName: 'decrement' } }))
  view.seek(0.75)
  expect(view.positions()).toEqual([99])
})

it('sweeps the last divider toward zero first in reverse and returns the finite run home', () => {
  const view = controlled('compare autoplay:always reverse:true', compare)
  view.seek(0.125)
  expect(view.positions()).toEqual([33, 33])
  view.seek(0.375)
  expect(view.positions()).toEqual([33, 100])
  view.seek(1)
  expect(view.positions()).toEqual([33, 67])
  const stuck = controlled("compare autoplay:always positions:'0% 0%'", compare)
  stuck.seek(0.25)
  expect(stuck.positions()).toEqual([0, 0])
})

it('loops without a second clock and leaves the authored positions still under reduced motion', () => {
  let motion!: KuiController
  function Probe() {
    motion = useContext(KuiPlayheadContext)!
    return null
  }
  const parts = { a: <Probe />, b: <Text>B</Text> }
  const props = { parts, inputs: { showcase: { media: ['a', 'b'] } } }
  const render = () => mount(scene('compare autoplay:always loop:true 1s', props))
  const view = render()
  const advance = (ms: number) => act(() => mockFrames.at(-1)!({ timeSincePreviousFrame: ms }))
  advance(2500)
  expect(motion.progress.value).toBeUndefined()
  expect(view.positions()).toEqual([100])
  act(() => trees.pop()!.unmount())
  answerOs(true)
  const reduced = render()
  advance(500)
  expect(reduced.positions()).toEqual([50])
})

it('starts an in-view sweep only after a positive intersection', () => {
  const callbacks: ((time: number) => void)[] = []
  jest.spyOn(globalThis, 'requestAnimationFrame').mockImplementation(cb => callbacks.push(cb))
  jest.spyOn(Dimensions, 'get').mockReturnValue({ width: 100, height: 100, scale: 1, fontScale: 1 })
  const viewMock = (View as unknown as { prototype: { measureInWindow: (cb: (x: number, y: number, w: number, h: number) => void) => void } }).prototype
  let x = 100
  jest.spyOn(viewMock, 'measureInWindow').mockImplementation(cb => cb(x, 0, 60, 60))
  const view = mount(scene('compare autoplay:in-view 1s', { ...compare, inputs: { showcase: { media: ['a', 'b'] } } }))
  const flush = () => act(() => callbacks.splice(0).forEach(cb => cb(0)))
  const advance = () => act(() => mockFrames.at(-1)!({ timeSincePreviousFrame: 500 }))
  flush()
  advance()
  expect(view.positions()).toEqual([50])
  x = 99
  const stable = view.views().find(node => node.props.collapsable === false && node.props.onLayout && !paint(node)?.overflow)!
  layout(stable)
  flush()
  advance()
  expect(view.positions()).toEqual([100])
})

it('picks the divider at x=97 before Android activates at x=103 with zero translation', () => {
  const view = mount(scene("compare positions:'48% 52%'"))
  view.measure()
  const drag = pan()
  act(() => {
    drag.begin({ x: 97, y: 10 })
    drag.activate({ x: 103, y: 10, translationX: 0, translationY: 0 })
  })
  expect(view.positions()).toEqual([52, 52])
  act(() => drag.update({ x: 80, y: 10 }))
  expect(view.positions()).toEqual([40, 52])
})

it('mounts a usable gallery alongside a bound compare', () => {
  const view = mount(scene('compare, lightbox', { parts, inputs: { showcase: {
    media: ['a', 'b', 'c'], lightbox: { images: [{ key: 'sun', label: 'Sun', source: { uri: 'sun.png' } }] },
  } } }))
  view.measure()
  expect(view.positions()).toEqual([33, 67])
  const opener = view.root.findAll(node => node.props.accessibilityLabel === 'Open Sun' && typeof node.props.onPress === 'function')[0]!
  act(() => opener.props.onPress())
  expect(view.root.findByType(Modal).props.visible).toBe(true)
})
