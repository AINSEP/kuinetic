import { createRef, useState } from 'react'
import type { ComponentRef, ReactElement } from 'react'
import { AccessibilityInfo, I18nManager, Image, Platform, ScrollView, View } from 'react-native'
import Animated, { useAnimatedScrollHandler } from 'react-native-reanimated'
import { act, create } from 'react-test-renderer'
import type { ReactTestRenderer } from 'react-test-renderer'
import * as worklets from 'react-native-worklets'
import { Kui } from '../../src/native/index'
import type { KuiPlayer } from '../../src/native/index'
import { bindPlayer } from '../../src/native/media/player'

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
const mount = (element: ReactElement) => {
  let tree!: ReactTestRenderer
  act(() => { tree = create(element) })
  trees.push(tree)
  return tree
}
const layout = (x: number, y: number, width: number, height: number) => ({ nativeEvent: { layout: { x, y, width, height } } })
const event = (y: number, x = 0) => ({
  contentOffset: { x, y }, contentSize: { width: 800, height: 800 }, layoutMeasurement: { width: 300, height: 300 },
  contentInset: { top: 0, left: 0, bottom: 0, right: 0 }, eventName: 'onScroll',
})
const measure = jest.requireMock('react-native-reanimated').measure as jest.Mock
const sections = { a: <View testID="a" />, b: <View testID="b" />, c: <View testID="c" /> }
const section = (tree: ReactTestRenderer, id: string) =>
  tree.root.findAllByType(View).find((view) => view.props.collapsable === false && view.props.children?.props.testID === id)!
const flush = () => act(() => { jest.advanceTimersByTime(32) })

beforeEach(() => {
  jest.clearAllMocks()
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

it('[preset scroll-snap-y,smooth-scroll-to] queues a keyed jump until layout, uses measured center offsets, and recomputes on resize', () => {
  const ref = createRef<ComponentRef<typeof ScrollView>>()
  const onActiveSectionChange = jest.fn()
  const onScroll = jest.fn()
  const tree = mount(<Kui.ScrollView ref={ref} data-kui="scroll-snap-y align:center, smooth-scroll-to" onScroll={onScroll}
    parts={sections} inputs={{ scrollToSection: { key: 'b' }, onActiveSectionChange }} />)
  const scroll = tree.root.findByType(Animated.ScrollView)
  expect(scroll.props.snapToOffsets).toBeUndefined()
  expect(ref.current!.scrollTo).not.toHaveBeenCalled()
  act(() => {
    scroll.props.onLayout(layout(0, 0, 300, 300))
    scroll.props.onContentSizeChange(300, 800)
    section(tree, 'a').props.onLayout(layout(0, 0, 300, 100))
  })
  expect(scroll.props.snapToOffsets).toEqual([0])
  expect(ref.current!.scrollTo).not.toHaveBeenCalled()
  act(() => {
    section(tree, 'b').props.onLayout(layout(0, 200, 300, 100))
    section(tree, 'c').props.onLayout(layout(0, 650, 300, 100))
  })
  expect(scroll.props.snapToOffsets).toEqual([0, 100, 500])
  expect(ref.current!.scrollTo).toHaveBeenCalledWith({ y: 100, animated: true })
  expect(onActiveSectionChange.mock.calls).toEqual([['a']])
  const native = { nativeEvent: event(100) }
  act(() => scroll.props.onScroll(native))
  expect(onScroll).toHaveBeenCalledWith(native)
  expect(onActiveSectionChange.mock.calls).toEqual([['a'], ['b']])
  act(() => {
    scroll.props.onLayout(layout(0, 0, 300, 400))
    section(tree, 'b').props.onLayout(layout(0, 200, 300, 100))
  })
  expect(scroll.props.snapToOffsets).toEqual([0, 50, 400])
  expect(ref.current!.scrollTo).toHaveBeenCalledTimes(1)
})

it('[preset scroll-spy] spies on its own scroller and emits keys without recursively issuing echoed jumps', () => {
  const ref = createRef<ComponentRef<typeof ScrollView>>()
  const outputs = jest.fn()
  let jump!: () => void
  function Scene() {
    const [request, setRequest] = useState<{ key: string; echo?: true }>()
    jump = () => setRequest({ key: 'b' })
    return <Kui.ScrollView testID="outer"><Kui.ScrollView testID="inner" ref={ref} fx="scroll-spy offset-top:10vh, smooth-scroll-to"
      parts={sections} inputs={{ scrollToSection: request, onActiveSectionChange: (key) => {
        outputs(key)
        setRequest(key === null ? undefined : { key, echo: true })
      } }} /></Kui.ScrollView>
  }
  const tree = mount(<Scene />)
  const [outer, inner] = tree.root.findAllByType(Animated.ScrollView)
  act(() => {
    inner!.props.onLayout(layout(0, 0, 300, 300))
    inner!.props.onContentSizeChange(300, 800)
    section(tree, 'a').props.onLayout(layout(0, 100, 300, 50))
    section(tree, 'b').props.onLayout(layout(0, 200, 300, 50))
    section(tree, 'c').props.onLayout(layout(0, 500, 300, 50))
    outer!.props.onScroll({ nativeEvent: event(500) })
  })
  expect(outputs.mock.calls).toEqual([[null]])
  act(() => {
    inner!.props.onScroll({ nativeEvent: event(169) })
    inner!.props.onScroll({ nativeEvent: event(170) })
  })
  expect(outputs.mock.calls).toEqual([[null], ['a'], ['b']])
  expect(ref.current!.scrollTo).not.toHaveBeenCalled()
  act(jump)
  expect(ref.current!.scrollTo).toHaveBeenCalledWith({ y: 200, animated: true })
})

it('forgets a removed section and measures a replacement before jumping to the same key', () => {
  const ref = createRef<ComponentRef<typeof ScrollView>>()
  const scene = (show: boolean) => <Kui.ScrollView ref={ref} fx="smooth-scroll-to"
    parts={show ? { a: sections.a } : {}} inputs={{ scrollToSection: { key: 'a' } }} />
  const tree = mount(scene(true))
  const scroll = tree.root.findByType(Animated.ScrollView)
  act(() => {
    scroll.props.onLayout(layout(0, 0, 300, 300))
    scroll.props.onContentSizeChange(300, 800)
    section(tree, 'a').props.onLayout(layout(0, 50, 300, 100))
  })
  expect(ref.current!.scrollTo).toHaveBeenLastCalledWith({ y: 50, animated: true })
  act(() => tree.update(scene(false)))
  act(() => tree.update(scene(true)))
  expect(ref.current!.scrollTo).toHaveBeenCalledTimes(1)
  act(() => section(tree, 'a').props.onLayout(layout(0, 150, 300, 100)))
  expect(ref.current!.scrollTo).toHaveBeenLastCalledWith({ y: 150, animated: true })
})

it.each(['android', 'ios'] as const)('[preset scroll-snap-x] uses platform-specific RTL snap and command offsets with an animated %s scroller', (os) => {
  jest.replaceProperty(Platform, 'OS', os)
  jest.spyOn(I18nManager, 'getConstants').mockReturnValue({ isRTL: true, doLeftAndRightSwapInRTL: true })
  const ref = createRef<ComponentRef<typeof ScrollView>>()
  const observed = jest.fn()
  function Scene({ request }: Readonly<{ request?: { key: string } }>) {
    const onScroll = useAnimatedScrollHandler(() => {})
    return <Kui.ScrollView ref={ref} horizontal onScroll={onScroll} fx="scroll-snap-x align:center, smooth-scroll-to behavior:auto"
      parts={sections} inputs={{ scrollToSection: request, onActiveSectionChange: observed }} />
  }
  const tree = mount(<Scene request={{ key: 'b' }} />)
  const scroll = tree.root.findByType(Animated.ScrollView)
  act(() => {
    scroll.props.onLayout(layout(0, 0, 300, 300))
    scroll.props.onContentSizeChange(800, 300)
    section(tree, 'a').props.onLayout(layout(700, 0, 100, 300))
    section(tree, 'b').props.onLayout(layout(500, 0, 100, 300))
    section(tree, 'c').props.onLayout(layout(100, 0, 100, 300))
  })
  expect(scroll.props.snapToOffsets).toEqual(os === 'ios' ? [0, 400, 500] : [0, 100, 500])
  const x = os === 'android' ? 400 : 100
  expect(ref.current!.scrollTo).toHaveBeenCalledWith({ x, animated: false })
  act(() => scroll.props.onScroll.workletEventHandler.worklet(event(0, x)))
  expect(observed.mock.calls).toEqual([['a'], ['b']])
  const reduce = jest.mocked(AccessibilityInfo.addEventListener).mock.calls.find(([name]) => name === 'reduceMotionChanged')![1]
  act(() => reduce(true))
  act(() => tree.update(<Scene request={{ key: 'c' }} />))
  expect(scroll.props.snapToOffsets).toBeUndefined()
  expect(ref.current!.scrollTo).toHaveBeenLastCalledWith({ x: os === 'android' ? 0 : 500, animated: false })
})

it('reports unsupported hosts, browser navigation options, and axis mismatches', () => {
  const warn = jest.fn()
  const tree = mount(<Kui.Provider reporter={{ warn }}>
    <Kui.ScrollView horizontal fx="scroll-snap-y" />
    <Kui.FlatList fx="scroll-spy" data={[]} keyExtractor={String} renderItem={() => null} />
    <Kui.ScrollView snapToOffsets={[42]} fx="scroll-snap-y strictness:proximity autoplay:2s, scroll-spy sections:article distance:20px"
      parts={sections}><Kui fx="video-scrub" /></Kui.ScrollView>
    <Kui testID="outside" fx="sequence-scrub" />
  </Kui.Provider>)
  expect(warn.mock.calls.flat()).toEqual(expect.arrayContaining([
    '"scroll-snap-y": snap axis must match the Kui.ScrollView direction',
    '"scroll-spy": requires Kui.ScrollView',
    '"scroll-snap-y": strictness:proximity is unavailable for native scroll navigation',
    '"scroll-snap-y": autoplay is unavailable for native scroll navigation',
    '"scroll-spy": sections is unavailable for native scroll navigation',
    '"scroll-spy": distance is unavailable for native scroll navigation',
    'scroll scrub effects require a vertical Kui.ScrollView ancestor',
  ]))
  expect(tree.root.findAllByType(Animated.ScrollView).some((view) => view.props.snapToOffsets?.[0] === 42)).toBe(true)
})

function scrubScene(fx: string, player?: KuiPlayer) {
  return <Kui.ScrollView><Kui testID="scrub" fx={fx} inputs={{ player }} style={{ height: 100 }} /></Kui.ScrollView>
}

function scrubOffset(tree: ReactTestRenderer) {
  const target = section(tree, 'scrub')
  const scroller = tree.root.findByType(Animated.ScrollView)
  let offset = 0
  measure.mockImplementation((ref) => ref.current === target.instance
    ? { pageX: 0, pageY: -offset, width: 300, height: 100 }
    : { pageX: 0, pageY: 0, width: 300, height: 300 })
  act(() => {
    scroller.props.onLayout(layout(0, 0, 300, 300))
    target.props.onLayout(layout(0, 0, 300, 100))
  })
  return (y: number) => {
    offset = y
    act(() => scroller.props.onScrollWorklet.workletEventHandler.worklet(event(y)))
    flush()
    act(mockReactions.at(-1)!)
  }
}

it('[preset sequence-scrub] selects the final keyed frame at progress 1 and keeps the B23 spacer and reduced-motion fallback', () => {
  const frames = { one: <View testID="one" />, two: <View testID="two" />, three: <View testID="three" />, four: <View testID="four" /> }
  const tree = mount(<Kui.ScrollView><Kui testID="scrub" fx="sequence-scrub distance:200px offset-top:10px"
    style={{ height: 100 }} parts={frames} /></Kui.ScrollView>)
  const at = scrubOffset(tree)
  at(0)
  expect(tree.root.findAllByProps({ testID: 'one' })).not.toHaveLength(0)
  at(40)
  expect(tree.root.findAllByProps({ testID: 'two' })).not.toHaveLength(0)
  at(200)
  expect(tree.root.findAllByProps({ testID: 'four' })).not.toHaveLength(0)
  expect(tree.root.findAllByProps({ testID: 'three' })).toHaveLength(0)
  const spacer = tree.root.findAllByType(View).find((view) => view.props['aria-hidden'])!
  expect(spacer.props.style.height).toBe(200)
  const reduce = jest.mocked(AccessibilityInfo.addEventListener).mock.calls.find(([name]) => name === 'reduceMotionChanged')![1]
  act(() => reduce(true))
  expect(tree.root.findAllByProps({ testID: 'one' })).not.toHaveLength(0)
})

it('uses the shared zero-padded source pattern for a spacerless sequence', () => {
  const tree = mount(scrubScene('sequence-scrub spacer:false distance:200px frames:12 src:"https://example.com/f-{i}.png"'))
  const at = scrubOffset(tree)
  at(100)
  expect(tree.root.findByType(Image).props.source).toEqual({ uri: 'https://example.com/f-06.png' })
  expect(tree.root.findAllByType(View).some((view) => view.props['aria-hidden'])).toBe(false)
})

it('[preset video-scrub] seeks a 20-second player to 5 seconds at .25 and discards old work after replacement', async () => {
  let resolve = () => {}
  const held = new Promise<void>((done) => { resolve = done })
  const seek = jest.fn((time: number) => time === 5 ? held : undefined)
  const oldPlayer = { duration: 20, seek }
  const nextPlayer = { duration: 40, seek: jest.fn() }
  const fx = 'video-scrub distance:200px'
  const tree = mount(scrubScene(fx, oldPlayer))
  const at = scrubOffset(tree)
  await act(async () => {})
  at(50)
  at(50)
  at(100)
  expect(seek.mock.calls).toEqual([[0], [5]])
  const stale = mockReactions.at(-1)!
  act(() => tree.update(scrubScene(fx, nextPlayer)))
  expect(nextPlayer.seek.mock.calls).toEqual([[20]])
  at(150)
  act(stale)
  await act(async () => { resolve() })
  expect(seek.mock.calls).toEqual([[0], [5]])
  expect(nextPlayer.seek.mock.calls).toEqual([[20], [30]])
})

it('coalesces outstanding seeks, carries on after a rejected seek, and skips unknown durations', async () => {
  let reject!: (reason: Error) => void
  const pending = new Promise<void>((_, fail) => { reject = fail })
  const seek = jest.fn((time: number) => time === 5 ? pending : undefined)
  const player = { duration: 20, seek }
  bindPlayer(player, Infinity).update(0.25)
  const binding = bindPlayer(player, 20)
  binding.update(0.25)
  binding.update(0.5)
  binding.update(0.75)
  expect(seek.mock.calls).toEqual([[5]])
  await act(async () => { reject(new Error('Player temporarily unavailable')) })
  binding.update(0.75)
  expect(seek.mock.calls).toEqual([[5], [15]])
})

it('serializes seeks when metadata doubles the same player duration from 20 to 40 seconds', async () => {
  const completions = new Map<number, () => void>()
  let position = 0
  const seek = jest.fn((time: number) => time === 0 ? undefined : new Promise<void>((resolve) => {
    completions.set(time, () => { position = time; resolve() })
  }))
  const player = { duration: 20, seek }
  const scene = () => scrubScene('video-scrub distance:200px', player)
  const tree = mount(scene())
  const at = scrubOffset(tree)
  await act(async () => {})
  at(50)
  expect(seek.mock.calls).toEqual([[0], [5]])
  player.duration = 40
  act(() => tree.update(scene()))
  expect(seek.mock.calls).toEqual([[0], [5]])
  await act(async () => { completions.get(5)!() })
  expect(position).toBe(5)
  expect(seek.mock.calls).toEqual([[0], [5], [10]])
  await act(async () => { completions.get(10)!() })
  expect(position).toBe(10)
})

it('finishes at 10 seconds after detaching and reattaching the same player during a 5-second seek', async () => {
  const completions = new Map<number, () => void>()
  let position = 0
  const player = { duration: 20, seek: jest.fn((time: number) => new Promise<void>(resolve => {
    completions.set(time, () => { completions.delete(time); position = time; resolve() })
  })) }
  const old = bindPlayer(player, 20)
  old.update(0.25)
  old.update(0.75) // This queued 15-second seek belongs to the detached host.
  old.dispose()
  const attached = bindPlayer(player, 20)
  attached.update(0.5)
  old.update(0.95) // A late detached reaction must not replace the new request.
  // The reviewer completed the newer seek first whenever it was issued concurrently.
  await act(async () => { completions.get(10)?.() })
  await act(async () => { completions.get(5)!() })
  await act(async () => {
    completions.get(10)?.()
  })
  expect({ position, calls: player.seek.mock.calls }).toEqual({ position: 10, calls: [[5], [10]] })
})
