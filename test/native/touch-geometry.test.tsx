import type { ReactElement } from 'react'
import { Platform, StyleSheet, Text, View } from 'react-native'
import { GestureStateManager } from 'react-native-gesture-handler'
import type { ManualGesture } from 'react-native-gesture-handler'
import { getByGestureTestId } from 'react-native-gesture-handler/jest-utils'
import { act, create } from 'react-test-renderer'
import type { ReactTestInstance, ReactTestRenderer } from 'react-test-renderer'
import { Circle } from 'react-native-svg'
import * as worklets from 'react-native-worklets'
import { Kui } from '../../src/native/index'
import type { Measurable } from '../../src/native/visibility'
import { cursorDotTarget, hostLocalPoint, sampleDistanceMove } from '../../src/shared/pointer/cursor'
import { magneticTarget } from '../../src/shared/pointer/magnetic'
import { focusTiltAngles, layerOffset, parallaxOffset, tiltAngles } from '../../src/shared/pointer/tilt'
import { answerOs } from './os'

jest.mock('react-native-reanimated', () => {
  const { useRef } = jest.requireActual('react')
  return {
    ...jest.requireActual('react-native-reanimated'), __esModule: true,
    useFrameCallback: () => useRef({ setActive: jest.fn() }).current,
  }
})

const trees: ReactTestRenderer[] = []
const measured: [number, number, number, number][] = []
beforeEach(() => {
  jest.useFakeTimers()
  const view = (View as unknown as { prototype: Measurable }).prototype
  jest.spyOn(view, 'measureInWindow').mockImplementation((read) => read(...measured.shift()!))
  jest.spyOn(worklets, 'scheduleOnUI').mockImplementation((fn: (...args: unknown[]) => void, ...args: unknown[]) => fn(...args))
  jest.spyOn(worklets, 'scheduleOnRN').mockImplementation((fn: (...args: unknown[]) => void, ...args: unknown[]) => fn(...args))
  jest.spyOn(GestureStateManager, 'fail').mockImplementation(() => undefined)
})
afterEach(() => {
  act(() => trees.splice(0).forEach((tree) => tree.unmount()))
  measured.length = 0
  jest.restoreAllMocks()
  jest.useRealTimers()
})

function mount(node: ReactElement) {
  let tree!: ReactTestRenderer
  const warn = jest.fn()
  const scene = (child: ReactElement, focused: boolean) => <Kui.Provider focused={focused} reporter={{ warn }}>{child}</Kui.Provider>
  act(() => { tree = create(scene(node, true)) })
  trees.push(tree)
  const views = () => tree.root.findAllByType(View)
  return { tree, warn, views, host: (id = 'target') => views().find(({ props }) => props.testID === id)!,
    overlays: () => views().filter(({ props }) => props.pointerEvents === 'none'),
    update: (child: ReactElement, focused = true) => act(() => tree.update(scene(child, focused))),
  }
}

function measure(...boxes: typeof measured) {
  measured.push(...boxes)
  act(() => jest.advanceTimersByTime(32))
}

const gesture = (id = 'target') => (getByGestureTestId(`${id}-touch`) as ManualGesture).config
const event = (absoluteX: number, absoluteY: number, id = 1) => ({
  handlerTag: 42, changedTouches: [{ id, x: 999, y: 999, absoluteX, absoluteY }],
}) as Parameters<NonNullable<ReturnType<typeof gesture>['onTouchesDown']>>[0]
const touch = (edge: 'Down' | 'Move' | 'Up' | 'Cancel', x: number, y: number, id = 1) =>
  act(() => {
    gesture()[`onTouches${edge}`]!(event(x, y, id))
    jest.runAllTicks()
  })
const pointer = (host: ReactTestInstance, edge: string, pointerType: string, [clientX, clientY] = [100, 80]) =>
  act(() => {
    host.props[`onPointer${edge}`]({ nativeEvent: { pointerType, clientX, clientY } })
    jest.runAllTicks()
  })
const styleOf = (node: ReactTestInstance) => node.props.jestAnimatedStyle.value
const text = (tree: ReactTestRenderer, label: string) => tree.root.findAllByType(Text).find(({ props }) => props.children === label)

it('[preset cursor-trail] maps (100,80) to (0,0), clips a distance-spaced trail and clears a canceled finger without a tap', () => {
  const tap = jest.fn()
  const scene = mount(<Kui.Pressable testID="target" fx="cursor-trail spacing:10px" onPress={tap} parts={{ trail: <Text>Trail</Text> }} />)
  measure([100, 80, 100, 80])
  expect(scene.overlays()).toHaveLength(0)
  const host = scene.host()
  pointer(host, 'Move', 'touch')
  expect(scene.overlays()).toHaveLength(0)
  act(() => gesture().onTouchesDown!({ ...event(0, 0), changedTouches: [] }))
  touch('Down', 100, 80)
  expect(scene.host()).toBe(host)
  const overlay = scene.overlays()[0]!
  expect(StyleSheet.flatten(overlay.props.style)).toMatchObject({ overflow: 'hidden' })
  expect(overlay.props).toMatchObject({ accessible: false, importantForAccessibility: 'no-hide-descendants' })
  const marks = () => scene.overlays()[0]!.findAllByType(View).slice(1).map(styleOf)
  expect(marks()[0]).toMatchObject({ opacity: 1, transform: [{ translateX: 0 }, { translateY: 0 }] })
  expect(text(scene.tree, 'Trail')).toBeDefined()
  touch('Down', 185, 130, 2)
  touch('Move', 185, 130, 2)
  touch('Up', 185, 130, 2)
  expect(marks()[0].transform).toEqual([{ translateX: 0 }, { translateY: 0 }])
  touch('Move', 123, 80)
  expect(marks().map(({ opacity, transform }) => [opacity, transform[0].translateX])).toEqual([[1, 20], [0.75, 10], [0.5, 0], [0, 0]])
  touch('Move', 201, 80)
  expect(marks().map(({ opacity }) => opacity)).toEqual([0, 0, 0, 0])
  touch('Move', 140, 90)
  expect(marks()[0].transform).toEqual([{ translateX: 40 }, { translateY: 10 }])
  touch('Cancel', 140, 90)
  expect(scene.overlays()).toHaveLength(0)
  expect(GestureStateManager.fail).toHaveBeenCalledWith(42)
  expect(tap).not.toHaveBeenCalled()
})

it.each([['magnetic radius:40', 7], ['magnetic-snap radius:40', 12]])('[preset %s] pulls and springs back beyond radius', (fx, x) => {
  const scene = mount(<Kui testID="target" fx={fx} style={{ transform: [{ scale: 2 }] }} />)
  measure([100, 80, 100, 80])
  touch('Down', 170, 120)
  act(() => jest.advanceTimersByTime(1800))
  expect(scene.host()).toHaveAnimatedStyle({ transform: [{ translateX: x }, { translateY: 0 }, { scale: 2 }] })
  touch('Move', 220, 120)
  act(() => jest.advanceTimersByTime(1800))
  expect(scene.host()).toHaveAnimatedStyle({ transform: [{ translateX: 0 }, { translateY: 0 }, { scale: 2 }] })
  touch('Up', 220, 120)
  expect(GestureStateManager.fail).toHaveBeenCalledWith(42)
})

it('[preset tilt-3d,tilt-parallax] tilts by full angle at the origin, respects keyboard focus and scales named layers', () => {
  const scene = mount(<Kui testID="target" fx="tilt-3d, tilt-parallax at:with" parts={{ 'layer:0.5': <Text>Half</Text>, other: <Text>Unused</Text> }} />)
  expect(styleOf(scene.host()).transform).toEqual([{ perspective: 800 }, { rotateX: '0deg' }, { rotateY: '0deg' }])
  measure([100, 80, 100, 80])
  const layer = scene.views().find(({ props }) => props.children?.props?.children === 'Half')!
  expect(text(scene.tree, 'Unused')).toBeUndefined()
  act(() => scene.host().props.onFocus({}))
  expect(styleOf(scene.host()).transform).toEqual([{ perspective: 800 }, { rotateX: '-7deg' }, { rotateY: '7deg' }])
  touch('Down', 100, 80)
  expect(styleOf(scene.host()).transform).toEqual([{ perspective: 800 }, { rotateX: '14deg' }, { rotateY: '-14deg' }])
  expect(styleOf(layer).transform).toEqual([{ translateX: -12 }, { translateY: -12 }])
  touch('Up', 100, 80)
  act(() => scene.host().props.onBlur({}))
  expect(styleOf(layer).transform).toEqual([{ translateX: 0 }, { translateY: 0 }])
  const whole = mount(<Kui testID="target" fx="tilt-parallax" />)
  measure([100, 80, 100, 80])
  touch('Down', 125, 140)
  expect(styleOf(whole.host()).transform).toEqual([{ translateX: -12 }, { translateY: 12 }])
})

it.each([['group-dim opacity:35%', 'opacity', [1, 0.35]], ['group-expand grow:3', 'flexGrow', [3, 1]]] as const)(
  '[preset %s] changes measured siblings for and restores them on cancel', (fx, property, values) => {
    const node = <Kui testID="target" fx={fx}><Text>A</Text><Text>B</Text></Kui>
    const scene = mount(node)
    measure([100, 80, 100, 80])
    const cells = scene.views().filter(({ props }) => ['A', 'B'].includes(props.children?.props?.children))
    const styles = () => cells.map((cell) => styleOf(cell)[property])
    cells.forEach((cell, i) => act(() => cell.props.onLayout({ nativeEvent: { layout: { x: i * 50, y: 0, width: 50, height: 80 } } })))
    touch('Down', 125, 120)
    act(() => jest.advanceTimersByTime(500))
    expect(styles()).toEqual(values)
    touch('Move', 175, 120)
    act(() => jest.advanceTimersByTime(500))
    expect(styles()).toEqual([...values].reverse())
    touch('Cancel', 175, 120)
    act(() => jest.advanceTimersByTime(500))
    expect(styles()).toEqual([1, 1])
  })

it('[preset proximity-field,proximity-glow] uses one field point for nearby independent glow cards and hides the ring outside the field', () => {
  const scene = mount(<Kui testID="target" fx="proximity-field">
    <Kui testID="near" fx="proximity-glow radius:100px width:2px outset:3px color:#369" />
    <Kui testID="far" fx="proximity-glow" />
  </Kui>)
  // Layout effects observe children before their parent.
  measure([140, 80, 40, 80], [500, 80, 40, 80], [100, 80, 450, 80])
  expect(scene.overlays().map((ring) => styleOf(ring).opacity)).toEqual([0, 0])
  touch('Down', 110, 100)
  expect(scene.overlays().map((ring) => styleOf(ring).opacity)).toEqual([0.7, 0])
  expect(StyleSheet.flatten(scene.overlays()[0]!.props.style)).toMatchObject({ borderWidth: 2, top: -3, borderColor: '#369' })
  touch('Move', 600, 100)
  expect(scene.overlays().map((ring) => styleOf(ring).opacity)).toEqual([0, 0])
  const orphan = mount(<Kui fx="proximity-glow" />)
  expect(orphan.overlays()).toHaveLength(0)
})

it('samples mouse and pen only, keeps user handlers, and uses a normal dot if difference blend is unsupported', () => {
  jest.replaceProperty(Platform, 'OS', 'android')
  jest.spyOn(Platform, 'Version', 'get').mockReturnValue(28)
  const onPointerMove = jest.fn()
  const onPointerCancel = jest.fn()
  const scene = mount(<Kui testID="target" fx="cursor-invert snap:center" onPointerMove={onPointerMove} onPointerCancel={onPointerCancel} />)
  measure([100, 80, 100, 80])
  expect(scene.warn.mock.calls).toEqual([['"cursor-invert": difference blend unavailable; using a high-contrast dot']])
  pointer(scene.host(), 'Move', 'touch')
  expect(scene.overlays()).toHaveLength(0)
  pointer(scene.host(), 'Move', 'mouse', [102, 85])
  const dot = scene.overlays()[0]!.findAllByType(View)[1]!
  act(() => jest.advanceTimersByTime(1600))
  // Reanimated's Jest renderer exposes animations started at mount as the settled spring object.
  expect(styleOf(dot)).toMatchObject({ opacity: 1, transform: [{ translateX: { current: 50 } }, { translateY: { current: 40 } }] })
  expect(StyleSheet.flatten(dot.props.style)).toMatchObject({ backgroundColor: '#17374f' })
  pointer(scene.host(), 'Leave', 'mouse')
  expect(scene.overlays()).toHaveLength(0)
  pointer(scene.host(), 'Move', 'pen')
  pointer(scene.host(), 'Cancel', 'pen')
  expect(scene.overlays()).toHaveLength(0)
  expect(onPointerMove).toHaveBeenCalledTimes(3)
  expect(onPointerCancel).toHaveBeenCalledTimes(1)
})

it('[preset cursor-label] keeps the first active touch ahead of hover, paints labels and clears the overlay on blur of the provider', () => {
  const node = <Kui testID="target" fx="cursor-label" />
  const scene = mount(node)
  touch('Down', 110, 90)
  // The point first arrives before the stable box is measured.
  const dot = scene.overlays()[0]!.findAllByType(View)[1]!
  expect(styleOf(dot).opacity).toBe(0)
  measure([100, 80, 100, 80])
  pointer(scene.host(), 'Move', 'pen', [133, 141])
  act(() => jest.advanceTimersByTime(1600))
  expect(dot).toHaveAnimatedStyle({ opacity: 1, transform: [{ translateX: 10 }, { translateY: 10 }] })
  expect(text(scene.tree, 'View')).toBeDefined()
  scene.update(node, false)
  expect(scene.overlays()).toHaveLength(0)
})

it.each(['cursor-follow', 'cursor-lag'])('[preset %s] paints a dot at the host-local pointer and removes it on leave', (fx) => {
  const scene = mount(<Kui testID="target" fx={fx} />)
  measure([100, 80, 100, 80])
  pointer(scene.host(), 'Move', 'mouse', [110, 105])
  const dot = scene.overlays()[0]!.findAllByType(View)[1]!
  act(() => jest.advanceTimersByTime(1600))
  expect(styleOf(dot)).toMatchObject({ opacity: 1, transform: [{ translateX: { current: 10 } }, { translateY: { current: 25 } }] })
  pointer(scene.host(), 'Leave', 'mouse')
  expect(scene.overlays()).toHaveLength(0)
})

it('[preset cursor-spotlight,cursor-invert] paints a clipped spotlight, and preserves a high-contrast dot on Android API 29', () => {
  const spot = mount(<Kui testID="target" fx="cursor-spotlight gradient:conic" />)
  measure([100, 80, 100, 80])
  touch('Down', 110, 100)
  const circle = spot.tree.root.findByType(Circle)
  expect(circle.props.jestAnimatedProps.value).toMatchObject({ cx: 10, cy: 20, r: 50, opacity: 1 })
  touch('Move', 95, 100)
  expect(circle.props.jestAnimatedProps.value.opacity).toBe(0)
  expect(spot.warn).toHaveBeenCalledWith('"cursor-spotlight": native spotlight uses a radial gradient')
  jest.replaceProperty(Platform, 'OS', 'android')
  jest.spyOn(Platform, 'Version', 'get').mockReturnValue(29)
  const invert = mount(<Kui testID="target" fx="cursor-invert timeline:pointer" />)
  measure([100, 80, 100, 80])
  touch('Down', 120, 90)
  const dot = invert.overlays()[0]!.findAllByType(View)[1]!
  expect(StyleSheet.flatten(dot.props.style)).toMatchObject({ backgroundColor: '#17374f' })
  expect(StyleSheet.flatten(dot.props.style)).not.toHaveProperty('mixBlendMode')
  expect(invert.warn.mock.calls).toEqual([['"cursor-invert": difference blend unavailable; using a high-contrast dot']])
})

it('reports browser-only options and unsupported timelines', () => {
  const unsupported = mount(<Kui fx="cursor-trail spacing:2em images:a.png, cursor-lag match:text, tilt-3d timeline:scroll" />)
  expect(unsupported.warn.mock.calls.flat()).toContain('"cursor-trail": parameter "spacing" needs a native length in px')
  expect(unsupported.warn.mock.calls.flat()).toContain('"cursor-trail": parameter "images" is browser-only; use the native trail part')
  expect(unsupported.warn.mock.calls.flat()).toContain('"cursor-lag": CSS cursor selectors and text matching are browser-only')
  const timeline = mount(<Kui fx="cursor-follow timeline:scroll" />)
  expect(timeline.warn).toHaveBeenCalledWith('"cursor-follow": timeline:scroll has no native touch driver')
})

it('preserves Pressable function children and centers a radial spotlight', () => {
  const target = <Kui.Pressable testID="target" fx="cursor-spotlight, tilt-parallax" parts={{ 'layer:1': <Text>Layer</Text> }}>
    {() => <Text>Readable</Text>}
  </Kui.Pressable>
  const spot = mount(target)
  expect(text(spot.tree, 'Readable')).toBeDefined()
  expect(text(spot.tree, 'Layer')).toBeDefined()
  measure([100, 80, 100, 80])
  touch('Down', 150, 120)
  expect(spot.tree.root.findByType(Circle).props.jestAnimatedProps.value).toMatchObject({ cx: 50, cy: 40, opacity: 1 })
  expect(spot.warn).not.toHaveBeenCalled()
  spot.update(target, false)
  expect(spot.overlays()).toHaveLength(0)
})

it('keeps group feedback usable under reduced motion without mounting cursors', () => {
  answerOs(true)
  const group = mount(<Kui testID="target" fx="group-dim"><Text>One</Text><Text>Two</Text></Kui>)
  measure([100, 80, 100, 80])
  const cells = group.views().filter(({ props }) => ['One', 'Two'].includes(props.children?.props?.children))
  cells.forEach((cell, i) => act(() => cell.props.onLayout({ nativeEvent: { layout: { x: i * 50, y: 0, width: 50, height: 80 } } })))
  touch('Down', 125, 120)
  act(() => jest.advanceTimersByTime(500))
  expect(cells.map((cell) => styleOf(cell).opacity)).toEqual([1, 0.4])
  const reduced = mount(<Kui testID="target" fx="cursor-follow" />)
  expect(reduced.host().props.onPointerMove).toBeUndefined()
})

it('compiles the raw touch callbacks and every shared hot numeric dependency into worklets', () => {
  mount(<Kui testID="target" fx="cursor-trail" />)
  const { onTouchesDown, onTouchesMove, onTouchesUp, onTouchesCancel } = gesture()
  for (const fn of [onTouchesDown, onTouchesMove, onTouchesUp, onTouchesCancel, cursorDotTarget, hostLocalPoint,
    sampleDistanceMove, magneticTarget, focusTiltAngles, layerOffset, parallaxOffset, tiltAngles]) {
    expect(fn).toHaveProperty('__workletHash', expect.any(Number))
  }
  for (const fn of [parallaxOffset, tiltAngles]) {
    const captures = (fn as typeof fn & { __closure: unknown[] }).__closure
    expect(captures.find((value) => typeof value === 'function' && value.name === 'centeredOffset'))
      .toHaveProperty('__workletHash', expect.any(Number))
  }
})

it('still requests difference blending on iOS', () => {
  jest.replaceProperty(Platform, 'OS', 'ios')
  const scene = mount(<Kui testID="target" fx="cursor-invert" />)
  measure([100, 80, 100, 80])
  touch('Down', 120, 90)
  const dot = scene.overlays()[0]!.findAllByType(View)[1]!
  expect(StyleSheet.flatten(dot.props.style)).toMatchObject({ mixBlendMode: 'difference', backgroundColor: '#fff' })
  expect(scene.warn).not.toHaveBeenCalled()
})
