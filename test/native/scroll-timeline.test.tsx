import type { ReactElement } from 'react'
import { AccessibilityInfo, FlatList, I18nManager, Platform, ScrollView, View } from 'react-native'
import { act, create } from 'react-test-renderer'
import type { ReactTestRenderer } from 'react-test-renderer'
import Animated from 'react-native-reanimated'
import { Circle, Path } from 'react-native-svg'
import * as worklets from 'react-native-worklets'
import { compileDeclaration, prepareDeclaration } from '../../src/native/compile/index'
import { resolveEffects } from '../../src/native/compile/resolve'
import { Kui, useKui } from '../../src/native/index'
import { prepareProgress, readTimeline, sectionProgress, timelineProgress } from '../../src/native/scroll/timeline'
import { normalizeFx } from '../../src/shared/fx'
import type { RangeEdge } from '../../src/shared/scroll/ranges'
import { viewRangeOffset } from '../../src/shared/scroll/range-geometry'
import { clamp01, progressBetween, progressFrom, stepIndexAt } from '../../src/shared/scroll/progress'

const mockFrames = new Set<{ read(info: { timeSincePreviousFrame: number }): void; active: boolean }>()
const mockReactions: (() => void)[] = []
jest.mock('react-native-reanimated', () => {
  const actual = jest.requireActual('react-native-reanimated')
  const { useRef } = jest.requireActual('react')
  return {
    __esModule: true, ...actual,
    measure: jest.fn(() => null),
    useFrameCallback(read: (info: object) => void) {
      const frame = useRef({ read, active: false, setActive(active: boolean) { this.active = active } }).current
      frame.read = read
      mockFrames.add(frame)
      return frame
    },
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
const painted = (tree: ReactTestRenderer, id: string) => tree.root.findAllByType(View).find((view) => view.props.testID === id)!
const layout = (width: number, height: number) => ({ nativeEvent: { layout: { x: 0, y: 0, width, height } } })
const scroll = (y: number, x = 0) => ({
  contentOffset: { x, y }, contentSize: { width: 500, height: 500 }, layoutMeasurement: { width: 100, height: 100 },
  contentInset: { top: 0, right: 0, bottom: 0, left: 0 }, eventName: 'onScroll',
})
const tick = (ms = 0) => {
  act(() => {
    for (const frame of mockFrames) if (frame.active) frame.read({ timeSincePreviousFrame: ms })
  })
}
const flush = () => act(() => { jest.advanceTimersByTime(32) })

beforeEach(() => {
  jest.useFakeTimers()
  mockFrames.clear()
  jest.requireMock('react-native-reanimated').measure.mockReset()
  mockReactions.length = 0
  jest.spyOn(worklets, 'scheduleOnUI').mockImplementation((fn: (...args: unknown[]) => void, ...args: unknown[]) => fn(...args))
  jest.spyOn(worklets, 'scheduleOnRN').mockImplementation((fn: (...args: unknown[]) => void, ...args: unknown[]) => fn(...args))
})
afterEach(() => {
  act(() => trees.splice(0).forEach((tree) => tree.unmount()))
  jest.restoreAllMocks()
  jest.useRealTimers()
})

it('normalizes a 400-point extent, start insets, overscroll and both horizontal RTL event conventions', () => {
  const { scroll: timeline } = readTimeline(normalizeFx('fade-in timeline:scroll'), jest.fn())
  const frame = { offset: 100, content: 500, viewport: 100, start: 0, end: 0 }
  expect(timelineProgress(timeline!, frame, false, undefined)).toBe(0.25)
  expect(timelineProgress(timeline!, { ...frame, offset: -25 }, false, undefined)).toBe(0)
  expect(timelineProgress(timeline!, { ...frame, offset: 450 }, false, undefined)).toBe(1)
  const inset = { ...frame, content: 460, start: 30, end: 10 }
  expect(timelineProgress(timeline!, { ...inset, offset: 70 }, false, undefined)).toBe(0.25)
  expect(timelineProgress(timeline!, { ...inset, offset: 290 }, true, undefined)).toBe(0.25)
  expect(timelineProgress(timeline!, { ...inset, offset: undefined }, true, undefined)).toBe(0)
  expect(sectionProgress({ steps: 4, page: true }, { x: inset, y: inset }, { axis: 'x', reverseOffset: true })).toBe(0.725)
})

it('uses the published view phases for small and oversized subjects', () => {
  const ends: [RangeEdge['name'], number, number][] = [
    [undefined, 0, 140], ['contain', 40, 100], ['entry', 0, 40], ['exit', 100, 140],
    ['entry-crossing', 0, 40], ['exit-crossing', 100, 140],
  ]
  for (const [name, start, end] of ends) {
    expect(viewRangeOffset({ name, percent: 0 }, 100, 40)).toBe(start)
    expect(viewRangeOffset({ name, percent: 100 }, 100, 40)).toBe(end)
  }
  expect(viewRangeOffset({ name: 'entry', percent: 100 }, 100, 140)).toBe(100)
  expect(viewRangeOffset({ name: 'entry-crossing', percent: 100 }, 100, 140)).toBe(140)
  expect(viewRangeOffset({ name: 'exit', percent: 0 }, 100, 140)).toBe(140)
  expect(viewRangeOffset({ name: 'exit-crossing', percent: 0 }, 100, 140)).toBe(100)
  for (const worklet of [sectionProgress, timelineProgress, viewRangeOffset, clamp01, progressBetween, progressFrom, stepIndexAt]) {
    expect(worklet).toHaveProperty('__workletHash', expect.any(Number))
  }
})

it('[preset scroll-progress-ring] shares the sampler between a scroll-driven path, a clock-driven sibling, bars and a distinct scroll ring', () => {
  const caller = jest.fn()
  const reporter = { warn: jest.fn() }
  function Scene() {
    const motion = useKui('motion-path path:"M0 0 L100 0" anchor:"top left" ease:linear timeline:scroll')
    return (
      <Kui.Provider reporter={reporter}>
        <Kui.ScrollView onScroll={caller}>
          <Kui testID="path" motion={motion} />
          <Kui testID="clock" fx="fade-in 1000ms ease:linear" />
          <Kui testID="x" fx="scroll-progress-bar timeline:scroll ease:linear" />
          <Kui testID="y" fx="scroll-progress-bar-y timeline:scroll ease:linear" />
          <Kui testID="ring" fx="scroll-progress-ring timeline:scroll ease:linear length:120" />
          <Kui testID="meter" fx="progress-ring 500ms linear" />
        </Kui.ScrollView>
      </Kui.Provider>
    )
  }
  const tree = mount(<Scene />)
  const path = painted(tree, 'path')
  const target = tree.root.findAllByType(View).find((view) => view.props.collapsable === false && view.props.children?.props.testID === 'path')!
  act(() => target.props.onLayout(layout(20, 20)))
  const event = scroll(200)
  act(() => {
    tree.root.findByType(Animated.ScrollView).props.onScrollWorklet.workletEventHandler.worklet(event)
    tree.root.findByType(ScrollView).props.onScroll({ nativeEvent: event })
  })
  tick(250)
  flush()
  expect(caller).toHaveBeenCalledTimes(1)
  expect(caller).toHaveBeenCalledWith({ nativeEvent: event })
  expect(path).toHaveAnimatedStyle({ transform: [{ translateX: 50 }, { translateY: 0 }, { rotate: '0deg' }] })
  expect(painted(tree, 'clock')).toHaveAnimatedStyle({ opacity: 0.25 })
  expect(painted(tree, 'x')).toHaveAnimatedStyle({ transform: [{ scaleX: 0.5 }, { scaleY: 1 }], transformOrigin: '0% 50%' })
  expect(painted(tree, 'y')).toHaveAnimatedStyle({ transform: [{ scaleX: 1 }, { scaleY: 0.5 }], transformOrigin: '50% 0%' })
  const ring = tree.root.findByType(Circle)
  expect(ring.props.strokeDasharray).toEqual([120, 120])
  expect(ring.props.jestAnimatedProps.value.strokeDashoffset).toBe(60)
  const meter = tree.root.findAllByType(Path).find((path) => path.props.strokeDasharray)!
  expect(meter.props.strokeDasharray[0]).toBeCloseTo(263.8937829)
  expect(meter.props.jestAnimatedProps.value.strokeDashoffset).toBeCloseTo(131.9468915)
  const end = scroll(400)
  act(() => tree.root.findByType(Animated.ScrollView).props.onScrollWorklet.workletEventHandler.worklet(end))
  expect(ring.props.jestAnimatedProps.value.strokeDashoffset).toBe(0)
  expect(meter.props.jestAnimatedProps.value.strokeDashoffset).toBeCloseTo(131.9468915)
  expect(reporter.warn).not.toHaveBeenCalled()
})

it('updates view progress on resize while the time sibling continues, then releases each nested source independently', () => {
  const tree = mount(
    <Kui.ScrollView testID="outer">
      <Kui.FlatList testID="inner" data={['a']} keyExtractor={(id) => id}
        onContentSizeChange={jest.fn()} onScroll={jest.fn()} renderItem={() => (
          <>
            <Kui testID="view" fx="scroll-fade timeline:view range:'entry 0% cover 100%' ease:linear" />
            <Kui testID="root" fx="fade-in timeline:'scroll root y' ease:linear" />
            <Kui testID="clock" fx="fade-in 1000ms ease:linear" />
          </>
        )} />
    </Kui.ScrollView>,
  )
  const target = tree.root.findAllByType(View).find((view) => view.props.collapsable === false && view.props.children?.props.testID === 'view')!
  const list = tree.root.findByType(FlatList)
  const worklet = tree.root.findByType(Animated.ScrollView).props.onScrollWorklet.workletEventHandler.worklet
  const listWorklet = list.parent!.props.onScrollWorklet.workletEventHandler.worklet
  const measure = jest.requireMock('react-native-reanimated').measure as jest.Mock
  const view = { pageX: 0, pageY: 30, width: 20, height: 40 }
  measure.mockImplementation((ref: { current: typeof target.instance }) => ref.current === target.instance
    ? view : { pageX: 0, pageY: 0, width: 100, height: 100 })
  act(() => {
    list.props.onLayout(layout(100, 100))
    list.props.onContentSizeChange(100, 500)
    list.props.onScroll({ nativeEvent: scroll(100) })
    target.props.onLayout(layout(20, 40))
    listWorklet(scroll(100))
    worklet(scroll(100))
  })
  tick(200)
  flush()
  expect(painted(tree, 'view').props.jestAnimatedStyle.value.opacity).toBeCloseTo(0.5)
  expect(painted(tree, 'root')).toHaveAnimatedStyle({ opacity: 0.25 })
  expect(painted(tree, 'clock')).toHaveAnimatedStyle({ opacity: 0.2 })
  view.height = 100
  act(() => {
    target.props.onLayout(layout(20, 100))
    listWorklet(scroll(200))
  })
  tick(100)
  flush()
  expect(painted(tree, 'view').props.jestAnimatedStyle.value.opacity).toBeCloseTo(0.35)
  expect(painted(tree, 'root')).toHaveAnimatedStyle({ opacity: 0.25 })
  expect(painted(tree, 'clock')).toHaveAnimatedStyle({ opacity: 0.3 })
})

it('[preset scrollytelling-step] publishes app progress and the zero-based step, then settles the ring under reduced motion', () => {
  const onScrollProgress = jest.fn()
  const tree = mount(<Kui.ScrollView>
    <Kui fx="scroll-progress-ring timeline:scroll ease:linear" />
    <Kui fx="scrollytelling-step page:true" inputs={{ onScrollProgress }} />
  </Kui.ScrollView>)
  const run = tree.root.findByType(Animated.ScrollView).props.onScrollWorklet.workletEventHandler.worklet
  const react = mockReactions.at(-1)!
  act(() => run(scroll(200)))
  flush()
  act(react)
  act(react)
  expect(onScrollProgress.mock.calls).toEqual([[{ progress: 0.5, step: 2 }]])
  const reduce = jest.mocked(AccessibilityInfo.addEventListener).mock.calls.find(([event]) => event === 'reduceMotionChanged')![1]
  act(() => reduce(true))
  act(() => run(scroll(400)))
  flush()
  act(mockReactions.at(-1)!)
  expect(onScrollProgress).toHaveBeenCalledTimes(1)
  expect(tree.root.findByType(Circle).props.jestAnimatedProps.value.strokeDashoffset).toBe(0)
})

it.each([false, true])('[preset scroll-progress] normalizes horizontal view bounds and initial offset (RTL=%s)', (rtl) => {
  jest.replaceProperty(Platform, 'OS', 'android')
  jest.spyOn(I18nManager, 'getConstants').mockReturnValue({ isRTL: rtl, doLeftAndRightSwapInRTL: true })
  const measure = jest.requireMock('react-native-reanimated').measure as jest.Mock
  const onScrollProgress = jest.fn()
  const offset = rtl ? 300 : 100
  const tree = mount(<Kui.ScrollView horizontal contentOffset={{ x: offset, y: 0 }}
    contentInset={{ left: 0, right: 0, top: 0, bottom: 0 }}>
    <Kui testID="bar" fx="scroll-progress-bar timeline:scroll ease:linear" />
    <Kui.Pressable testID="subject" fx="scroll-progress distance:100%" style={() => ({ width: 20 })}
      inputs={{ onScrollProgress }} />
  </Kui.ScrollView>)
  const source = tree.root.findByType(ScrollView)
  const subject = tree.root.findByProps({ testID: 'subject', collapsable: false })
  act(() => {
    source.props.onLayout(layout(100, 100))
    source.props.onContentSizeChange(500, 100)
    subject.props.onLayout(layout(20, 100))
  })
  flush()
  expect(painted(tree, 'bar')).toHaveAnimatedStyle({ transform: [{ scaleX: 0.25 }, { scaleY: 1 }] })
  act(mockReactions.at(-1)!)
  expect(onScrollProgress).toHaveBeenLastCalledWith({ progress: 0, step: 0 })
  const viewport = { pageX: 10, pageY: 0, width: 100, height: 100 }
  const target = { pageX: rtl ? 100 : 0, pageY: 0, width: 20, height: 100 }
  let read = 0
  measure.mockImplementation(() => read++ % 2 === 0 ? viewport : target)
  act(() => {
    subject.props.onLayout(layout(20, 100))
    tree.root.findByType(Animated.ScrollView).props.onScrollWorklet.workletEventHandler.worklet(scroll(0, offset))
  })
  flush()
  act(mockReactions.at(-1)!)
  expect(onScrollProgress).toHaveBeenLastCalledWith({ progress: 0.5, step: 0 })
})

it('handles shorthand ranges and diagnoses an invalid native range', () => {
  const warn = jest.fn()
  const read = (text: string) => readTimeline(normalizeFx(text), warn).scroll
  expect(read('fade-in timeline:view range:entry')?.range).toEqual([
    { name: 'entry', percent: 0 }, { name: 'entry', percent: 100 },
  ])
  expect(read('fade-in timeline:view range:"entry exit"')?.range).toEqual([
    { name: 'entry', percent: 0 }, { name: 'exit', percent: 100 },
  ])
  expect(read('fade-in timeline:"scroll x root 20% 80%"')).toEqual({
    kind: 'scroll', axis: 'x', root: true, range: [{ percent: 20 }, { percent: 80 }],
  })
  for (const range of ['cover', '10% extra', '10% 70% 90%']) {
    expect(read(`fade-in timeline:scroll range:"${range}"`)?.range).toEqual([{ percent: 0 }, { percent: 100 }])
    expect(warn).toHaveBeenLastCalledWith(`timeline:scroll cannot use range "${range}" on native; using the default`)
  }
})

it('resolves section distance against subject and viewport sizes', () => {
  const frame = { offset: 0, content: 500, viewport: 100, start: 10, end: 0 }
  const at = { axis: 'y' as const, reverseOffset: false, bounds: { leading: -10, size: 40 } }
  for (const [unit, distance] of [['px', 40], ['%', 100], ['vh', 40], ['vw', 40]] as const) {
    expect(sectionProgress({ steps: 0, page: false, distance: { value: distance, unit } }, { x: frame, y: frame }, at)).toBe(0.5)
  }
  expect(sectionProgress({ steps: 0, page: false }, { x: frame, y: frame }, at)).toBe(0.5)
  expect(compileDeclaration(normalizeFx('scroll-progress distance:0')).steps[0]!.style.scrollProgress?.distance).toEqual({ value: 0, unit: 'px' })
  const parsed = normalizeFx('scroll-progress distance:2em smooth:true')
  const effect = resolveEffects(parsed.specs, 'time').get(0)!
  expect(prepareProgress(effect).problems).toEqual([
    '"scroll-progress": native scroll progress does not support smooth:true',
    '"scroll-progress": native scroll progress distance needs points, %, vw or vh',
  ])
})

it('uses shared descriptors for parallax and reports unbound and invalid renderers', () => {
  const attached = (fx: string) => prepareDeclaration(normalizeFx(fx)).bind({ kind: 'view', styleFunction: false, parts: undefined })
  expect(compileDeclaration(normalizeFx('parallax-scale scale:2 timeline:view')).steps[0]!.params.to).toBe('2')
  expect(attached('parallax-rotate angle:20deg to:30deg timeline:view').diagnostics).toContain(
    '"parallax-rotate": "angle:20deg" conflicts with "to:30deg" — to: wins',
  )
  expect(attached('depth-layer timeline:view').steps[0]!.style.channels[1]!.stops[0]!.value).toBe(-200)
  expect(attached('scroll-skew timeline:view').steps[0]!.style.channels).toEqual([
    { channel: 'skewY', unit: 'deg', stops: [{ at: 0, value: 8 }, { at: 1, value: 0 }] },
  ])
  expect(attached('fade-in timeline:scroll range:cover').diagnostics).toContain(
    'timeline:scroll cannot use range "cover" on native; using the default',
  )
  expect(attached('scroll-desaturate timeline:view').steps[0]!.support).toBe('unsupported')
  expect(attached('scroll-progress-ring timeline:scroll length:0').steps[0]!.support).toBe('unsupported')
  expect(attached('scroll-progress-ring').steps[0]!.support).toBe('unsupported')
  expect(attached('draggable timeline:scroll').steps[0]!.support).toBe('unsupported')
  expect(attached('motion-path timeline:pin').steps[0]!.support).toBe('unsupported')
})

it('rests a ring without a source and reports unsupported easing', () => {
  const reporter = { warn: jest.fn() }
  const tree = mount(<Kui.Provider reporter={reporter}>
    <Kui fx="scroll-progress-ring timeline:scroll ease:'steps(2, jump-none)'" />
  </Kui.Provider>)
  expect(tree.root.findByType(Circle).props.jestAnimatedProps.value.strokeDashoffset).toBe(100)
  expect(reporter.warn).toHaveBeenCalledWith(expect.stringContaining('steps(2, jump-none)'))
})

it('diagnoses a 44-point UIKit inset missing from Fabric events and supports an explicit inset', () => {
  jest.replaceProperty(Platform, 'OS', 'ios')
  const warn = jest.fn()
  const scene = (automatic: boolean) => <Kui.Provider reporter={{ warn }}>
    <Kui.ScrollView contentInsetAdjustmentBehavior={automatic ? 'automatic' : 'never'}
      contentInset={automatic ? undefined : { top: 44 }}>
      <Kui testID="safe-area" fx="fade-in ease:linear timeline:scroll" />
    </Kui.ScrollView>
  </Kui.Provider>
  const tree = mount(scene(true))
  const deliver = (y: number, top: number) => {
    const worklet = tree.root.findByType(Animated.ScrollView).props.onScrollWorklet.workletEventHandler.worklet
    const event = scroll(y)
    act(() => worklet({ ...event, contentInset: { ...event.contentInset, top } }))
    flush()
  }
  deliver(-44, 0)
  deliver(0, 0)
  expect(painted(tree, 'safe-area')).toHaveAnimatedStyle({ opacity: 0 })
  expect(warn).toHaveBeenCalledWith(expect.stringContaining('contentInsetAdjustmentBehavior="never"'))
  warn.mockClear()
  act(() => tree.update(scene(false)))
  deliver(-44, 44)
  expect(painted(tree, 'safe-area')).toHaveAnimatedStyle({ opacity: 0 })
  deliver(0, 44)
  expect(painted(tree, 'safe-area').props.jestAnimatedStyle.value.opacity).toBeCloseTo(44 / 444)
  expect(warn).not.toHaveBeenCalled()
})
