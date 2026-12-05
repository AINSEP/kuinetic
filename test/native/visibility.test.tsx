import { createRef, useContext } from 'react'
import type { ComponentRef, ReactElement } from 'react'
import { Dimensions, ScrollView, StyleSheet, View } from 'react-native'
import { act, create } from 'react-test-renderer'
import type { ReactTestRenderer } from 'react-test-renderer'
import Animated, { useAnimatedScrollHandler } from 'react-native-reanimated'
import * as worklets from 'react-native-worklets'
import { Kui, useKui } from '../../src/native/index'
import type { KuiController, KuiScrollViewProps } from '../../src/native/index'
import { resolveNativeActivation } from '../../src/native/activation'
import { KuiPlayheadContext, KuiScrollContext } from '../../src/native/context'
import { useVisibility } from '../../src/native/visibility'
import type { Measurable } from '../../src/native/visibility'
import { toThresholdRatio } from '../../src/shared/activation'

const mockFrames: Array<(info: object) => void> = []
jest.mock('react-native-reanimated', () => {
  const actual = jest.requireActual('react-native-reanimated')
  const { useRef } = jest.requireActual('react')
  return Object.assign({ __esModule: true }, actual, {
    useFrameCallback: (frame: (info: object) => void) => {
      mockFrames.push(frame)
      return useRef({ setActive: () => undefined }).current
    },
  })
})

type Read = Parameters<Measurable['measureInWindow']>[0]
type Rect = Parameters<Read>
type MockHost = Measurable & { props: { testID?: string; children?: ReactElement<{ testID?: string }> } }
const viewMock = (View as unknown as { prototype: MockHost }).prototype
const scrollMock = (ScrollView as unknown as { prototype: MockHost }).prototype
const trees: ReactTestRenderer[] = []
const frames = new Map<number, (time: number) => void>()
let nextFrame = 0
const boxes = new Map<string, Rect>()
const postponed = new Map<string, () => void>()
const asyncReads = new Set<string>()
const reads: string[] = []
const controllers = new Map<string, KuiController>()
const dimensions = { width: 100, height: 100, scale: 1, fontScale: 1 }
const remove = jest.fn()
let resize!: Parameters<typeof Dimensions.addEventListener>[1]

function measure(this: MockHost, read: Read) {
  const id = this.props.testID ?? this.props.children?.props.testID
  const rect = boxes.get(id!)!
  reads.push(id!)
  if (asyncReads.delete(id!)) postponed.set(id!, () => read(...rect))
  else read(...rect)
}

beforeEach(() => {
  dimensions.width = 100
  boxes.clear()
  postponed.clear()
  asyncReads.clear()
  controllers.clear()
  reads.length = 0
  mockFrames.length = 0
  remove.mockClear()
  jest.spyOn(globalThis, 'requestAnimationFrame').mockImplementation((frame) => {
    const id = nextFrame++
    frames.set(id, frame)
    return id
  })
  jest.spyOn(globalThis, 'cancelAnimationFrame').mockImplementation((id) => {
    if (id !== undefined && id !== null) frames.delete(id)
  })
  jest.spyOn(Dimensions, 'get').mockReturnValue(dimensions)
  jest.spyOn(Dimensions, 'addEventListener').mockImplementation((_, listener) => {
    resize = listener
    return { remove }
  })
  jest.spyOn(viewMock, 'measureInWindow').mockImplementation(measure)
  jest.spyOn(scrollMock, 'measureInWindow').mockImplementation(measure)
  jest.spyOn(worklets, 'scheduleOnUI').mockImplementation((fn: (...args: unknown[]) => void, ...args: unknown[]) => fn(...args))
  jest.spyOn(worklets, 'scheduleOnRN').mockImplementation((fn: (...args: unknown[]) => void, ...args: unknown[]) => fn(...args))
})

afterEach(() => {
  act(() => trees.splice(0).forEach((tree) => tree.unmount()))
  flush()
  jest.mocked(viewMock.measureInWindow).mockReset()
  jest.mocked(scrollMock.measureInWindow).mockReset()
  jest.restoreAllMocks()
})

function mount(element: ReactElement) {
  let tree!: ReactTestRenderer
  act(() => { tree = create(element) })
  trees.push(tree)
  return tree
}

function flush() {
  const callbacks = [...frames.values()]
  frames.clear()
  act(() => callbacks.forEach((frame) => frame(0)))
}

function advance(ms: number) {
  act(() => mockFrames.at(-1)!({ timestamp: ms, timeSinceFirstFrame: ms, timeSincePreviousFrame: ms }))
}

function Probe({ id = 'host' }: { id?: string }) {
  controllers.set(id, useContext(KuiPlayheadContext)!)
  return null
}

const state = (id = 'host') => controllers.get(id)!.state.value
const elapsed = () => controllers.get('host')!.elapsed.value
const FX = 'fade-up 1000ms ease:linear'
const PAIR = `${FX} on:enter/leave`
const layoutEvent = { nativeEvent: { layout: { x: 0, y: 0, width: 20, height: 20 } } }
const scrollEvent = { nativeEvent: { contentOffset: { x: 0, y: 10 } } }

const stableBox = (tree: ReactTestRenderer, id = 'host') => tree.root.findAllByType(View)
  .find((node) => node.props.collapsable === false && node.props.pointerEvents === 'box-none' && node.props.children.props.testID === id)!
const scrollBox = (tree: ReactTestRenderer, id: string) => tree.root.findAllByType(ScrollView)
  .find((node) => node.props.testID === id)!
const layout = (tree: ReactTestRenderer) => act(() => stableBox(tree).props.onLayout(layoutEvent))

it('converts ratios and percentages and clamps invalid, negative and oversized thresholds', () => {
  expect(['50%', '.5', '-10%', '200%', 'invalid'].map(toThresholdRatio)).toEqual([0.5, 0.5, 0, 1, 0])
})

it('requires positive area at 0%, coalesces layouts, and spends a one-shot entrance', () => {
  boxes.set('host', [100, 0, 20, 20])
  const onLayout = jest.fn()
  const scene = (focused: boolean) => (
    <Kui.Provider focused={focused}>
      <Kui testID="host" fx={`${FX} on:enter threshold:0%`} onLayout={onLayout}><Probe /></Kui>
    </Kui.Provider>
  )
  const tree = mount(scene(true))
  const pending = frames.size
  layout(tree)
  layout(tree)
  expect(frames.size).toBe(pending)
  expect(onLayout.mock.calls).toEqual([[layoutEvent], [layoutEvent]])
  flush()
  expect(reads).toEqual(['host'])
  expect(state()).toBe('idle') // touching the right edge
  boxes.set('host', [5, 5, 0, 20])
  layout(tree)
  flush()
  expect(state()).toBe('idle') // zero area within the window
  boxes.set('host', [99, 99, 20, 20])
  layout(tree)
  flush()
  expect(state()).toBe('running') // exactly one square point is visible
  advance(1000)
  expect(state()).toBe('finished')
  layout(tree)
  act(() => tree.update(scene(false)))
  act(() => tree.update(scene(true)))
  flush()
  expect(frames.size).toBe(0)
  expect(reads).toEqual(['host', 'host', 'host'])
  expect(remove).toHaveBeenCalledTimes(1)
})

it.each(['50%', '.5'])('first enters at %s, reverses only once on leave, and resumes forward on re-entry', (threshold) => {
  boxes.set('host', [50, 10, 100, 20])
  const tree = mount(<Kui testID="host" fx={`${PAIR} threshold:${threshold}`}><Probe /></Kui>)
  expect(state()).toBe('idle')
  flush()
  expect(state()).toBe('running')
  advance(400)
  boxes.set('host', [51, 10, 100, 20])
  layout(tree)
  flush()
  advance(100)
  expect(elapsed()).toBe(300)
  layout(tree)
  flush()
  advance(100)
  expect(elapsed()).toBe(200)
  boxes.set('host', [50, 10, 100, 20])
  layout(tree)
  flush()
  advance(100)
  expect(elapsed()).toBe(300)
})

it('measures a stable outer box and forwards the paint view ref and content styles', () => {
  boxes.set('host', [0, 0, 30, 40])
  const ref = createRef<ComponentRef<typeof View>>()
  const tree = mount(
    <Kui testID="host" ref={ref} fx={PAIR}
      style={{ width: 30, height: 40, marginLeft: 5, padding: 6, inset: 3, transform: [{ translateY: 200 }] }}>
      <Probe />
    </Kui>,
  )
  const stable = stableBox(tree)
  expect(stable.props.collapsable).toBe(false)
  expect(stable.props.style).toEqual({ width: 30, height: 40, marginLeft: 5, inset: 3 })
  const paint = tree.root.findAllByType(View).find((node) => node.props.testID === 'host')!
  expect(StyleSheet.flatten(paint.props.style)).toMatchObject({ padding: 6 })
  expect(ref.current).toBe(paint.instance)
  flush()
  expect(state()).toBe('running')
  expect(viewMock.measureInWindow).toHaveBeenCalledTimes(1)
  expect(jest.mocked(viewMock.measureInWindow).mock.contexts[0]).toBe(stable.instance)
})

it('clips to the window and the nearest viewport and measures a shared viewport once', () => {
  boxes.set('outer', [0, 0, 100, 20])
  boxes.set('middle', [0, 20, 100, 10])
  boxes.set('inner', [0, 40, 100, 100])
  boxes.set('host', [0, 90, 20, 20])
  boxes.set('second', [0, 110, 20, 20])
  const tree = mount(
    <Kui.ScrollView testID="outer">
      <Kui.ScrollView testID="middle" nestedScrollEnabled>
        <Kui.ScrollView testID="inner" nestedScrollEnabled>
          <Kui testID="host" fx={`${PAIR} threshold:50%`}><Probe /></Kui>
          <Kui.Text testID="second" fx={`${FX} on:enter`}><Probe id="second" />Second</Kui.Text>
        </Kui.ScrollView>
      </Kui.ScrollView>
    </Kui.ScrollView>,
  )
  flush()
  expect(reads).toEqual(['inner', 'host', 'second'])
  expect([state(), state('second')]).toEqual(['running', 'idle'])
  boxes.set('second', [0, 80, 20, 20])
  act(() => scrollBox(tree, 'outer').props.onScroll(scrollEvent))
  act(() => scrollBox(tree, 'inner').props.onLayout(layoutEvent))
  act(() => scrollBox(tree, 'inner').props.onContentSizeChange(100, 250))
  expect(frames.size).toBe(1)
  flush()
  expect([state('second'), reads]).toEqual(['running', ['inner', 'host', 'second', 'inner', 'host', 'second']])
})

it('observes changes from scroll content, the window and provider focus, preserving the last edge', () => {
  boxes.set('scroll', [0, 0, 300, 100])
  boxes.set('host', [110, 5, 20, 20])
  const ref = createRef<ComponentRef<typeof ScrollView>>()
  const props: KuiScrollViewProps = {
    testID: 'scroll', horizontal: true, scrollEventThrottle: 32,
    onLayout: jest.fn(), onScroll: jest.fn(), onContentSizeChange: jest.fn(),
  }
  const scene = (focused: boolean) => (
    <Kui.Provider focused={focused}>
      <Kui.ScrollView {...props} ref={ref}><Kui testID="host" fx={PAIR}><Probe /></Kui></Kui.ScrollView>
    </Kui.Provider>
  )
  const tree = mount(scene(false))
  // Drain RNGH's gesture-attachment frame before checking the visibility queue.
  flush()
  expect(reads).toEqual([])
  const scroll = scrollBox(tree, 'scroll')
  expect(scroll.props).toMatchObject({ horizontal: true, scrollEventThrottle: 32 })
  expect(ref.current).toBe(scroll.instance)
  act(() => {
    ref.current!.scrollTo({ x: 10, animated: false })
    scroll.props.onScroll(scrollEvent)
    stableBox(tree, 'scroll').props.onLayout(layoutEvent)
    scroll.props.onLayout(layoutEvent)
  })
  expect(ref.current!.scrollTo).toHaveBeenCalledWith({ x: 10, animated: false })
  expect(props.onLayout).toHaveBeenCalledWith(layoutEvent)
  expect(props.onScroll).toHaveBeenCalledWith(scrollEvent)
  expect(frames.size).toBe(0)
  act(() => tree.update(scene(true)))
  flush()
  expect(state()).toBe('idle')
  boxes.set('host', [90, 5, 20, 20])
  act(() => scroll.props.onContentSizeChange(280, 100))
  expect(props.onContentSizeChange).toHaveBeenCalledWith(280, 100)
  flush()
  expect(state()).toBe('running')
  advance(400)
  act(() => tree.update(scene(false)))
  dimensions.width = 80
  act(() => tree.update(scene(true)))
  flush()
  advance(100)
  expect(elapsed()).toBe(300)
  dimensions.width = 130
  act(() => resize({ window: dimensions, screen: dimensions }))
  flush()
  advance(100)
  expect(elapsed()).toBe(400)
})

it('gives reveal-once its own observed default and honors an explicit activation', () => {
  boxes.set('host', [0, 0, 20, 20])
  const tree = mount(<Kui testID="host" fx="reveal-once 400ms"><Probe /></Kui>)
  expect(state()).toBe('idle')
  flush()
  expect(state()).toBe('running')
  act(() => tree.update(<Kui testID="host" fx="reveal-once 400ms on:manual"><Probe /></Kui>))
  expect(state()).toBe('idle')
  expect(frames.size).toBe(0)
})

it('keeps the reveal-once entrance when composed with an implicit hover effect', () => {
  boxes.set('host', [0, 0, 20, 20])
  mount(<Kui testID="host" fx="reveal-once 400ms, lift"><Probe /></Kui>)
  expect(state()).toBe('idle')
  flush()
  expect(state()).toBe('running')
})

it('routes observed edges through a controller and honors shared actions', () => {
  boxes.set('host', [0, 0, 20, 20])
  function Controlled() {
    const motion = useKui(`${PAIR} actions:play/pause`)
    return <Kui testID="host" motion={motion}><Probe /></Kui>
  }
  const tree = mount(<Controlled />)
  flush()
  expect(state()).toBe('running')
  boxes.set('host', [100, 0, 20, 20])
  layout(tree)
  flush()
  expect(state()).toBe('paused')
})

it('delivers a standalone leave only after the host was visible', () => {
  const tree = mount(<Kui testID="host" fx={`${FX} on:leave`}><Probe /></Kui>)
  boxes.set('host', [100, 0, 20, 20])
  flush()
  expect(state()).toBe('idle')
  boxes.set('host', [0, 0, 20, 20])
  layout(tree)
  flush()
  expect(state()).toBe('idle')
  boxes.set('host', [100, 0, 20, 20])
  layout(tree)
  flush()
  expect(state()).toBe('running')
  expect(remove).toHaveBeenCalledTimes(1)
})

it('can observe only the leave half of an otherwise event-driven pair', () => {
  boxes.set('host', [0, 0, 20, 20])
  const tree = mount(<Kui.Pressable testID="host" fx={`${FX} on:tap/leave`}><Probe /></Kui.Pressable>)
  flush()
  expect(state()).toBe('idle')
  const pressable = tree.root.findAll((node) => node.props.testID === 'host' && typeof node.props.onPress === 'function')[0]!
  act(() => pressable.props.onPress({}))
  advance(400)
  boxes.set('host', [100, 0, 20, 20])
  layout(tree)
  flush()
  advance(100)
  expect(elapsed()).toBe(300)
})

it('keeps a Pressable style function and measures the Pressable directly', () => {
  boxes.set('host', [100, 0, 20, 20])
  const ref = jest.fn()
  const onLayout = jest.fn()
  const style = jest.fn(({ pressed }: { pressed: boolean }) => ({ width: pressed ? 20 : 10 }))
  const reporter = { warn: jest.fn() }
  const tree = mount(
    <Kui.Provider reporter={reporter}>
      <Kui.Pressable testID="host" ref={ref} testOnly_pressed style={style} onLayout={onLayout} fx={PAIR}>
        <Probe />
      </Kui.Pressable>
    </Kui.Provider>,
  )
  flush()
  expect(state()).toBe('idle')
  expect(stableBox(tree)).toBeUndefined()
  const view = tree.root.findAllByType(View).find((node) => node.props.testID === 'host')!
  expect(ref).toHaveBeenCalledWith(view.instance)
  expect(style).toHaveBeenCalledWith({ pressed: true })
  expect(StyleSheet.flatten(view.props.style)).toMatchObject({ width: 20 })
  expect(jest.mocked(viewMock.measureInWindow).mock.contexts[0]).toBe(view.instance)
  boxes.set('host', [0, 0, 20, 20])
  act(() => view.props.onLayout(layoutEvent))
  expect(onLayout).toHaveBeenCalledWith(layoutEvent)
  flush()
  expect(state()).toBe('running')
})

it('cancels the pending frame on unmount and ignores its callback after a replacement mounts', () => {
  mount(<Kui testID="host" fx={PAIR} />)
  const [id, stale] = [...frames][0]!
  act(() => trees.pop()!.unmount())
  expect(globalThis.cancelAnimationFrame).toHaveBeenCalledWith(id)
  expect(frames.size).toBe(0)
  expect(remove).toHaveBeenCalledTimes(1)

  boxes.set('replacement', [0, 0, 20, 20])
  mount(<Kui testID="replacement" fx={PAIR} />)
  jest.mocked(Dimensions.get).mockClear()
  act(() => stale(0))
  expect(Dimensions.get).not.toHaveBeenCalled()
  expect(reads).toEqual([])
  flush()
  expect(reads).toEqual(['replacement'])
})

it('keeps a queued frame for other dirty hosts when one host unmounts', () => {
  boxes.set('host', [0, 0, 20, 20])
  const scene = (show: boolean) => (
    <View>
      {show && <Kui testID="removed" fx={PAIR} />}
      <Kui testID="host" fx={PAIR}><Probe /></Kui>
    </View>
  )
  const tree = mount(scene(true))
  act(() => tree.update(scene(false)))
  expect(globalThis.cancelAnimationFrame).not.toHaveBeenCalled()
  flush()
  expect(reads).toEqual(['host'])
  expect(state()).toBe('running')
})

it('gives an animated ScrollView a stable box and uses its native scroll ref', () => {
  boxes.set('scroll', [0, 0, 20, 20])
  const detach = jest.fn()
  const ref = jest.fn(() => detach)
  const tree = mount(<Kui.ScrollView testID="scroll" fx={PAIR} ref={ref} style={{ height: 20 }}><Probe /></Kui.ScrollView>)
  const stable = stableBox(tree, 'scroll')
  const scroll = scrollBox(tree, 'scroll')
  expect(StyleSheet.flatten(stable.props.style)).toEqual({ flexGrow: 1, flexShrink: 1, height: 20 })
  expect(scroll.props.scrollEventThrottle).toBe(16)
  expect(ref).toHaveBeenCalledWith(scroll.instance)
  flush()
  expect(state()).toBe('running')
  expect(jest.mocked(viewMock.measureInWindow).mock.contexts[0]).toBe(stable.instance)
  act(() => tree.update(<View />))
  expect(detach).toHaveBeenCalledTimes(1)
})

it('ignores in-flight measurements from removed hosts and replaced declarations', () => {
  boxes.set('host', [0, 0, 20, 20])
  asyncReads.add('host')
  const tree = mount(<Kui testID="host" fx={PAIR}><Probe /></Kui>)
  flush()
  const first = controllers.get('host')!
  const oldRead = postponed.get('host')!
  act(() => tree.update(<Kui testID="host" fx={`${PAIR} threshold:50%`}><Probe /></Kui>))
  act(oldRead)
  expect([first.state.value, state()]).toEqual(['idle', 'idle'])
  asyncReads.add('host')
  flush()
  act(() => tree.update(<Kui testID="host" fx={PAIR} present={false} />))
  act(postponed.get('host')!)
  expect(state()).toBe('idle')
})

it('ignores an older measurement after a later frame has measured the same host', () => {
  boxes.set('host', [0, 0, 20, 20])
  asyncReads.add('host')
  const tree = mount(<Kui testID="host" fx={PAIR}><Probe /></Kui>)
  flush()
  boxes.set('host', [100, 0, 20, 20])
  layout(tree)
  flush()
  act(postponed.get('host')!)
  expect(state()).toBe('idle')
})

it('waits for native refs and discards callbacks after the native viewport or host instance changes', () => {
  const viewport: { current: Measurable | null } = { current: null }
  const host: { current: Measurable | null } = { current: null }
  const edge = jest.fn()
  const spec = resolveNativeActivation('enter/leave')
  let dirty!: () => void
  let readViewport!: Read
  let readHost!: Read
  function Observe() {
    dirty = useVisibility(host, { active: true, spec, threshold: undefined, edge })
    return null
  }
  const tree = mount(<KuiScrollContext.Provider value={{ node: viewport, parent: null }}><Observe /></KuiScrollContext.Provider>)
  flush() // viewport not attached
  const liveViewport = { measureInWindow: (read: Read) => { readViewport = read } }
  const liveHost = { measureInWindow: (read: Read) => { readHost = read } }
  viewport.current = liveViewport
  act(dirty)
  flush()
  act(() => readViewport(0, 0, 100, 100)) // host not attached
  expect(edge).not.toHaveBeenCalled()
  host.current = liveHost
  act(dirty)
  flush()
  viewport.current = null
  act(() => readViewport(0, 0, 100, 100)) // obsolete viewport
  expect(readHost).toBeUndefined()
  viewport.current = liveViewport
  act(dirty)
  flush()
  act(() => readViewport(0, 0, 100, 100))
  host.current = { measureInWindow: (read) => read(0, 0, 10, 10) }
  act(() => readHost(0, 0, 10, 10)) // obsolete host
  expect(edge).not.toHaveBeenCalled()
  act(dirty)
  flush()
  act(() => tree.update(<View />))
  act(() => readViewport(0, 0, 100, 100)) // group callback after observer disposed
  expect(edge).not.toHaveBeenCalled()
})

it('registers a Reanimated scroll handler and remeasures visibility on its first scroll', () => {
  boxes.set('scroll', [0, 0, 100, 100])
  boxes.set('host', [0, 110, 20, 20])
  const offset = jest.fn()
  const begin = jest.fn()
  function Scene() {
    const onScroll = useAnimatedScrollHandler({
      onScroll: (event) => offset(event.contentOffset.y),
      onBeginDrag: () => begin(),
    })
    return (
      <Kui.ScrollView testID="scroll" onScroll={onScroll}>
        <Kui testID="host" fx={`${FX} on:enter`}><Probe /></Kui>
      </Kui.ScrollView>
    )
  }
  const tree = mount(<Scene />)
  flush()
  expect(state()).toBe('idle')
  boxes.set('host', [0, 80, 20, 20])
  const handler = tree.root.findByType(Animated.ScrollView).props.onScroll
  act(() => {
    if (typeof handler === 'function') handler(scrollEvent)
    else handler.workletEventHandler.worklet({ ...scrollEvent.nativeEvent, eventName: 'onScroll' })
  })
  expect(handler.workletEventHandler.eventNames).toEqual(['onScroll', 'onScrollBeginDrag'])
  act(() => handler.workletEventHandler.worklet({ eventName: 'onScrollBeginDrag' }))
  expect(offset).toHaveBeenCalledWith(10)
  expect(begin).toHaveBeenCalledTimes(1)
  flush()
  expect(state()).toBe('running')
})
