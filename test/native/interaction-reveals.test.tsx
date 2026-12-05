import { useState } from 'react'
import type { ReactElement } from 'react'
import { BackHandler, Dimensions, I18nManager, Keyboard, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native'
import type { ManualGesture } from 'react-native-gesture-handler'
import { getByGestureTestId } from 'react-native-gesture-handler/jest-utils'
import { act, create } from 'react-test-renderer'
import type { ReactTestInstance, ReactTestRenderer } from 'react-test-renderer'
import * as worklets from 'react-native-worklets'
import { Kui, useKui } from '../../src/native/index'
import type { KuiController } from '../../src/native/index'
import type { Measurable } from '../../src/native/visibility'

jest.mock('kuinetic/native', () => jest.requireActual('../../src/native/index'), { virtual: true })

const mockFrames: Array<(info: object) => void> = []
jest.mock('react-native-reanimated', () => {
  const frame = { setActive() {} }
  return { __esModule: true, ...jest.requireActual('react-native-reanimated'), useFrameCallback: (callback: (info: object) => void) => {
    mockFrames.push(callback)
    return frame
  } }
})

let tree: ReactTestRenderer
let rect: [number, number, number, number]
type Back = Parameters<typeof BackHandler.addEventListener>[1]
const backs = new Set<Back>()
const keyboard = new Map<string, (event: { endCoordinates: { screenY: number } }) => void>()
const warn = jest.fn()

beforeEach(() => {
  jest.useFakeTimers()
  mockFrames.length = 0
  rect = [260, 4, 40, 24]
  jest.spyOn(Dimensions, 'get').mockReturnValue({ width: 320, height: 640, scale: 1, fontScale: 1 })
  jest.spyOn((View as unknown as { prototype: Measurable }).prototype, 'measureInWindow').mockImplementation((read) => read(...rect))
  jest.spyOn(worklets, 'scheduleOnUI').mockImplementation((fn: (...args: unknown[]) => void, ...args: unknown[]) => fn(...args))
  jest.spyOn(worklets, 'scheduleOnRN').mockImplementation((fn: (...args: unknown[]) => void, ...args: unknown[]) => fn(...args))
  jest.spyOn(BackHandler, 'addEventListener').mockImplementation((_event, listener) => {
    backs.add(listener)
    return { remove: () => { backs.delete(listener) } }
  })
  jest.spyOn(Keyboard, 'addListener').mockImplementation((event, listener) => {
    keyboard.set(event, listener as (event: { endCoordinates: { screenY: number } }) => void)
    return { remove: () => { keyboard.delete(event) } } as ReturnType<typeof Keyboard.addListener>
  })
})

afterEach(() => {
  act(() => tree.unmount())
  expect(backs.size).toBe(0)
  expect(keyboard.size).toBe(0)
  jest.restoreAllMocks()
  jest.useRealTimers()
  warn.mockClear()
})

const scene = (node: ReactElement, focused: boolean) => <Kui.Provider focused={focused} reporter={{ warn }}>{node}</Kui.Provider>

function mount(node: ReactElement) {
  act(() => { tree = create(scene(node, true)) })
  return (next: ReactElement, focused = true) => act(() => tree.update(scene(next, focused)))
}

const view = (id: string) => tree.root.findAllByType(View).find(({ props }) => props.testID === id)!
const text = (label: string) => tree.root.findAllByType(Text).find(({ props }) => props.children === label)!
const pressable = () => tree.root.find((node) => node.props.testID === 'trigger' && node.props.onPressIn && node.type !== Kui.Pressable)
const emit = (target: ReactTestInstance, event: string) => act(() => target.props[event]({}))
const pointer = (event: string) => act(() => view('trigger').props[event]({ nativeEvent: { pointerType: 'mouse' } }))
const frame = (ms: number) => act(() => { mockFrames.at(-1)!({ timeSincePreviousFrame: ms }); jest.runAllTicks() })
const measure = () => act(() => jest.advanceTimersByTime(32))
const layout = (target: ReactTestInstance, width: number, height: number) =>
  act(() => target.props.onLayout({ nativeEvent: { layout: { x: 0, y: 0, width, height } } }))
const back = () => {
  let handled = false
  act(() => { handled = [...backs].some((handle) => handle({} as Parameters<Back>[0])) })
  return handled
}
const paintOf = (node: ReactTestInstance) => node.props.jestAnimatedStyle.value
const preview = () => tree.root.findAllByType(View).find(({ props }) =>
  props.onLayout && StyleSheet.flatten(props.style)?.position === 'absolute')!
const painted = (node: ReactTestInstance) => node.findAllByType(View).filter(({ props }) => props.jestAnimatedStyle)
const previewStyle = () => paintOf(painted(preview())[0]!)
const card = <View testID="card"><Text>Preview detail</Text></View>

it('flips a right preview left, shifts it below the top margin, and dismisses once per tap/Back/escape', () => {
  const dismiss = jest.fn()
  const long = jest.fn()
  const escape = jest.fn()
  mount(<Kui.Pressable testID="trigger" fx="anchored-preview-right 200ms linear" onLongPress={long} onAccessibilityEscape={escape}
    inputs={{ onDismiss: dismiss }} parts={{ preview: card }} />)
  expect(preview().props.pointerEvents).toBe('none')
  expect(previewStyle().opacity).toBe(0)
  layout(preview(), 80, 40)
  measure()
  expect(StyleSheet.flatten(preview().props.style)).toMatchObject({ left: -90, top: 4, maxWidth: 304, maxHeight: 624 })

  emit(pressable(), 'onPress')
  frame(100)
  expect(previewStyle()).toEqual({ opacity: 0.5, transform: [{ translateX: 5 }, { translateY: 0 }, { scale: 0.925 }] })
  expect(preview().props.pointerEvents).toBe('box-none')
  emit(pressable(), 'onPress')
  expect(back()).toBe(false)
  frame(100)
  expect(previewStyle().opacity).toBe(0)
  expect(preview().props.accessibilityElementsHidden).toBe(true)
  expect(dismiss).toHaveBeenCalledTimes(1)

  emit(pressable(), 'onLongPress')
  frame(200)
  expect(long).toHaveBeenCalledTimes(1)
  expect(previewStyle().opacity).toBe(1)
  expect(back()).toBe(true)
  expect(back()).toBe(false)
  frame(200)
  expect(dismiss).toHaveBeenCalledTimes(2)

  emit(pressable(), 'onFocus')
  frame(200)
  expect(previewStyle().opacity).toBe(1)
  emit(pressable(), 'onAccessibilityEscape')
  expect(escape).toHaveBeenCalledTimes(1)
  expect(dismiss).toHaveBeenCalledTimes(3)
})

it('[preset hover-intent] cancels default intent before 1000ms and holds the hint while keyboard focus remains', () => {
  mount(<Kui testID="trigger" fx="hover-intent place:auto tease:2s" parts={{ hint: <View testID="card" /> }} />)
  measure()
  layout(preview(), 100, 30)
  // Auto prefers top, but y=4 has no space above it. The hint sits below with a 4-point gap.
  expect(StyleSheet.flatten(preview().props.style)).toMatchObject({ left: -48, top: 28 })
  expect(warn).toHaveBeenCalledWith('"hover-intent": native reveal does not support tease:')
  pointer('onPointerEnter')
  frame(999)
  expect(previewStyle().opacity).toBe(0)
  pointer('onPointerLeave')
  frame(1200)
  expect(preview().props.importantForAccessibility).toBe('no-hide-descendants')

  act(() => view('trigger').props.onFocus({}))
  pointer('onPointerEnter')
  pointer('onPointerLeave')
  frame(1160)
  expect(previewStyle().opacity).toBe(1)
  act(() => view('trigger').props.onBlur({}))
  frame(1160)
  expect(previewStyle().opacity).toBe(0)
})

it.each(['anchored-preview-bottom', 'anchored-preview place:bottom'])('%s opens on a long press and clears offscreen', (fx) => {
  const node = <Kui.Pressable testID="trigger" fx={`lift, ${fx} 220ms at:with, tilt-3d`}
    parts={{ preview: card }} />
  const update = mount(node)
  measure()
  layout(preview(), 60, 48)
  expect(StyleSheet.flatten(preview().props.style)).toMatchObject({ left: -10, top: 34 })
  emit(pressable(), 'onPressIn')
  frame(300)
  expect(previewStyle().opacity).toBe(0)
  emit(pressable(), 'onLongPress')
  frame(300)
  expect(previewStyle().opacity).toBe(1)
  update(node, false)
  expect(backs.size).toBe(0)
  update(node)
  frame(300)
  expect(previewStyle().opacity).toBe(0)
})

it.each([
  ['masked-label-swap', false, 0, 10],
  ['masked-label-swap-x', true, 40, 0],
  ['masked-label-swap-diagonal', false, -40, 10],
] as const)('[preset %s] paints the mask and exposes only the outgoing name', (fx, rtl, x, y) => {
  jest.spyOn(I18nManager, 'getConstants').mockReturnValue({ isRTL: rtl, doLeftAndRightSwapInRTL: true })
  mount(<Kui.Pressable testID="trigger" fx={`${fx} 200ms linear`} parts={{ from: 'Download', to: <Text>Get the file</Text> }} />)
  const clip = tree.root.findAllByType(View).find(({ props }) => props.onLayout && StyleSheet.flatten(props.style)?.overflow === 'hidden')!
  const [from, to] = painted(clip) as [ReactTestInstance, ReactTestInstance]
  expect(StyleSheet.flatten(clip.props.style).overflow).toBe('hidden')
  expect(paintOf(to).opacity).toBe(0)
  layout(from, 80, 20)
  layout(clip, 80, 20)
  expect(StyleSheet.flatten(to.props.style)).toMatchObject({ marginTop: -20 })
  emit(pressable(), 'onPress')
  frame(100)
  expect(paintOf(from).transform).toEqual([{ translateX: -x }, { translateY: -y }])
  expect(paintOf(to).transform).toEqual([{ translateX: x }, { translateY: y }])
  expect(to.props).toMatchObject({ accessibilityElementsHidden: true, importantForAccessibility: 'no-hide-descendants' })
  expect(from.props.accessibilityElementsHidden).toBeUndefined()
  expect(text('Download').props.children).toBe('Download')
})

it('honors a fixed-pixel label travel for numeric parts', () => {
  mount(<Kui.Pressable testID="trigger" fx="masked-label-swap 200ms linear distance:12px stagger:10ms"
    parts={{ from: 42, to: 43 }} />)
  const clip = tree.root.findAllByType(View).find(({ props }) => props.onLayout && StyleSheet.flatten(props.style)?.overflow === 'hidden')!
  const [from, to] = painted(clip) as [ReactTestInstance, ReactTestInstance]
  layout(from, 80, 20)
  layout(clip, 80, 20)
  emit(pressable(), 'onPress')
  frame(100)
  expect(paintOf(to).transform[1]).toEqual({ translateY: 6 })
  expect(from.findByType(Text).props.children).toBe(42)
  expect(warn).toHaveBeenCalledWith('"masked-label-swap": native reveal does not support stagger:')
})

it('[preset search-expand] retargets the same edited TextInput above the resized keyboard and closes via controlled state', () => {
  rect = [16, 504, 40, 44]
  const onDismiss = jest.fn()
  function Scene() {
    const [open, setOpen] = useState(false)
    const [text, setText] = useState('')
    return <Kui testID="trigger" fx="search-expand 200ms linear width:75%" inputs={{ open, onDismiss }} parts={{
      field: <TextInput testID="field" value={text} onChangeText={setText} onFocus={() => setOpen(true)} onBlur={() => setOpen(false)} />,
    }} />
  }
  mount(<Scene />)
  const field = tree.root.findByType(TextInput)
  const width = () => paintOf(field.parent!).width
  const y = () => paintOf(field.parent!).transform[0].translateY
  expect(width()).toBe(40)
  expect(y()).toBe(0)
  measure()
  emit(view('trigger'), 'onFocus')
  frame(200)
  expect(width()).toBe(40)
  emit(field, 'onFocus')
  frame(100)
  expect(width()).toBe(134)
  frame(100)
  act(() => field.props.onChangeText('kui'))
  expect(width()).toBe(228)
  act(() => keyboard.get('keyboardDidShow')!({ endCoordinates: { screenY: 500 } }))
  expect(y()).toBe(-48)
  act(() => keyboard.get('keyboardDidChangeFrame')!({ endCoordinates: { screenY: 440 } }))
  expect(y()).toBe(-108)
  expect(tree.root.findByType(TextInput)).toBe(field)
  expect(field.props.value).toBe('kui')
  act(() => keyboard.get('keyboardDidHide')!({ endCoordinates: { screenY: 640 } }))
  expect(y()).toBe(0)
  expect(back()).toBe(true)
  expect(back()).toBe(false)
  expect(onDismiss).toHaveBeenCalledTimes(1)
  expect(width()).toBe(228)
  emit(field, 'onBlur')
  frame(200)
  expect(width()).toBe(40)
  expect(field.props.value).toBe('kui')
})

it('accepts a controller and keyed parts while rejecting missing parts, unsupported hosts and non-time drivers', () => {
  let controlled!: KuiController
  function Scene() {
    controlled = useKui('anchored-preview-left 200ms linear place:right on:manual')
    return <Kui testID="trigger" motion={controlled} parts={{ preview: card }}>
      <Text onPress={() => controlled.seek(0.5)}>Seek</Text>
    </Kui>
  }
  const update = mount(<Scene />)
  rect = [16, 80, 40, 24]
  measure()
  layout(preview(), 80, 40)
  expect(StyleSheet.flatten(preview().props.style)).toMatchObject({ left: 50, top: -8 })
  act(() => view('trigger').props.onFocus({}))
  frame(200)
  expect(previewStyle().opacity).toBe(0)
  emit(text('Seek'), 'onPress')
  expect(previewStyle().opacity).toBe(0.5)
  act(() => { controlled.samples.value = []; jest.runAllTicks() })
  expect(previewStyle().opacity).toBe(0)
  expect(backs.size).toBe(0)
  expect(warn).not.toHaveBeenCalled()
  update(<>
    <Kui fx="masked-label-swap" parts={{ from: 123 }} />
    <Kui.Text fx="anchored-preview" parts={{ preview: card }} />
    <Kui fx="anchored-preview timeline:scroll" parts={{ preview: card }} />
  </>)
  expect(warn.mock.calls.flat()).toEqual([
    '"masked-label-swap": missing required parts: "to"',
    '"anchored-preview": no renderer for the "text" host',
    '"anchored-preview": timeline:scroll has no native driver',
  ])
  expect(view('card')).toBeUndefined()
})

it('waits a full fresh second after leaving at 900ms and re-entering 10ms later', () => {
  mount(<Kui testID="trigger" fx="hover-intent linear" parts={{ hint: card }} />)
  measure()
  layout(preview(), 80, 40)
  pointer('onPointerEnter')
  frame(900)
  pointer('onPointerLeave')
  frame(10)
  pointer('onPointerEnter')
  frame(110)
  frame(889)
  expect(previewStyle().opacity).toBe(0)
  frame(81)
  expect(previewStyle().opacity).toBe(0.5)
})

it('does not consume Back for a controlled open search with no dismissal callback', () => {
  mount(<Kui fx="search-expand" inputs={{ open: true }} parts={{ field: <TextInput value="query" /> }} />)
  frame(300)
  expect(back()).toBe(false)
  expect(tree.root.findByType(TextInput).props.value).toBe('query')
})

it('reports and declines search-expand width:calc(100% - 12px) before native paint', () => {
  mount(<Kui fx="search-expand width:calc(100% - 12px)" parts={{ field: <TextInput /> }}><Text>Search</Text></Kui>)
  expect(text('Search')).toBeDefined()
  expect(tree.root.findAllByType(TextInput)).toHaveLength(0)
  expect(warn.mock.calls).toEqual([[expect.stringContaining('parameter "width" is a CSS expression')]])
})

it('does not misread an unsupported rem width as points', () => {
  const field = <TextInput value="query" />
  const search = (open: boolean) => <Kui fx="search-expand width:12rem 200ms linear" inputs={{ open }} parts={{ field }} />
  const update = mount(search(false))
  const width = () => paintOf(tree.root.findByType(TextInput).parent!).width
  expect(width()).toBe(40)
  update(search(true))
  frame(200)
  expect(width()).toBe(240)
  expect(warn.mock.calls).toEqual([[expect.stringContaining('parameter "width"')]])
})

it('uses finite defaults for unsupported label and preview lengths', () => {
  const update = mount(<Kui.Pressable testID="trigger" fx="masked-label-swap-x 200ms linear distance:1rem"
    parts={{ from: 'Before', to: 'After' }} />)
  const clip = tree.root.findAllByType(View).find(({ props }) => props.onLayout && StyleSheet.flatten(props.style)?.overflow === 'hidden')!
  layout(clip, 80, 30)
  emit(pressable(), 'onPress')
  frame(100)
  expect(paintOf(painted(clip)[0]!).transform[0].translateX).toBe(40)
  expect(warn.mock.calls).toEqual([[expect.stringContaining('parameter "distance"')]])
  warn.mockClear()
  update(<Kui testID="trigger" fx="anchored-preview-right gap:2rem distance:1rem radius:3rem 200ms linear" parts={{ preview: card }} />)
  measure()
  layout(preview(), 80, 40)
  expect(StyleSheet.flatten(preview().props.style).left).toBe(-90)
  pointer('onPointerEnter')
  frame(100)
  expect(previewStyle().transform[0].translateX).toBe(5)
  expect(StyleSheet.flatten(painted(preview())[0]!.props.style).borderRadius).toBe(0)
  expect(warn.mock.calls).toEqual([[expect.stringContaining('"distance", "gap", "radius"')]])
})

it('remeasures the shipped Interaction preview and Trail after scrolling 100 points with no child layout event', () => {
  const Interaction = jest.requireActual<{ default: () => ReactElement }>('../../examples/native/screens/Interaction').default
  function readBounds(this: { props: { onScroll?: unknown } }, read: Parameters<Measurable['measureInWindow']>[0]) {
    if (this.props.onScroll) read(0, 0, 320, 640)
    else read(...rect)
  }
  jest.spyOn((ScrollView as unknown as { prototype: Measurable }).prototype, 'measureInWindow').mockImplementation(readBounds)
  jest.mocked((View as unknown as { prototype: Measurable }).prototype.measureInWindow).mockImplementation(readBounds)
  rect = [260, 104, 40, 24]
  mount(<Interaction />)
  measure()
  let positioned = text('Flips away from the right edge').parent!
  while (!positioned.props.onLayout || StyleSheet.flatten(positioned.props.style)?.position !== 'absolute') positioned = positioned.parent!
  layout(positioned, 80, 40)
  expect(StyleSheet.flatten(positioned.props.style)).toMatchObject({ left: -90, top: -8 })
  rect = [260, 4, 40, 24]
  act(() => tree.root.findByType(ScrollView).props.onScroll?.({ nativeEvent: { contentOffset: { x: 0, y: 100 } } }))
  measure()
  const trail = (getByGestureTestId('interaction-trail-touch') as ManualGesture).config.onTouchesDown!
  act(() => {
    const point = { id: 1, x: 10, y: 10, absoluteX: 270, absoluteY: 14 }
    trail({ changedTouches: [point] } as Parameters<typeof trail>[0])
    jest.runAllTicks()
  })
  const marks = tree.root.findAllByType(View).filter(node => StyleSheet.flatten(node.props.style)?.minWidth === 16)
  expect({ top: StyleSheet.flatten(positioned.props.style).top, marks: marks.map(paintOf) }).toEqual({
    top: 4, marks: expect.arrayContaining([{ opacity: 1, transform: [{ translateX: 10 }, { translateY: 10 }] }]),
  })
})

it('rewinds an entered sibling but starts a new intent delay on re-entry', () => {
  mount(<Kui testID="trigger" fx="lift 950ms linear, hover-intent linear at:with+1000ms" parts={{ hint: card }} />)
  measure()
  layout(preview(), 80, 40)
  const lift = () => paintOf(view('trigger')).transform[0].translateY
  pointer('onPointerEnter')
  frame(900)
  expect(lift()).toBeCloseTo(-6 * 900 / 950)
  pointer('onPointerLeave')
  frame(10)
  expect(lift()).toBeCloseTo(-6 * 890 / 950)
  pointer('onPointerEnter')
  frame(999)
  expect(previewStyle().opacity).toBe(0)
  frame(81)
  expect(previewStyle().opacity).toBe(0.5)
})

it.each([
  ['anchored-preview', -20, -50],
  ['anchored-preview-bottom', -20, 34],
  ['anchored-preview-left', -90, -8],
  ['anchored-preview-right', 50, -8],
])('[preset %s] paints its default placement without a place override', (name, left, top) => {
  rect = [120, 160, 40, 24]
  mount(<Kui testID="trigger" fx={`${name} 200ms linear`} parts={{ preview: card }} />)
  measure()
  layout(preview(), 80, 40)
  emit(view('trigger'), 'onFocus')
  frame(100)
  expect(StyleSheet.flatten(preview().props.style)).toMatchObject({ left, top })
  expect(previewStyle().opacity).toBe(0.5)
})
