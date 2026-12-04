import { createRef, useContext, useLayoutEffect } from 'react'
import type { ReactElement } from 'react'
import { FlatList, View } from 'react-native'
import type { ListRenderItemInfo } from 'react-native'
import { act, create } from 'react-test-renderer'
import type { ReactTestRenderer } from 'react-test-renderer'
import * as worklets from 'react-native-worklets'
import { Kui, useKui } from '../../src/native/index'
import type { KuiController, KuiFlatListProps } from '../../src/native/index'
import { KuiPlayheadContext } from '../../src/native/context'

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

type Item = { id: string }
type Props = KuiFlatListProps<Item>
type Viewability = NonNullable<Props['onViewableItemsChanged']>
type ViewabilityEvent = Parameters<Viewability>[0]
const A = { id: 'a' }
const B = { id: 'b' }
const KEY = (item: Item) => item.id
const FX = 'fade-up 400ms ease:linear on:enter'
const PAIR = 'fade-up 400ms ease:linear on:enter/leave'
const trees: ReactTestRenderer[] = []
const rows = new Map<string, KuiController>()

beforeEach(() => {
  mockFrames.clear()
  rows.clear()
  jest.spyOn(worklets, 'scheduleOnUI').mockImplementation((fn: (...args: unknown[]) => void, ...args: unknown[]) => fn(...args))
  jest.spyOn(worklets, 'scheduleOnRN').mockImplementation((fn: (...args: unknown[]) => void, ...args: unknown[]) => fn(...args))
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

function nativeProps(tree: ReactTestRenderer): Props {
  return tree.root.findByType(FlatList).props as Props
}

function visible(tree: ReactTestRenderer, items: Item[], left: Item[] = []) {
  const viewableItems = items.map((item, index) => ({ item, index, key: item.id, isViewable: true }))
  const changed = [...viewableItems, ...left.map((item) => ({ item, index: undefined, key: item.id, isViewable: false }))]
  const event: ViewabilityEvent = { viewableItems, changed }
  act(() => nativeProps(tree).onViewableItemsChanged!(event))
  return event
}

function advance(ms: number) {
  act(() => {
    for (const frame of mockFrames) if (frame.active) frame.read({ timeSincePreviousFrame: ms })
  })
}

function Probe({ id, done }: { id: string; done?: () => void }) {
  const controller = useContext(KuiPlayheadContext)!
  useLayoutEffect(() => {
    rows.set(id, controller)
    const unsubscribe = done && controller.onComplete(done)
    return () => {
      rows.delete(id)
      unsubscribe?.()
    }
  }, [controller, id, done])
  return null
}

function ControlledRow({ item, done }: Readonly<{ item: Item; done: () => void }>) {
  const motion = useKui(FX)
  return <Kui motion={motion} testID={item.id}><Probe id={item.id} done={done} /></Kui>
}

const painted = (tree: ReactTestRenderer, key: string) => tree.root.findAllByType(View).find((node) => node.props.testID === key)!
const pose = (key: string) => [rows.get(key)!.state.value, rows.get(key)!.elapsed.value]

it('forwards the native ref and renderItem data, keeps fired keys on reorder, and restores recycled rows silently', () => {
  const ref = createRef<FlatList<Item>>()
  const doneA = jest.fn()
  const doneB = jest.fn()
  const observe = jest.fn()
  const scene = (data: Item[], hideA = false) => (
    <Kui.FlatList
      data={data}
      ref={ref}
      keyExtractor={KEY}
      renderItem={(info) => {
        observe(info)
        return hideA && info.item === A ? null : <ControlledRow item={info.item} done={info.item === A ? doneA : doneB} />
      }}
    />
  )
  const tree = mount(scene([A, B]))
  expect(ref.current).toBeInstanceOf(FlatList)
  expect(nativeProps(tree).keyExtractor).toBe(KEY)
  expect(observe).toHaveBeenCalledWith({ item: A, index: 0, separators: {
    highlight: expect.any(Function), unhighlight: expect.any(Function), updateProps: expect.any(Function),
  } })
  expect(pose('a')).toEqual(['idle', 0])
  visible(tree, [A])
  advance(200)
  expect(pose('a')).toEqual(['running', 200])
  expect(painted(tree, 'a')).toHaveAnimatedStyle({ opacity: 0.5, transform: [{ translateX: 0 }, { translateY: 12 }] })
  expect(pose('b')).toEqual(['idle', 0])
  advance(200)
  expect(doneA).toHaveBeenCalledTimes(1)

  const original = rows.get('a')
  act(() => tree.update(scene([B, A])))
  expect(rows.get('a')).toBe(original)
  expect(pose('a')).toEqual(['finished', 400])
  visible(tree, [], [A])
  act(() => tree.update(scene([B, A], true)))
  expect(rows.has('a')).toBe(false)
  act(() => tree.update(scene([B, A])))
  expect(rows.get('a')).not.toBe(original)
  expect(pose('a')).toEqual(['finished', 400])
  expect(painted(tree, 'a')).toHaveAnimatedStyle({ opacity: 1, transform: [{ translateX: 0 }, { translateY: 0 }] })
  visible(tree, [A, B])
  advance(400)
  expect(doneA).toHaveBeenCalledTimes(1)
  expect(doneB).toHaveBeenCalledTimes(1)
  act(() => tree.update(<View />))
  expect(ref.current).toBeNull()
})

it('prunes fired and visible keys once data drops them and ignores viewability for absent keys', () => {
  const done = jest.fn()
  const scene = (data: Item[]) =>
    <Kui.FlatList data={data} keyExtractor={KEY} renderItem={({ item }) => (
      <Kui fx={FX}><Probe id={item.id} done={done} /></Kui>
    )} />
  const tree = mount(scene([A, B]))
  visible(tree, [A, B])
  advance(150)
  expect(pose('a')).toEqual(['running', 150])
  act(() => tree.update(scene([B])))
  visible(tree, [A, B])
  act(() => tree.update(scene([B, A])))
  expect(pose('a')).toEqual(['idle', 0])
  expect(pose('b')).toEqual(['running', 150])
  visible(tree, [B, A])
  advance(400)
  expect(pose('a')).toEqual(['finished', 400])
  expect(done).toHaveBeenCalledTimes(2)
})

it('keeps native configuration and callback identities stable and uses the latest app callback', () => {
  const reporter = { warn: jest.fn() }
  const first = jest.fn()
  const second = jest.fn()
  const scene = (onViewableItemsChanged: Viewability | undefined, percent: number) => (
    <Kui.Provider reporter={reporter}>
      <Kui.FlatList
        data={[A]}
        keyExtractor={KEY}
        onViewableItemsChanged={onViewableItemsChanged}
        viewabilityConfig={{ itemVisiblePercentThreshold: percent, minimumViewTime: 80, waitForInteraction: true }}
        renderItem={() => <Kui fx={`${FX} threshold:50%`}><Probe id="a" /></Kui>}
      />
    </Kui.Provider>
  )
  const tree = mount(scene(first, 25))
  const { viewabilityConfig, onViewableItemsChanged } = nativeProps(tree)
  expect(viewabilityConfig).toEqual({ itemVisiblePercentThreshold: 25, minimumViewTime: 80, waitForInteraction: true })
  expect(reporter.warn.mock.calls).toEqual([['Kui.FlatList row threshold "50%" differs from the list\'s 25% item visibility threshold']])
  expect(reporter.warn).toHaveBeenCalledTimes(1)
  expect(first).toHaveBeenCalledTimes(0)
  const event = visible(tree, [A])
  expect(first).toHaveBeenCalledWith(event)
  expect(pose('a')[0]).toBe('running')
  act(() => tree.update(scene(second, 50)))
  expect(nativeProps(tree).viewabilityConfig).toBe(viewabilityConfig)
  expect(nativeProps(tree).onViewableItemsChanged).toBe(onViewableItemsChanged)
  const exit = visible(tree, [], [A])
  expect(second).toHaveBeenCalledWith(exit)
  expect(first).toHaveBeenCalledTimes(1)
  act(() => tree.update(scene(undefined, 50)))
  expect(nativeProps(tree).onViewableItemsChanged).toBe(onViewableItemsChanged)
  visible(tree, [A])
  expect(second).toHaveBeenCalledTimes(1)
  expect(reporter.warn).toHaveBeenCalledTimes(1)
})

it('delivers the last native viewability on focus and reverses a pair once per edge', () => {
  const reporter = { warn: jest.fn() }
  const scene = (focused: boolean) => (
    <Kui.Provider focused={focused} reporter={reporter}>
      <Kui.FlatList
        data={[A]}
        keyExtractor={KEY}
        viewabilityConfig={{ itemVisiblePercentThreshold: 50 }}
        renderItem={() => <Kui fx={`${PAIR} threshold:.5`}><Probe id="a" /></Kui>}
      />
    </Kui.Provider>
  )
  const tree = mount(scene(false))
  visible(tree, [A])
  expect(pose('a')).toEqual(['idle', 0])
  act(() => tree.update(scene(true)))
  expect(pose('a')).toEqual(['running', 0])
  advance(200)
  visible(tree, [], [A])
  advance(50)
  visible(tree, [])
  advance(50)
  expect(pose('a')).toEqual(['running', 100])
  visible(tree, [A])
  advance(75)
  expect(pose('a')).toEqual(['running', 175])
  expect(reporter.warn).not.toHaveBeenCalled()
})

it.each([{ waitForInteraction: true }, { viewAreaCoveragePercentThreshold: 0 }])(
  'compares rows to 0%% when the list omits its item threshold (%j)', (viewabilityConfig) => {
    const reporter = { warn: jest.fn() }
    mount(
      <Kui.Provider reporter={reporter}>
        <Kui.FlatList data={[A]} keyExtractor={KEY} viewabilityConfig={viewabilityConfig} renderItem={() => (
          <View>
            <Kui fx={`${FX} threshold:15%`} />
            <Kui fx={`${FX} threshold:0%`} />
          </View>
        )} />
      </Kui.Provider>,
    )
    // A config with neither threshold is normalized; explicit zero viewport coverage reaches the row fallback.
    expect(reporter.warn.mock.calls).toEqual([['Kui.FlatList row threshold "15%" differs from the list\'s 0% item visibility threshold']])
  },
)

it('sends a cached entering edge to all hosts that mount in a newly viewable row', () => {
  const scene = (show: boolean) => <Kui.FlatList data={[A]} keyExtractor={KEY} renderItem={() => show ? (
    <View>
      <Kui fx={FX}><Probe id="first" /></Kui>
      <Kui.Text data-kui={{ effect: 'fade-up', duration: 400, on: 'enter' }}><Probe id="second" /></Kui.Text>
    </View>
  ) : null} />
  const tree = mount(scene(false))
  visible(tree, [A])
  act(() => tree.update(scene(true)))
  expect(pose('first')).toEqual(['running', 0])
  expect(pose('second')).toEqual(['running', 0])
})

it('does not replay a retained unbounded entrance', () => {
  const scene = (show: boolean) => <Kui.FlatList data={[A]} keyExtractor={KEY} renderItem={() => show ? (
    <Kui fx="fade-up 400ms on:enter repeat:infinite"><Probe id="a" /></Kui>
  ) : null} />
  const tree = mount(scene(true))
  visible(tree, [A])
  advance(500)
  expect(pose('a')).toEqual(['running', 500])
  act(() => tree.update(scene(false)))
  act(() => tree.update(scene(true)))
  expect(pose('a')).toEqual(['finished', 0])
  expect(rows.get('a')!.progress.value).toBeUndefined()
})

it('preserves additional native viewability pairs and reports viewport-coverage thresholds for rows', () => {
  const reporter = { warn: jest.fn() }
  const other = jest.fn()
  const coverage = { viewAreaCoveragePercentThreshold: 30 }
  const pairs = [{ viewabilityConfig: { itemVisiblePercentThreshold: 80 }, onViewableItemsChanged: other }]
  function ItemCard({ item }: Readonly<ListRenderItemInfo<Item>>) {
    return <Kui fx={FX}><Probe id={item.id} /></Kui>
  }
  const tree = mount(
    <Kui.Provider reporter={reporter}>
      <Kui.FlatList data={[A]} keyExtractor={KEY} ListItemComponent={ItemCard}
        viewabilityConfig={coverage} viewabilityConfigCallbackPairs={pairs} />
    </Kui.Provider>,
  )
  expect(reporter.warn.mock.calls).toEqual([['Kui.FlatList row visibility requires an itemVisiblePercentThreshold to match the row threshold']])
  expect(nativeProps(tree).onViewableItemsChanged).toBeUndefined()
  expect(nativeProps(tree).viewabilityConfig).toEqual(coverage)
  const [row, app] = nativeProps(tree).viewabilityConfigCallbackPairs!
  expect(row!.viewabilityConfig).toEqual(coverage)
  expect(app).toBe(pairs[0])
  const token = { key: 'a', index: 0, isViewable: true, item: A }
  act(() => row!.onViewableItemsChanged!({ viewableItems: [token], changed: [token] }))
  expect(pose('a')).toEqual(['running', 0])
  expect(other).not.toHaveBeenCalled()
})

it('handles a missing data source and accepts an element for the native item component', () => {
  const reporter = { warn: jest.fn() }
  const scene = (data?: Item[], component?: ReactElement) => (
    <Kui.Provider reporter={reporter}>
      <Kui.FlatList data={data} keyExtractor={KEY} ListItemComponent={component}
        viewabilityConfig={{ waitForInteraction: true }} />
    </Kui.Provider>
  )
  const tree = mount(scene())
  expect(nativeProps(tree).viewabilityConfig).toEqual({ itemVisiblePercentThreshold: 0, waitForInteraction: true })
  visible(tree, [A])
  act(() => tree.update(scene([A])))
  expect(rows.has('item')).toBe(false)
  act(() => tree.update(scene([A], <Kui fx={FX}><Probe id="item" /></Kui>)))
  expect(pose('item')).toEqual(['idle', 0])
  visible(tree, [A])
  expect(pose('item')).toEqual(['running', 0])
  expect(reporter.warn).not.toHaveBeenCalled()
})

it('lets a descendant of an inner Kui.ScrollView use geometry instead of row viewability', () => {
  const tree = mount(<Kui.FlatList data={[A]} keyExtractor={KEY} renderItem={() => (
    <Kui.ScrollView horizontal>
      <Kui fx={FX} testID="nested"><Probe id="nested" /></Kui>
    </Kui.ScrollView>
  )} />)
  visible(tree, [A])
  expect(pose('nested')).toEqual(['idle', 0])
  expect(tree.root.findAllByType(View).some((node) => node.props.pointerEvents === 'box-none')).toBe(true)
})

it('spends a single leave only after the row was visible, and ignores removed rows during commit', () => {
  const driver: { emit?: Viewability } = {}
  function Scene({ data }: Readonly<{ data: Item[] }>) {
    useLayoutEffect(() => { driver.emit?.({ viewableItems: [], changed: [] }) }, [data])
    return <Kui.FlatList data={data} keyExtractor={KEY} renderItem={({ item }) => (
      <Kui fx="fade-up 400ms on:leave"><Probe id={item.id} /></Kui>
    )} />
  }
  const tree = mount(<Scene data={[A, B]} />)
  visible(tree, [])
  expect(pose('a')).toEqual(['idle', 0])
  visible(tree, [A, B])
  expect(pose('a')).toEqual(['idle', 0])
  driver.emit = nativeProps(tree).onViewableItemsChanged!
  act(() => tree.update(<Scene data={[B]} />))
  expect(pose('b')).toEqual(['running', 0])
  act(() => tree.update(<Scene data={[B, A]} />))
  expect(pose('a')).toEqual(['idle', 0])
  visible(tree, [A, B])
  visible(tree, [], [A, B])
  expect(pose('a')).toEqual(['running', 0])
})

it('holds absent rows and leaves a spent entrance finished across focus changes', () => {
  const scene = (focused: boolean) => (
    <Kui.Provider focused={focused}>
      <Kui.FlatList data={[A]} keyExtractor={KEY} renderItem={() => (
        <View>
          <Kui fx={FX} present={false}><Probe id="absent" /></Kui>
          <Kui fx={FX}><Probe id="a" /></Kui>
        </View>
      )} />
    </Kui.Provider>
  )
  const tree = mount(scene(true))
  visible(tree, [A])
  advance(400)
  expect(rows.has('absent')).toBe(false)
  act(() => tree.update(scene(false)))
  visible(tree, [], [A])
  act(() => tree.update(scene(true)))
  expect(pose('a')).toEqual(['finished', 400])
})

it('records viewability for new keys even when it arrives during the native list commit', () => {
  const driver: { emit?: Viewability } = {}
  const first = jest.fn()
  const second = jest.fn()
  const token = { item: B, index: 1, key: 'b', isViewable: true }
  const event = { viewableItems: [token], changed: [token] }
  function CommitEvent() {
    useLayoutEffect(() => { driver.emit?.(event) }, [])
    return null
  }
  const scene = (data: Item[], onViewableItemsChanged: Viewability) => (
    <Kui.FlatList data={data} keyExtractor={KEY} onViewableItemsChanged={onViewableItemsChanged}
      renderItem={({ item }) => (
        <Kui fx={FX}>
          <Probe id={item.id} />
          {item === B ? <CommitEvent /> : null}
        </Kui>
      )} />
  )
  const tree = mount(scene([A], first))
  driver.emit = nativeProps(tree).onViewableItemsChanged!
  act(() => tree.update(scene([A, B], second)))
  expect(pose('b')).toEqual(['running', 0])
  expect(second).toHaveBeenCalledWith(event)
  expect(first).not.toHaveBeenCalled()
})
