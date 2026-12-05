import { View } from 'react-native'
import type { LayoutRectangle } from 'react-native'
import type { PanGesture } from 'react-native-gesture-handler'
import { createGestureController, getByGestureTestId } from 'react-native-gesture-handler/jest-utils'
import * as reanimated from 'react-native-reanimated'
import { act, create } from 'react-test-renderer'
import type { ReactElement } from 'react'
import type { ReactTestInstance, ReactTestRenderer } from 'react-test-renderer'
import * as worklets from 'react-native-worklets'
import { Kui, useKui } from '../../src/native/index'
import type { KuiProps } from '../../src/native/index'
import { movePan, REST_PAN } from '../../src/native/gesture/pan'

jest.mock('react-native-reanimated', () => {
  const { useRef } = jest.requireActual('react')
  return {
    __esModule: true, ...jest.requireActual('react-native-reanimated'),
    useFrameCallback: () => useRef({ isActive: false, callbackId: 0, setActive: () => undefined }).current,
  }
})

const trees: ReactTestRenderer[] = []
const { getAnimatedStyle } = reanimated as unknown as { getAnimatedStyle(component: object): Record<string, unknown> }
beforeEach(() => {
  jest.spyOn(worklets, 'scheduleOnUI').mockImplementation((fn: (...args: unknown[]) => void, ...args: unknown[]) => fn(...args))
})
afterEach(() => {
  act(() => trees.splice(0).forEach((tree) => tree.unmount()))
  jest.restoreAllMocks()
})

const gesture = (id = 'mover') => getByGestureTestId(id) as PanGesture
const controller = (id?: string) => createGestureController(gesture(id))
const box: LayoutRectangle = { x: 0, y: 0, width: 20, height: 20 }
const layout = (node: ReactTestInstance, rect: LayoutRectangle) => act(() => node.props.onLayout({ nativeEvent: { layout: rect } }))

function mount(children: ReactElement) {
  let tree!: ReactTestRenderer
  const reporter = { warn: jest.fn() }
  act(() => { tree = create(<Kui.Provider reporter={reporter}>{children}</Kui.Provider>) })
  trees.push(tree)
  const views = () => tree.root.findAllByType(View)
  const painted = (id = 'mover') => views().find((view) => view.props.testID === id)!
  return {
    tree, reporter, painted,
    transform: (id?: string) => getAnimatedStyle(painted(id)).transform,
    host: (rect: LayoutRectangle) => layout(views().find((view) => view.props.collapsable === false && view.props.onLayout)!, rect),
    parent: (rect: LayoutRectangle) => layout(views().find((view) => view.props.accessibilityElementsHidden)!, rect),
    update: (next: ReactElement) => act(() => tree.update(<Kui.Provider reporter={reporter}>{next}</Kui.Provider>)),
  }
}

function mover(props: KuiProps) {
  return <Kui {...props} testID="mover" />
}

function pickUp(pan: ReturnType<typeof controller>) {
  act(() => { pan.begin(); pan.activate() })
}

function move(pan: ReturnType<typeof controller>, translationX: number, translationY: number) {
  act(() => pan.update({ translationX, translationY, velocityX: 0, velocityY: 0 }))
}

it('[preset drag-x] paints only x, keeps rotation and authored transforms, and snaps to the nearest detent', () => {
  const onLayout = jest.fn()
  const view = mount(mover({ fx: 'drag-x detents:"0 100", rotate-static angle:30deg', style: { transform: [{ scale: 2 }] }, onLayout }))
  view.host(box)
  expect(onLayout).toHaveBeenCalledWith({ nativeEvent: { layout: box } })
  const { onActivate, onUpdate, onDeactivate } = gesture().config
  for (const callback of [onActivate, onUpdate, onDeactivate]) {
    expect(callback).toHaveProperty('__workletHash', expect.any(Number))
  }
  const pan = controller()
  pickUp(pan)
  move(pan, 60, 20)
  expect(view.transform()).toEqual([{ translateX: 60 }, { rotate: '30deg' }, { scale: 2 }])
  act(() => pan.end())
  expect(view.transform()).toEqual([{ translateX: 100 }, { rotate: '30deg' }, { scale: 2 }])
  expect(view.reporter.warn).not.toHaveBeenCalled()
})

it('[preset drag] locks the first moving sample and releases the lock on cancellation', () => {
  const view = mount(mover({ fx: { effect: 'drag', lock: 'dominant' } }))
  const pan = controller()
  pickUp(pan)
  move(pan, 0, 0)
  move(pan, 14, 35)
  move(pan, 60, 42)
  expect(view.transform()).toEqual([{ translateX: 0 }, { translateY: 42 }])
  act(() => pan.cancel())
  pickUp(pan)
  move(pan, 30, 20)
  expect(view.transform()).toEqual([{ translateX: 30 }, { translateY: 42 }])
  act(() => pan.end())
})

it('recomputes the range from the stable host and resized parent, and drops elastic overhang on release', () => {
  const view = mount(mover({ fx: 'drag-x limits:parent bounds:40 resistance:1 wrap:30' }))
  expect(gesture().config.enabled).toBe(false)
  view.host({ ...box, x: 10 })
  view.parent({ ...box, width: 130 })
  const pan = controller()
  pickUp(pan)
  move(pan, 140, 20)
  // The positive edge is 130 - 10 - 20 = 100. Forty points of overhang render as 20.
  expect(view.transform()).toEqual([{ translateX: 120 }])
  view.parent({ ...box, width: 90 })
  expect(view.transform()).toEqual([{ translateX: expect.closeTo(86.667, 2) }])
  act(() => pan.end())
  expect(view.transform()).toEqual([{ translateX: 60 }])
  view.host({ ...box, x: 20, width: 40 })
  expect(view.transform()).toEqual([{ translateX: 30 }])
  view.parent({ ...box, width: 130 })
  expect(view.transform()).toEqual([{ translateX: 30 }])
})

it('wraps both signed axes and preserves its logical offset through another pickup', () => {
  function Controlled() {
    const motion = useKui([{ effect: 'drag', wrap: '100 70' }])
    return mover({ motion })
  }
  const view = mount(<Controlled />)
  const pan = controller()
  pickUp(pan)
  move(pan, -32, 157)
  expect(view.transform()).toEqual([{ translateX: 68 }, { translateY: 17 }])
  act(() => pan.end())
  pickUp(pan)
  move(pan, 35, -20)
  expect(view.transform()).toEqual([{ translateX: 3 }, { translateY: 67 }])
})

it('keeps parent-limited movement finite at zero authored resistance', () => {
  const view = mount(mover({ fx: 'drag-x limits:parent resistance:0' }))
  view.parent({ ...box, width: 120 })
  view.host(box)
  const pan = controller()
  pickUp(pan)
  move(pan, 100, 0)
  expect(view.transform()).toEqual([{ translateX: 100 }])
})

it('[preset drag-y] resists a numeric bound and lets an explicit y axis take precedence over dominant locking', () => {
  const view = mount(<Kui.Pressable testID="mover" fx="drag-y bounds:40 resistance:1 lock:dominant" />)
  const pan = controller()
  pickUp(pan)
  move(pan, 80, 40)
  expect(view.transform()).toEqual([{ translateY: 20 }])
  act(() => pan.end())
  view.update(<Kui.Pressable testID="mover" fx="drag-y" />)
  expect(view.transform()).toEqual([{ translateY: 0 }])
})

it('uses the nearest scroll direction and leaves the horizontal drag idle when y fails it', () => {
  const view = mount(<Kui.ScrollView horizontal><Kui.ScrollView>
    {mover({ fx: 'drag-x' })}
  </Kui.ScrollView></Kui.ScrollView>)
  const { config, gestureRelations } = gesture()
  expect(config).toMatchObject({ activeOffsetXStart: -4, activeOffsetXEnd: 4, failOffsetYStart: -4, failOffsetYEnd: 4 })
  expect(gestureRelations.blocksHandlers).toHaveLength(1)
  const pan = controller()
  // RNGH's controller does not evaluate native offsets. Feed the failed state from the
  // configured y limit and verify the host neither moves nor retains the failed touch.
  act(() => { pan.begin(); pan.fail({ translationX: 2, translationY: 30 }) })
  expect(view.transform()).toEqual([{ translateX: 0 }])
  pickUp(pan)
  move(pan, 20, 2)
  expect(view.transform()).toEqual([{ translateX: 20 }])
})

it('mirrors the arbitration for a y drag inside a horizontal scroller', () => {
  mount(<Kui.ScrollView horizontal>{mover({ fx: 'drag-y' })}</Kui.ScrollView>)
  expect(gesture().config).toMatchObject({ activeOffsetYStart: -4, activeOffsetYEnd: 4, failOffsetXStart: -4, failOffsetXEnd: 4 })
  expect(gesture().gestureRelations.blocksHandlers).toHaveLength(1)
})

it('warns for malformed drag parameters and unsupported hosts', () => {
  const view = mount(<View>
    {mover({ fx: 'drag-x detents:"0 bad" wrap:-1 limits:.box' })}
    <Kui.Text fx="drag" />
  </View>)
  expect(view.reporter.warn.mock.calls.flat()).toEqual(expect.arrayContaining([
    '"drag-x": detents needs space-separated pixel numbers', '"drag-x": wrap needs one or two positive pixel periods',
    '"drag-x": limits only supports "parent" on native', '"drag": no renderer for the "text" host',
  ]))
  const pan = controller()
  pickUp(pan)
  move(pan, 16, 6)
  act(() => pan.end())
  expect(view.transform()).toEqual([{ translateX: 16 }])
})

it('ignores a late update after ownership has ended', () => {
  expect(movePan(REST_PAN, { dx: 50, dy: 20, vx: 0, vy: 0 }, {
    axis: 'both', dominant: false, bounded: false, bounds: 0, resistance: 0.55, periods: { x: 0, y: 0 }, detents: [],
    release: undefined,
  })).toEqual({ axis: 'both', offset: { x: 0, y: 0 } })
})

it('projects a second bounded pickup from the logical 15-point drag', () => {
  const view = mount(mover({ fx: 'drag-x bounds:80' }))
  const pan = controller()
  pickUp(pan)
  move(pan, 15, 0)
  expect(view.transform()).toEqual([{ translateX: expect.closeTo(20.34, 2) }])
  act(() => pan.end())
  pickUp(pan)
  move(pan, 1, 0)
  expect(view.transform()).toEqual([{ translateX: expect.closeTo(21.3333, 2) }])
})
