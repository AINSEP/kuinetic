import type { ReactElement } from 'react'
import { AccessibilityInfo, I18nManager, ScrollView, StyleSheet, View } from 'react-native'
import Animated from 'react-native-reanimated'
import type { ReactTestInstance, ReactTestRenderer } from 'react-test-renderer'
import { act, create } from 'react-test-renderer'
import * as worklets from 'react-native-worklets'
import { Kui, useKui } from '../../src/native/index'
import { PinRail, pinFrame } from '../../src/native/scroll/pin'
import { isPinHolding, progressBetween } from '../../src/shared/scroll/progress'

const mockReactions: (() => void)[] = []
jest.mock('react-native-reanimated', () => {
  const actual = jest.requireActual('react-native-reanimated')
  const { useRef } = jest.requireActual('react')
  return {
    __esModule: true, ...actual,
    measure: jest.fn(),
    useFrameCallback: () => useRef({ setActive() {} }).current,
    useAnimatedReaction(prepare: () => unknown, react: (value: unknown, previous: unknown) => void) {
      const previous = useRef(null)
      mockReactions.push(() => {
        const value = prepare()
        react(value, previous.current)
        previous.current = value
      })
    },
  }
})

const trees: ReactTestRenderer[] = []
function mount(element: ReactElement) {
  let tree!: ReactTestRenderer
  act(() => { tree = create(element) })
  trees.push(tree)
  return tree
}

function painted(tree: ReactTestRenderer, id: string) {
  return tree.root.findAllByType(View).find((view) => view.props.testID === id)!
}

function anchor(tree: ReactTestRenderer, id: string) {
  return tree.root.findAllByType(View).find((view) => view.props.collapsable === false && view.props.children?.props.testID === id)!
}

function layout(view: ReactTestInstance, width: number, height: number) {
  view.props.onLayout({ nativeEvent: { layout: { x: 0, y: 0, width, height } } })
}

function move(tree: ReactTestRenderer, id: string, offset: number, { height = 800, top = 0 } = {}) {
  const scroller = tree.root.findAllByType(Animated.ScrollView).find((view) => view.props.testID === id)!
  scroller.props.onScrollWorklet.workletEventHandler.worklet({
    contentOffset: { x: 0, y: offset }, contentSize: { width: 300, height },
    layoutMeasurement: { width: 300, height: 300 }, contentInset: { top, bottom: 0, left: 0, right: 0 },
    eventName: 'onScroll',
  })
}

function spacerHeights(tree: ReactTestRenderer) {
  return tree.root.findAllByType(View)
    .filter((view) => view.props['aria-hidden'] === true)
    .map((view) => StyleSheet.flatten(view.props.style).height)
}

const measure = jest.requireMock('react-native-reanimated').measure as jest.Mock
const box = (pageY: number, height = 80) => ({ pageX: 0, pageY, width: 300, height })
const flush = () => act(() => { jest.advanceTimersByTime(32) })

beforeEach(() => {
  jest.useFakeTimers()
  measure.mockReset()
  mockReactions.length = 0
  jest.spyOn(worklets, 'scheduleOnUI').mockImplementation((fn: (...args: unknown[]) => void, ...args: unknown[]) => fn(...args))
  jest.spyOn(worklets, 'scheduleOnRN').mockImplementation((fn: (...args: unknown[]) => void, ...args: unknown[]) => fn(...args))
})
afterEach(() => {
  act(() => trees.splice(0).forEach((tree) => tree.unmount()))
  jest.restoreAllMocks()
  jest.useRealTimers()
})

it('[preset pin-section] reserves 200 points in the same flow item and holds then releases the existing paint view continuously', () => {
  const onProgress = jest.fn()
  const onLayout = jest.fn()
  function Scene({ pinned }: Readonly<{ pinned: boolean }>) {
    const motion = useKui({ effect: 'pin-section', distance: '200px' })
    return (
      <Kui.ScrollView testID="scroll" contentContainerStyle={{ gap: 12 }}>
        <Kui testID="pin" motion={pinned ? motion : undefined} onLayout={onLayout} inputs={{ onScrollProgress: onProgress }}
          style={{ height: 80, transform: [{ scale: 0.9 }] }} />
        <View testID="after" />
      </Kui.ScrollView>
    )
  }
  const tree = mount(<Scene pinned />)
  const paint = painted(tree, 'pin')
  const flow = anchor(tree, 'pin')
  expect(spacerHeights(tree)).toEqual([200])
  expect(tree.root.findAllByType(View).find((view) => view.props['aria-hidden'])?.parent).toBe(flow.parent)
  let offset = 0
  measure.mockImplementation((ref) => ref.current === flow.instance ? box(100 - offset) : box(0, 300))
  const react = mockReactions.at(-1)!
  act(() => {
    layout(flow, 300, 80)
    layout(tree.root.findByType(ScrollView), 300, 300)
    move(tree, 'scroll', 0)
  })
  flush()
  expect(onLayout).toHaveBeenCalledTimes(1)
  function at(y: number, translation: number) {
    offset = y
    act(() => move(tree, 'scroll', y))
    flush()
    expect(paint).toHaveAnimatedStyle({ transform: [{ translateY: translation }, { scale: 0.9 }] })
    act(react)
  }
  at(50, 0)
  at(200, 100)
  at(299, 199)
  at(300, 200)
  at(340, 200)
  expect(onProgress.mock.calls).toEqual([
    [{ progress: 0, step: 0, holding: false }],
    [{ progress: 0.5, step: 0, holding: true }],
    [{ progress: 0.995, step: 0, holding: true }],
    [{ progress: 1, step: 0, holding: false }],
  ])
  act(() => tree.update(<Scene pinned={false} />))
  expect(spacerHeights(tree)).toEqual([])
  expect(painted(tree, 'pin').instance).toBe(paint.instance)
  expect(paint).toHaveAnimatedStyle({ transform: [{ scale: 0.9 }] })
  act(mockReactions.at(-1)!)
  expect(onProgress).toHaveBeenCalledTimes(4)
})

it.each([false, true])('[preset horizontal-scroll] measures a 600-point strip in a 300-point clip and recomputes both widths (RTL=%s)', (rtl) => {
  jest.spyOn(I18nManager, 'getConstants').mockReturnValue({ isRTL: rtl, doLeftAndRightSwapInRTL: true })
  const tree = mount(<Kui.ScrollView testID="scroll">
    <Kui testID="strip" fx="horizontal-scroll distance:200px"><View testID="tile" /></Kui>
  </Kui.ScrollView>)
  const flow = anchor(tree, 'strip')
  const strip = tree.root.findByType(PinRail)
  const clip = strip.findAllByType(View)[0]!
  const rail = strip.findByType(Animated.View).findAllByType(View)[0]!
  expect(StyleSheet.flatten(clip.props.style)).toEqual({ overflow: 'hidden', direction: rtl ? 'rtl' : 'ltr' })
  expect(StyleSheet.flatten(rail.props.style).width).toBe('max-content')
  expect(spacerHeights(tree)).toEqual([200])
  measure.mockImplementation((ref) => ref.current === flow.instance ? box(-200) : box(0, 300))
  act(() => {
    layout(flow, 300, 80)
    layout(clip, 300, 80)
    layout(rail, 600, 80)
    move(tree, 'scroll', 200)
  })
  flush()
  expect(rail).toHaveAnimatedStyle({ transform: [{ translateX: rtl ? 300 : -300 }] })
  act(() => layout(clip, 400, 80))
  flush()
  expect(rail).toHaveAnimatedStyle({ transform: [{ translateX: rtl ? 200 : -200 }] })
  act(() => layout(rail, 500, 80))
  flush()
  expect(rail).toHaveAnimatedStyle({ transform: [{ translateX: rtl ? 100 : -100 }] })
})

it('[preset pin-spacer] uses the inner scroller for the pin and resolves a viewport-relative spacer on resize', () => {
  const tree = mount(<Kui.ScrollView testID="outer">
    <Kui.ScrollView testID="inner" nestedScrollEnabled>
      <Kui testID="pin" fx="pin-spacer offset-top:10px" />
    </Kui.ScrollView>
  </Kui.ScrollView>)
  const flow = anchor(tree, 'pin')
  const paint = painted(tree, 'pin')
  const inner = tree.root.findAllByType(ScrollView).find((view) => view.props.testID === 'inner')!
  let innerOffset = 0
  measure.mockImplementation((ref) => ref.current === flow.instance ? box(135 - innerOffset) : box(100, 300))
  act(() => {
    layout(inner, 300, 300)
    layout(inner, 300, 300)
    layout(flow, 300, 80)
    move(tree, 'outer', 160)
  })
  flush()
  expect(spacerHeights(tree)).toEqual([300])
  expect(paint).toHaveAnimatedStyle({ transform: [{ translateY: 0 }] })
  innerOffset = 75
  act(() => move(tree, 'inner', 75, { top: 5 }))
  flush()
  expect(paint).toHaveAnimatedStyle({ transform: [{ translateY: 55 }] })
  act(() => layout(inner, 300, 200))
  expect(spacerHeights(tree)).toEqual([200])
  flush()
  const reduce = jest.mocked(AccessibilityInfo.addEventListener).mock.calls.find(([event]) => event === 'reduceMotionChanged')![1]
  act(() => reduce(true))
  flush()
  expect(spacerHeights(tree)).toEqual([])
  expect(paint).toHaveAnimatedStyle({ transform: [] })
})

it('[preset pin-until,stacking-cards] keeps later card siblings above earlier cards at equal zIndex, and respects an authored zIndex', () => {
  const tree = mount(<Kui.ScrollView testID="scroll">
    <Kui testID="first" fx="stacking-cards distance:200px" />
    <Kui testID="second" fx="stacking-cards distance:200px offset-top:10px" />
    <Kui testID="until" fx="pin-until distance:200px" style={{ zIndex: 4 }} />
  </Kui.ScrollView>)
  const first = anchor(tree, 'first')
  const second = anchor(tree, 'second')
  const until = anchor(tree, 'until')
  const order = tree.root.findAllByType(View).filter((view) => [first, second, until].includes(view))
  expect(order.map((view) => StyleSheet.flatten(view.props.style).zIndex)).toEqual([1, 1, 4])
  expect(order).toEqual([first, second, until])
  expect(spacerHeights(tree)).toEqual([])
  measure.mockImplementation((ref) => {
    if (ref.current === first.instance) return box(-120)
    if (ref.current === second.instance) return box(-40)
    if (ref.current === until.instance) return box(40)
    return box(0, 300)
  })
  act(() => {
    layout(first, 300, 80)
    layout(second, 300, 80)
    layout(until, 300, 80)
    move(tree, 'scroll', 120)
  })
  flush()
  expect(painted(tree, 'first')).toHaveAnimatedStyle({ transform: [{ translateY: 120 }] })
  expect(painted(tree, 'second')).toHaveAnimatedStyle({ transform: [{ translateY: 50 }] })
})

it('does not extend a spacerless pin past the content and diagnoses unsupported source and travel', () => {
  const reporter = { warn: jest.fn() }
  const tree = mount(<Kui.Provider reporter={reporter}>
    <Kui.ScrollView testID="vertical">
      <Kui testID="pin" fx="pin-until distance:600px" />
      <Kui testID="bad" fx="horizontal-scroll travel:50% distance:-10px" />
      <Kui.ScrollView horizontal><Kui testID="outside" fx="pin-section" /></Kui.ScrollView>
    </Kui.ScrollView>
  </Kui.Provider>)
  const flow = anchor(tree, 'pin')
  measure.mockImplementation((ref) => ref.current === flow.instance ? box(-150) : box(0, 300))
  act(() => {
    layout(flow, 300, 80)
    move(tree, 'vertical', 680, { height: 680 })
  })
  flush()
  expect(painted(tree, 'pin')).toHaveAnimatedStyle({ transform: [{ translateY: 70 }] })
  expect(spacerHeights(tree)).toEqual([])
  expect(reporter.warn).toHaveBeenCalledWith(expect.stringContaining('require a vertical Kui.ScrollView ancestor'))
  expect(reporter.warn).toHaveBeenCalledWith('"horizontal-scroll": travel needs auto or an absolute length')
  expect(pinFrame).toHaveProperty('__closure', expect.arrayContaining([isPinHolding, progressBetween]))
  expect(isPinHolding).toHaveProperty('__workletHash', expect.any(Number))
})

it('honors an authored strip travel length independently of measured overflow', () => {
  const tree = mount(<Kui.ScrollView testID="scroll">
    <Kui testID="strip" fx="horizontal-scroll distance:200px travel:120px" />
  </Kui.ScrollView>)
  const flow = anchor(tree, 'strip')
  const strip = tree.root.findByType(PinRail)
  const clip = strip.findAllByType(View)[0]!
  const rail = strip.findByType(Animated.View).findAllByType(View)[0]!
  measure.mockImplementation((ref) => ref.current === flow.instance ? box(-100) : box(0, 300))
  act(() => {
    layout(flow, 300, 80)
    layout(clip, 300, 80)
    layout(rail, 600, 80)
    move(tree, 'scroll', 100)
  })
  flush()
  expect(rail).toHaveAnimatedStyle({ transform: [{ translateX: -60 }] })
})

it.each(['x', 'y'])('measures an inner Y pin 300 points down while its fade follows outer %s', (axis) => {
  const tree = mount(<Kui.ScrollView horizontal={axis === 'x'} testID="outer">
    <Kui.ScrollView testID="inner" nestedScrollEnabled>
      <Kui testID="pin" fx={`pin-section distance:200px, fade-in at:with ease:linear timeline:'scroll root ${axis}'`} />
    </Kui.ScrollView>
  </Kui.ScrollView>)
  const [outer, inner] = tree.root.findAllByType(Animated.ScrollView)
  const scroll = (view: ReactTestInstance, x: number, y: number) =>
    view.props.onScrollWorklet.workletEventHandler.worklet({
      contentOffset: { x, y }, contentSize: { width: 800, height: 800 },
      layoutMeasurement: { width: 300, height: 300 },
      contentInset: { top: 0, bottom: 0, left: 0, right: 0 }, eventName: 'onScroll',
    })
  const root = (offset: number) => scroll(outer!, axis === 'x' ? offset : 0, axis === 'y' ? offset : 0)
  const flow = anchor(tree, 'pin')
  const paint = painted(tree, 'pin')
  const [, nativeInner] = tree.root.findAllByType(ScrollView)
  let innerOffset = 0
  measure.mockImplementation((ref) => {
    if (ref.current === flow.instance) return box(300 - innerOffset)
    if (ref.current === nativeInner!.instance) return box(300, 300)
    return box(0, 300)
  })
  act(() => {
    layout(inner!, 300, 300)
    layout(flow, 300, 80)
    root(125)
  })
  innerOffset = 100
  act(() => scroll(inner!, 0, 100))
  flush()
  expect(paint).toHaveAnimatedStyle({ opacity: 0.25, transform: [{ translateY: 100 }] })
  act(() => root(250))
  flush()
  expect(paint).toHaveAnimatedStyle({ opacity: 0.5, transform: [{ translateY: 100 }] })
})
