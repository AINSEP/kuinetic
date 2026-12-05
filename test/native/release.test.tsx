import { AccessibilityInfo, View } from 'react-native'
import type { LongPressGesture, PanGesture } from 'react-native-gesture-handler'
import { createGestureController, getByGestureTestId } from 'react-native-gesture-handler/jest-utils'
import * as reanimated from 'react-native-reanimated'
import { act, create } from 'react-test-renderer'
import type { ReactElement } from 'react'
import * as worklets from 'react-native-worklets'
import { Kui } from '../../src/native/index'
import type { KuiProps } from '../../src/native/index'
import { answerOs } from './os'

jest.mock('react-native-reanimated', () => {
  const { useRef } = jest.requireActual('react')
  return {
    __esModule: true, ...jest.requireActual('react-native-reanimated'),
    useFrameCallback: () => useRef({ isActive: false, callbackId: 0, setActive: () => undefined }).current,
  }
})

const frames: Parameters<typeof globalThis.requestAnimationFrame>[0][] = []
const mockMessages: (() => void)[] = []
const trees: ReturnType<typeof create>[] = []
const { getAnimatedStyle } = reanimated as unknown as { getAnimatedStyle(component: object): Record<string, unknown> }

beforeEach(() => {
  answerOs(false)
  jest.spyOn(globalThis, 'requestAnimationFrame').mockImplementation((frame) => frames.push(frame))
  jest.spyOn(worklets, 'scheduleOnUI').mockImplementation((fn: (...args: unknown[]) => void, ...args: unknown[]) => fn(...args))
  jest.spyOn(worklets, 'scheduleOnRN').mockImplementation((fn: (...args: unknown[]) => void, ...args: unknown[]) => {
    mockMessages.push(() => fn(...args))
  })
})

afterEach(() => {
  act(() => trees.splice(0).forEach((tree) => tree.unmount()))
  frames.length = 0
  mockMessages.length = 0
  jest.restoreAllMocks()
})

const handle = (props: KuiProps) => <Kui {...props} testID="handle" />
const getPan = () => createGestureController(getByGestureTestId('handle') as PanGesture)
const frameAt = (time: number) => act(() => frames.splice(0).forEach((frame) => frame(time)))
const flush = () => act(() => mockMessages.splice(0).forEach((deliver) => deliver()))
const pickup = (pan: ReturnType<typeof getPan>) => act(() => { pan.begin(); pan.activate() })
const move = (pan: ReturnType<typeof getPan>, translationX: number, translationY = 0) => {
  act(() => pan.update({ translationX, translationY }))
}

function mount(child: ReactElement) {
  const reporter = { warn: jest.fn() }
  const root = (node: ReactElement, focused = true) => <Kui.Provider focused={focused} reporter={reporter}>{node}</Kui.Provider>
  let tree!: ReturnType<typeof create>
  act(() => { tree = create(root(child)) })
  trees.push(tree)
  const views = () => tree.root.findAllByType(View)
  return {
    reporter,
    transform: () => getAnimatedStyle(views().find((view) => view.props.testID === 'handle')!).transform,
    update: (node: ReactElement, focused?: boolean) => act(() => tree.update(root(node, focused))),
    layout: (width: number, height: number, parent = false) => act(() => {
      const view = views().find(({ props }) => parent ? props.accessibilityElementsHidden : props.collapsable === false && props.onLayout)!
      view.props.onLayout({ nativeEvent: { layout: { x: 0, y: 0, width, height } } })
    }),
  }
}

function reduceMotion() {
  const subscription = jest.mocked(AccessibilityInfo.addEventListener).mock.calls.find(([event]) => event === 'reduceMotionChanged')!
  act(() => subscription[1](true))
}

it('[preset throwable] re-grabs a moving throw at x=42, stops its frame, and starts the next drag there', () => {
  const onGestureComplete = jest.fn()
  const view = mount(handle({ fx: 'throwable axis:x', inputs: { onGestureComplete } }))
  const pan = getPan()
  pickup(pan)
  move(pan, 39.856)
  act(() => pan.end({ velocityX: 500, velocityY: 900 }))
  frameAt(100)
  // Throwable's web preset has k=180, damping=18 and 0.2 s momentum. Over 4 ms,
  // v becomes 536 and advances 2.144 points from 39.856.
  frameAt(104)
  expect(view.transform()).toEqual([{ translateX: expect.closeTo(42, 8) }])
  pickup(pan)
  frameAt(120)
  expect(view.transform()).toEqual([{ translateX: expect.closeTo(42, 8) }])
  expect(frames).toHaveLength(0)
  move(pan, 8)
  expect(view.transform()).toEqual([{ translateX: expect.closeTo(50, 8) }])
  act(() => pan.end({ velocityX: 0 }))
  frameAt(140)
  flush()
  expect(onGestureComplete).toHaveBeenCalledTimes(1)
})

it('[preset drag-inertia] rejects a queued completion overtaken by a re-grab and ignores canceled release velocity', () => {
  const onGestureComplete = jest.fn()
  const view = mount(handle({ fx: 'drag-inertia axis:x', inputs: { onGestureComplete } }))
  const pan = getPan()
  pickup(pan)
  move(pan, 25)
  act(() => pan.end({ velocityX: 0 }))
  frameAt(100)
  expect(mockMessages).toHaveLength(1)
  pickup(pan)
  move(pan, 5)
  act(() => pan.cancel({ velocityX: 1000 }))
  flush()
  expect(view.transform()).toEqual([{ translateX: 30 }])
  expect(onGestureComplete).not.toHaveBeenCalled()
  expect(frames).toHaveLength(0)
})

it.each([
  { fx: 'elastic-pull axis:x', dx: 40, dy: 0, axis: 'translateX', pulled: 38.095238 },
  { fx: 'rubber-band axis:y', dx: 0, dy: 120, axis: 'translateY', pulled: 77.419355 },
  { fx: 'snap-back axis:x', dx: 40, dy: 0, axis: 'translateX', pulled: 40 },
])('[preset $fx] uses the registry preset and finishes at the origin', ({ fx, dx, dy, axis, pulled }) => {
  const onGestureComplete = jest.fn()
  const view = mount(handle({ fx, inputs: { onGestureComplete } }))
  const pan = getPan()
  pickup(pan)
  move(pan, dx, dy)
  expect(view.transform()).toEqual([{ [axis]: expect.closeTo(pulled, 5) }])
  act(() => pan.end())
  for (let ms = 0; ms <= 2000; ms += 16) frameAt(ms)
  expect(view.transform()).toEqual([{ [axis]: 0 }])
  expect(frames).toHaveLength(0)
  flush()
  expect(onGestureComplete).toHaveBeenCalledTimes(1)
})

it('re-aims an edge return after parent resize and suppresses inertia with return:edge', () => {
  const view = mount(handle({ fx: 'drag-x limits:parent return:edge inertia:true' }))
  view.layout(120, 100, true)
  view.layout(20, 20)
  const pan = getPan()
  pickup(pan)
  move(pan, 130)
  act(() => pan.end({ velocityX: -1000 }))
  frameAt(0)
  view.layout(90, 100, true)
  for (let ms = 16; ms <= 2000; ms += 16) frameAt(ms)
  expect(view.transform()).toEqual([{ translateX: 70 }])
  flush()
})

it('settles immediately under reduced motion and preserves completion and input', () => {
  const onGestureComplete = jest.fn()
  const onSwipe = jest.fn()
  answerOs(true)
  const view = mount(handle({ fx: 'drag-inertia axis:x, swipe-x', inputs: { onGestureComplete, onSwipe } }))
  const pan = getPan()
  pickup(pan)
  move(pan, 34)
  act(() => pan.end({ velocityX: 1000 }))
  expect(view.transform()).toEqual([{ translateX: 34 }])
  flush()
  expect(onGestureComplete).toHaveBeenCalledTimes(1)
  expect(onSwipe).toHaveBeenCalledWith('right')
  frameAt(16)
  expect(view.transform()).toEqual([{ translateX: 34 }])
  expect(frames).toHaveLength(0)
})

it('finishes an existing return once when the OS enables reduced motion', () => {
  const onGestureComplete = jest.fn()
  const view = mount(handle({ fx: 'snap-back', inputs: { onGestureComplete } }))
  const pan = getPan()
  pickup(pan)
  move(pan, 60, 30)
  act(() => pan.end())
  frameAt(0)
  reduceMotion()
  frameAt(16)
  flush()
  expect(view.transform()).toEqual([{ translateX: 0 }, { translateY: 0 }])
  expect(onGestureComplete).toHaveBeenCalledTimes(1)
  expect(frames).toHaveLength(0)
})

it('settles slow or non-finite integration at a finite target', () => {
  const onGestureComplete = jest.fn()
  const view = mount(handle({ fx: 'snap-back axis:x stiffness:1 damping:0.1 mass:10000', inputs: { onGestureComplete } }))
  const pan = getPan()
  pickup(pan)
  move(pan, 80)
  act(() => pan.end())
  frameAt(100)
  frameAt(10100)
  expect(view.transform()).toEqual([{ translateX: 0 }])
  flush()
  expect(onGestureComplete).toHaveBeenCalledTimes(1)
  view.update(handle({ fx: 'throwable axis:x momentum:2', inputs: { onGestureComplete } }))
  pickup(pan)
  move(pan, 20)
  act(() => pan.end({ velocityX: 1e308 }))
  frameAt(0)
  frameAt(4)
  expect(view.transform()).toEqual([{ translateX: 20 }])
  flush()
  expect(onGestureComplete).toHaveBeenCalledTimes(2)
})

it.each(['swipe', 'swipe-y'])('[preset %s] uses release velocity and ignores slow or cancelled swipes', (name) => {
  const onSwipe = jest.fn()
  mount(handle({ fx: `${name} velocity:500${name === 'swipe' ? ' axis:y' : ''}`, inputs: { onSwipe } }))
  const pan = getPan()
  pickup(pan)
  move(pan, 10, 20)
  act(() => pan.end({ velocityX: 1200, velocityY: 499 }))
  pickup(pan)
  act(() => pan.cancel({ velocityY: 900 }))
  flush()
  expect(onSwipe).not.toHaveBeenCalled()
  pickup(pan)
  act(() => pan.end({ velocityX: 1200, velocityY: -500 }))
  flush()
  expect(onSwipe.mock.calls).toEqual([['up']])
})

it('[preset long-press] honors the authored hold duration and emits once on activation and zero on a failed hold', () => {
  const onLongPress = jest.fn()
  const onPress = jest.fn()
  mount(<Kui.Pressable fx="long-press 650ms" testID="handle" inputs={{ onLongPress }} onPress={onPress} style={() => ({ opacity: 1 })} />)
  const gesture = getByGestureTestId('handle') as LongPressGesture
  expect(gesture.config).toMatchObject({ minDurationMs: 650, onActivate: expect.any(Function) })
  expect(gesture.config.onActivate).toHaveProperty('__workletHash', expect.any(Number))
  const hold = createGestureController(gesture)
  act(() => { hold.begin(); hold.fail({ duration: 649 }) })
  flush()
  expect(onLongPress).not.toHaveBeenCalled()
  act(() => { hold.begin(); hold.activate({ duration: 650 }); hold.end({ duration: 800 }) })
  flush()
  expect(onLongPress).toHaveBeenCalledTimes(1)
  expect(onPress).not.toHaveBeenCalled()
})

it('[preset swipe-x] composes hold with pan and discards queued results from a replaced declaration', () => {
  const onLongPress = jest.fn()
  const onSwipe = jest.fn()
  const onGestureComplete = jest.fn()
  const fx = 'drag-x, swipe-x, long-press'
  const view = mount(handle({ fx, inputs: { onLongPress, onSwipe, onGestureComplete } }))
  const gesture = getByGestureTestId('handle-hold') as LongPressGesture
  expect(gesture.config).toHaveProperty('minDurationMs', 500)
  const hold = createGestureController(gesture)
  act(() => { hold.begin(); hold.activate(); hold.end() })
  const pan = getPan()
  pickup(pan)
  act(() => pan.end({ velocityX: 400 }))
  expect(mockMessages).toHaveLength(3)
  view.update(handle({ fx: 'drag-y' }))
  flush()
  expect([onLongPress, onSwipe, onGestureComplete].map((fn) => fn.mock.calls.length)).toEqual([0, 0, 0])
})

it('uses the latest callbacks and cancels a settle when the screen loses focus', () => {
  const first = jest.fn()
  const latest = jest.fn()
  const fx = 'throwable axis:x'
  const node = handle({ fx, inputs: { onGestureComplete: latest } })
  const view = mount(handle({ fx, inputs: { onGestureComplete: first } }))
  const pan = getPan()
  pickup(pan)
  act(() => pan.end({ velocityX: 0 }))
  frameAt(0)
  view.update(node)
  flush()
  expect(first).not.toHaveBeenCalled()
  expect(latest).toHaveBeenCalledTimes(1)
  pickup(pan)
  act(() => pan.end({ velocityX: 600 }))
  view.update(node, false)
  frameAt(16)
  flush()
  expect(latest).toHaveBeenCalledTimes(1)
  expect(frames).toHaveLength(0)
  view.update(node)
  pickup(pan)
  move(pan, 12)
  view.update(node, false)
  view.update(node)
  // The mock can deliver the old touch's end after the screen has regained focus.
  act(() => pan.end({ velocityX: 800 }))
  frameAt(32)
  flush()
  expect(view.transform()).toEqual([{ translateX: 12 }])
  expect(latest).toHaveBeenCalledTimes(1)
})

it('diagnoses edge return without a parent limit and gesture input on an unsupported host', () => {
  const view = mount(<View><Kui fx="snap-back return:edge" /><Kui.Text fx="swipe, long-press" /></View>)
  expect(view.reporter.warn.mock.calls.flat()).toEqual([
    '"snap-back": return:edge needs limits:parent', '"swipe": no renderer for the "text" host', '"long-press": no renderer for the "text" host',
  ])
})

it('disables a Pressable hold and invalidates an activation queued before disabling', () => {
  const onLongPress = jest.fn()
  const button = (disabled: boolean) => (
    <Kui.Pressable disabled={disabled} testID="handle" fx="long-press" inputs={{ onLongPress }} />
  )
  const view = mount(button(true))
  const hold = () => getByGestureTestId('handle') as LongPressGesture
  act(() => hold().config.onActivate!({} as Parameters<NonNullable<LongPressGesture['config']['onActivate']>>[0]))
  flush()
  expect(onLongPress).not.toHaveBeenCalled()
  expect(hold().config.enabled).toBe(false)

  view.update(button(false))
  expect(hold().config.enabled).toBe(true)
  const recognizer = createGestureController(hold())
  act(() => { recognizer.begin(); recognizer.activate(); recognizer.end() })
  expect(mockMessages).toHaveLength(1)
  view.update(button(true))
  view.update(button(false))
  flush()
  expect(onLongPress).not.toHaveBeenCalled()
})

it('diagnoses drag-x with swipe-y when the horizontal recognizer cannot activate on a vertical flick', () => {
  const onSwipe = jest.fn()
  const view = mount(handle({ fx: 'drag-x, swipe-y', inputs: { onSwipe } }))
  const gesture = getByGestureTestId('handle') as PanGesture
  expect(gesture.config).toMatchObject({ activeOffsetXStart: -4, activeOffsetXEnd: 4 })
  const pan = createGestureController(gesture)
  act(() => { pan.begin(); pan.fail({ translationX: 0, translationY: 50, velocityY: 900 }) })
  flush()
  expect(onSwipe).not.toHaveBeenCalled()
  expect(view.reporter.warn).toHaveBeenCalledWith('"swipe-y": swipe axis "y" is incompatible with drag axis "x"')
})
