import { useContext } from 'react'
import type { ReactElement } from 'react'
import { AccessibilityInfo, AppState, Dimensions, FlatList, ScrollView, View } from 'react-native'
import type { EmitterSubscription, FlatListProps } from 'react-native'
import { act, create } from 'react-test-renderer'
import type { ReactTestRenderer } from 'react-test-renderer'
import * as worklets from 'react-native-worklets'
import { useDirector } from '../../src/native/activation'
import { useCadence } from '../../src/native/cadence'
import { KuiPlayheadContext } from '../../src/native/context'
import { Kui, useKui } from '../../src/native/index'
import type { KuiController } from '../../src/native/index'
import type { Measurable } from '../../src/native/visibility'

interface Frame {
  read(info: { timeSincePreviousFrame: number }): void
  active: boolean
  setActive(active: boolean): void
}

const mockFrames = new Set<Frame>()
jest.mock('react-native-reanimated', () => {
  const actual = jest.requireActual('react-native-reanimated')
  const { useRef } = jest.requireActual('react')
  return Object.assign({ __esModule: true }, actual, {
    useFrameCallback: (read: Frame['read']) => {
      const frame: Frame = useRef({ read, active: false, setActive(active: boolean) { this.active = active } }).current
      frame.read = read
      mockFrames.add(frame)
      return frame
    },
  })
})

const trees: ReactTestRenderer[] = []
const view = (View as unknown as { prototype: Measurable }).prototype
const raf = new Map<number, (timestamp: number) => void>()
const remove = () => undefined
let nextFrame = 0
let y = 0
let controller: KuiController
let changeMotion: (reduced: boolean) => void
let changeApp: Parameters<typeof AppState.addEventListener>[1]

beforeEach(() => {
  jest.useFakeTimers({ doNotFake: ['requestAnimationFrame', 'cancelAnimationFrame'] })
  mockFrames.clear()
  y = 0
  jest.spyOn(globalThis, 'requestAnimationFrame').mockImplementation((read) => {
    raf.set(++nextFrame, read)
    return nextFrame
  })
  jest.spyOn(globalThis, 'cancelAnimationFrame').mockImplementation((id) => {
    if (id != null) raf.delete(id)
  })
  jest.spyOn(Dimensions, 'get').mockReturnValue({ width: 100, height: 100, scale: 1, fontScale: 1 })
  jest.spyOn(view, 'measureInWindow').mockImplementation((read) => read(0, y, 20, 20))
  jest.spyOn(AccessibilityInfo, 'addEventListener').mockImplementation(((_: string, listener: typeof changeMotion) => {
    changeMotion = listener
    listener(false)
    return { remove } as EmitterSubscription
  }) as typeof AccessibilityInfo.addEventListener)
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_, listener) => {
    changeApp = listener
    return { remove } as EmitterSubscription
  })
  jest.spyOn(worklets, 'scheduleOnUI').mockImplementation((fn: (...args: unknown[]) => void, ...args: unknown[]) => fn(...args))
  jest.spyOn(worklets, 'scheduleOnRN').mockImplementation((fn: (...args: unknown[]) => void, ...args: unknown[]) => fn(...args))
})

afterEach(() => {
  act(() => trees.splice(0).forEach((tree) => tree.unmount()))
  raf.clear()
  jest.restoreAllMocks()
  jest.useRealTimers()
})

function mount(element: ReactElement) {
  let tree!: ReactTestRenderer
  act(() => { tree = create(element) })
  trees.push(tree)
  return tree
}

function measure() {
  const frames = [...raf.values()]
  raf.clear()
  act(() => frames.forEach((read) => read(0)))
}

function move(tree: ReactTestRenderer, top: number) {
  y = top
  const box = tree.root.findAllByType(View).find((node) => node.props.pointerEvents === 'box-none')!
  act(() => box.props.onLayout({ nativeEvent: { layout: { x: 0, y, width: 20, height: 20 } } }))
  measure()
}

function frame(ms: number) {
  act(() => {
    for (const frame of mockFrames) if (frame.active) frame.read({ timeSincePreviousFrame: ms })
  })
}

function Probe() {
  controller = useContext(KuiPlayheadContext)!
  return null
}

const wait = (ms: number) => act(() => jest.advanceTimersByTime(ms))
const pose = () => [controller.state.value, controller.elapsed.value]
const manuallyTriggered = 'fade-up 3000ms ease:linear on:manual'

it('clamps a flat-object period once, activates on the first visible tick and skips the busy tick', () => {
  const warn = jest.fn()
  const tree = mount(
    <Kui.Provider reporter={{ warn }}>
      <Kui fx={{ effect: 'fade-up', duration: 3000, ease: 'linear', on: 'manual', every: '500ms' }}><Probe /></Kui>
    </Kui.Provider>,
  )
  const done = jest.fn()
  controller.onComplete(done)
  wait(10000)
  expect(pose()).toEqual(['idle', 0])
  measure()
  wait(1999)
  expect(pose()).toEqual(['idle', 0])
  wait(1)
  expect(pose()).toEqual(['running', 0])
  frame(2000)
  wait(2000)
  expect(pose()).toEqual(['running', 2000])
  frame(1000)
  expect(pose()).toEqual(['finished', 3000])
  move(tree, 100)
  wait(10000)
  expect(pose()).toEqual(['finished', 3000])
  move(tree, 0)
  wait(1999)
  expect(pose()).toEqual(['finished', 3000])
  wait(1)
  expect(pose()).toEqual(['running', 0])
  expect(Object.is(controller.elapsed.value, 0)).toBe(true)
  expect(done).toHaveBeenCalledTimes(1)
  expect(warn.mock.calls).toEqual([['every: minimum is 2s; clamped to 2s']])
})

it('drops elapsed timer time on device holds and preserves a manual pause across foregrounding', () => {
  function Controlled() {
    const motion = useKui(`${manuallyTriggered} every:2s`)
    return <Kui motion={motion}><Probe /></Kui>
  }
  mount(<Controlled />)
  measure()
  wait(1999)
  act(() => {
    changeApp('inactive')
    jest.advanceTimersByTime(1)
  })
  wait(10000)
  expect(pose()).toEqual(['idle', 0])
  act(() => changeApp('active'))
  wait(1999)
  expect(pose()).toEqual(['idle', 0])
  wait(1)
  frame(900)
  act(() => changeApp('background'))
  wait(10000)
  frame(10000)
  expect(pose()).toEqual(['running', 900])
  act(() => controller.pause())
  act(() => changeApp('active'))
  wait(4000)
  frame(4000)
  expect(pose()).toEqual(['paused', 900])
  act(() => controller.play())
  frame(2100)
  expect(pose()).toEqual(['finished', 3000])
  wait(2000)
  expect(pose()).toEqual(['running', 0])
})

it('keeps measuring after one-shot entry and requires fresh visibility after refocus', () => {
  const scene = (focused: boolean) => (
    <Kui.Provider focused={focused}>
      <Kui fx="fade-up 300ms on:enter every:2s"><Probe /></Kui>
    </Kui.Provider>
  )
  const tree = mount(scene(true))
  measure()
  frame(300)
  expect(pose()).toEqual(['finished', 300])
  act(() => tree.update(scene(false)))
  y = 100
  wait(10000)
  act(() => tree.update(scene(true)))
  wait(3000)
  measure()
  wait(3000)
  expect(pose()).toEqual(['finished', 300])
  move(tree, 0)
  wait(2000)
  expect(pose()).toEqual(['running', 0])
})

it('uses a family cycle after activation and releases the next tick when unmounted', () => {
  const cycle = jest.fn()
  function Family() {
    controller = useKui(manuallyTriggered)
    const director = useDirector(controller.declaration, undefined, controller)
    useCadence({ active: true, period: 2000, onscreen: true, playhead: controller, director, finite: true, cycle })
    return null
  }
  const tree = mount(<Family />)
  wait(2000)
  expect(pose()).toEqual(['running', 0])
  expect(cycle).not.toHaveBeenCalled()
  frame(500)
  wait(2000)
  expect(cycle).toHaveBeenCalledTimes(1)
  expect(pose()).toEqual(['running', 500])
  act(() => tree.update(<View />))
  wait(10000)
  expect(cycle).toHaveBeenCalledTimes(1)
})

it('holds cadence for reduced motion while manual playback remains usable', () => {
  mount(<Kui fx="fade-up 3000ms on:manual every:2s rm:disable"><Probe /></Kui>)
  measure()
  act(() => {
    changeMotion(true)
    jest.advanceTimersByTime(2000)
  })
  wait(10000)
  expect(pose()).toEqual(['idle', 0])
  act(() => controller.play())
  expect(pose()).toEqual(['finished', 3000])
  act(() => changeMotion(false))
  wait(2000)
  expect(pose()).toEqual(['running', 0])
})

it('rejects zero cadence and leaves unbounded playback alone', () => {
  const warn = jest.fn()
  const scene = (fx: string) => <Kui.Provider reporter={{ warn }}><Kui fx={fx}><Probe /></Kui></Kui.Provider>
  const tree = mount(scene(`${manuallyTriggered} every:0s`))
  wait(10000)
  expect(pose()).toEqual(['idle', 0])
  expect(warn.mock.calls).toEqual([['every: needs a period above zero, such as every:3s; no cadence started']])
  act(() => tree.update(scene('fade-up 1s on:manual repeat:infinite every:2s')))
  measure()
  wait(2000)
  frame(1250)
  wait(4000)
  expect(pose()).toEqual(['running', 1250])
  act(() => tree.update(scene('model-3d on:manual every:2s')))
  measure()
  wait(2000)
  expect(pose()).toEqual(['idle', 0])
})

it.each([['manual', 'idle'], ['enter', 'running']])('arms an on:%s row from native viewability', (trigger, entered) => {
  const tree = mount(
    <Kui.FlatList data={['row']} keyExtractor={(key) => key} renderItem={() => (
      <Kui fx={`fade-up 400ms on:${trigger} every:2s`}><Probe /></Kui>
    )} />,
  )
  const scroll = (ScrollView as unknown as { prototype: Measurable }).prototype
  jest.spyOn(scroll, 'measureInWindow').mockImplementation((read) => read(0, 0, 100, 100))
  measure()
  const deliver = (tree.root.findByType(FlatList).props as FlatListProps<string>).onViewableItemsChanged!
  wait(10000)
  expect(pose()).toEqual(['idle', 0])
  const token = { item: 'row', key: 'row', index: 0, isViewable: true }
  act(() => deliver({ changed: [token], viewableItems: [token] }))
  expect(pose()).toEqual([entered, 0])
  wait(2000)
  frame(400)
  expect(pose()).toEqual(['finished', 400])
  act(() => deliver({ changed: [{ ...token, isViewable: false }], viewableItems: [] }))
  wait(10000)
  expect(pose()).toEqual(['finished', 400])
  act(() => deliver({ changed: [token], viewableItems: [token] }))
  expect(pose()).toEqual(['finished', 400])
  wait(2000)
  expect(pose()).toEqual(['running', 0])
})
