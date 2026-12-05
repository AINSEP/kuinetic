import { useContext, useEffect } from 'react'
import type { ReactElement } from 'react'
import { AccessibilityInfo, AppState, Text, View } from 'react-native'
import Animated from 'react-native-reanimated'
import { act, create } from 'react-test-renderer'
import type { ReactTestRenderer } from 'react-test-renderer'
import * as worklets from 'react-native-worklets'
import { useCadence } from '../../src/native/cadence'
import { KuiPlayheadContext } from '../../src/native/context'
import { Kui, useKui } from '../../src/native/index'
import type { KuiController, KuiVideoClip, KuiVideoPlayer } from '../../src/native/index'

type Frame = { run: (info: { timeSincePreviousFrame: number }) => void; active: boolean }
const mockFrames = new Set<Frame>()
const mockReactions: (() => void)[] = []
jest.mock('react-native-reanimated', () => {
  const { useRef } = jest.requireActual('react')
  return {
    __esModule: true, ...jest.requireActual('react-native-reanimated'), measure: jest.fn(),
    useFrameCallback: (run: Frame['run']) => {
      const frame = useRef({ run, active: false, setActive(active: boolean) { this.active = active } }).current
      frame.run = run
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
const measure = jest.requireMock('react-native-reanimated').measure as jest.Mock
const warn = jest.fn()
const reporter = { warn }

beforeEach(() => {
  mockFrames.clear()
  mockReactions.length = 0
  measure.mockReset()
  warn.mockClear()
  jest.useFakeTimers()
  jest.spyOn(worklets, 'scheduleOnUI').mockImplementation((fn: (...args: unknown[]) => void, ...args: unknown[]) => fn(...args))
  jest.spyOn(worklets, 'scheduleOnRN').mockImplementation((fn: (...args: unknown[]) => void, ...args: unknown[]) => fn(...args))
})
afterEach(() => {
  act(() => trees.splice(0).forEach(tree => tree.unmount()))
  jest.restoreAllMocks()
  jest.useRealTimers()
})

function mount(element: ReactElement) {
  let tree!: ReactTestRenderer
  act(() => { tree = create(<Kui.Provider reporter={reporter}>{element}</Kui.Provider>) })
  trees.push(tree)
  return tree
}

const buttons = (tree: ReactTestRenderer) => tree.root.findAll(({ props }) =>
  typeof props.onPress === 'function' && (props.accessibilityRole === 'togglebutton' || props.accessibilityState?.selected !== undefined))
const press = (tree: ReactTestRenderer, index: number) => act(() => buttons(tree)[index]!.props.onPress())
const step = (ms: number) => act(() => mockFrames.forEach(({ active, run }) => {
  if (active) run({ timeSincePreviousFrame: ms })
}))
const elapsed = (controller: KuiController) => controller.elapsed.value

it('does not lift an outer, app, or user hold when an inner hold is lifted', () => {
  const app = jest.spyOn(AppState, 'addEventListener')
  let motion!: KuiController
  function Scene() {
    motion = useKui('fade-in 2s linear')
    return <Kui fx="pause-scope paused:true"><Kui fx={{ effect: 'pause-scope', paused: 'true' }}>
      <Kui motion={motion} />
    </Kui></Kui>
  }
  const tree = mount(<Scene />)
  const appState = app.mock.calls[0]![1]
  expect(buttons(tree).map(({ props }) => [props.accessibilityLabel, props.accessibilityState.checked])).toEqual([
    ['Pause motion', true], ['Pause motion', true],
  ])
  act(() => motion.play())
  step(100)
  expect(elapsed(motion)).toBe(0)
  press(tree, 1)
  step(100)
  expect(elapsed(motion)).toBe(0)
  act(() => appState('background'))
  press(tree, 0)
  step(100)
  expect(elapsed(motion)).toBe(0)
  act(() => appState('active'))
  step(100)
  expect(elapsed(motion)).toBe(100)
  act(() => motion.pause())
  press(tree, 0)
  press(tree, 0)
  step(100)
  expect(elapsed(motion)).toBe(100)
  act(() => motion.play())
  step(100)
  expect(elapsed(motion)).toBe(200)
})

it('slows a 1.25× playhead, restores its rate without losing direction, and preserves an absolute override', () => {
  let motion!: KuiController
  function Scene() {
    motion = useKui('fade-in 2s linear')
    return <Kui fx="slow-mo rate:0.25"><Kui motion={motion} /></Kui>
  }
  const tree = mount(<Scene />)
  act(() => { motion.rate(1.25); motion.play() })
  step(200)
  expect(elapsed(motion)).toBe(250)
  expect(buttons(tree)[0]!.props.accessibilityLabel).toBe('Slow motion 0.25×')
  press(tree, 0)
  expect(buttons(tree)[0]!.props.accessibilityState.checked).toBe(true)
  step(200)
  expect(elapsed(motion)).toBe(300)
  act(() => motion.reverse())
  press(tree, 0)
  step(100)
  expect(elapsed(motion)).toBe(175)
  press(tree, 0)
  act(() => { motion.reverse(); motion.rate(1.5) })
  press(tree, 0)
  step(100)
  expect(elapsed(motion)).toBe(325)
})

it('applies always-on slow motion to descendants but leaves a scroll timeline scroll-driven', () => {
  let own!: KuiController
  function Probe() {
    own = useContext(KuiPlayheadContext)!
    return null
  }
  function ScrollDriven() {
    const motion = useKui('fade-in timeline:scroll')
    return <Kui motion={motion} />
  }
  const tree = mount(<Kui.ScrollView><Kui fx="slow-mo controls:none">
    <Kui fx="fade-in 2s"><Probe /></Kui>
    <ScrollDriven />
  </Kui></Kui.ScrollView>)
  expect(buttons(tree)).toEqual([])
  step(400)
  expect(elapsed(own)).toBe(100)
})

it('gives cadence a full new period after resuming from a scope hold', () => {
  const director = { forward: jest.fn(), restart: jest.fn() }
  function Cadence() {
    const playhead = useKui('fade-in 100ms')
    useCadence({ active: true, period: 2000, onscreen: true, finite: true, playhead, director })
    return <Kui motion={playhead} />
  }
  const tree = mount(<Kui fx="pause-scope"><Cadence /></Kui>)
  act(() => jest.advanceTimersByTime(1500))
  press(tree, 0)
  act(() => jest.advanceTimersByTime(5000))
  expect(director.forward).not.toHaveBeenCalled()
  press(tree, 0)
  act(() => jest.advanceTimersByTime(1999))
  expect(director.forward).not.toHaveBeenCalled()
  act(() => jest.advanceTimersByTime(1))
  expect(director.forward).toHaveBeenCalledTimes(1)
})

function clip(key: string, events: string[]): KuiVideoClip {
  const player: KuiVideoPlayer = {
    duration: 6, seek: jest.fn(), setMuted: jest.fn(),
    play: () => { events.push(`play:${key}`) },
    pause: () => { events.push(`pause:${key}`) },
    subscribe: listener => { listener('ready'); return jest.fn() },
    release: () => { events.push(`release:${key}`) },
  }
  return { create: () => player, render: () => <Text>{key}</Text> }
}

const layout = (y: number, height: number) => ({ nativeEvent: { layout: { x: 0, y, width: 320, height } } })
const section = (tree: ReactTestRenderer, testID: string) =>
  tree.root.findAllByType(View).find(node => node.props.onLayout && node.props.children?.props?.testID === testID)!

it('hands off story video at the measured line, pins within the story, and holds it when hidden or reduced', () => {
  const events: string[] = []
  const parts = {
    'chapter:A': <View testID="section-a" />, 'chapter:B': <View testID="section-b" />, 'chapter:C': <Text>Still only</Text>,
    'media:C': <View testID="still" />,
  }
  const storyVideos = { A: clip('A', events), B: clip('B', events) }
  const tree = mount(<Kui.ScrollView><Kui fx="scroll-story side:start sections:chapter offset-top:50vh" parts={parts} inputs={{ storyVideos }} /></Kui.ScrollView>)
  const scroll = tree.root.findByType(Animated.ScrollView)
  const stage = tree.root.findAllByType(Animated.View).find(node => node.props.style?.[0]?.aspectRatio === 1.6)!
  const story = tree.root.findAllByType(View).find(node => node.props.collapsable === false && node.props.style?.[0]?.gap === 12)!
  let offset = 0
  let measured = false
  measure.mockImplementation(ref => measured && (ref.current === story.instance
    ? { pageY: 80 - offset, height: 650 }
    : { pageY: 0, width: 320, height: 300 }))
  act(() => {
    scroll.props.onLayout(layout(0, 300))
    story.props.onLayout(layout(0, 650))
    stage.props.onLayout(layout(0, 90))
    section(tree, 'section-a').props.onLayout(layout(0, 320))
    section(tree, 'section-b').props.onLayout(layout(320, 320))
  })
  const at = (y: number) => {
    offset = y
    act(() => scroll.props.onScrollWorklet.workletEventHandler.worklet({
      contentOffset: { x: 0, y }, contentSize: { width: 320, height: 1200 }, layoutMeasurement: { width: 320, height: 300 },
      contentInset: { top: 0, left: 0, bottom: 0, right: 0 }, eventName: 'onScroll',
    }))
    act(() => jest.advanceTimersByTime(32))
    act(mockReactions.at(-1)!)
  }
  at(0)
  expect(events).toEqual([])
  measured = true
  at(0)
  expect(events).toEqual(['play:A'])
  at(249)
  expect(events).toEqual(['play:A'])
  at(250)
  expect(events).toEqual(['play:A', 'pause:A', 'play:B'])
  const media = () => tree.root.findAllByType(View).filter(node => node.props.accessibilityElementsHidden !== undefined)
  expect(media().map(node => node.props.accessibilityElementsHidden)).toEqual([true, false, true])
  const pane = stage.findAllByType(View).find(node => node.props.jestAnimatedStyle)!
  expect(pane.props.jestAnimatedStyle.value.transform).toEqual([{ translateY: 170 }])
  const reduce = jest.mocked(AccessibilityInfo.addEventListener).mock.calls.find(([name]) => name === 'reduceMotionChanged')![1]
  act(() => reduce(true))
  expect(events.at(-1)).toBe('pause:B')
  expect(pane.props.jestAnimatedStyle.value.transform).toEqual([{ translateY: 0 }])
  act(() => reduce(false))
  at(800)
  expect(events.slice(-2)).toEqual(['play:B', 'pause:B'])
  expect(pane.props.jestAnimatedStyle.value.transform).toEqual([{ translateY: 560 }])
})

it('does not replay a plain or unchanged attribute stage, but replays a stage with an authored declaration', () => {
  const record = jest.fn()
  const changed = jest.fn()
  function Probe({ name }: Readonly<{ name: string }>) {
    useEffect(() => { record(name) }, [name])
    return <Text>{name}</Text>
  }
  const choices = { 'choice:A': <Text>A</Text>, 'choice:B': <Text>B</Text>, 'choice:C': <Text>C</Text> }
  const tree = mount(<>
    <Kui fx="switcher stage:panel print:label" parts={{ ...choices,
      'panel:A': <Probe name="plain" />,
      'panel:B': <Kui data-kui={{ effect: 'fade-in', duration: 500 }}><Probe name="motion" /></Kui>,
    }} />
    <Kui fx="switcher attribute:mode print:mode-caption" parts={{ ...choices, stage: <Probe name="attribute" /> }} inputs={{ onSwitchValue: changed }} />
  </>)
  press(tree, 0)
  expect(record.mock.calls).toEqual([['plain'], ['attribute']])
  press(tree, 1)
  press(tree, 1)
  expect(record.mock.calls.slice(2)).toEqual([['motion'], ['motion']])
  expect(buttons(tree).slice(0, 3).map(node => node.props.accessibilityState.selected)).toEqual([false, true, false])
  press(tree, 2)
  press(tree, 3)
  press(tree, 4)
  press(tree, 4)
  expect(changed.mock.calls).toEqual([['B']])
  expect(tree.root.findAllByProps({ nativeID: 'mode-caption' }).some(node => node.props.children === 'mode="B"')).toBe(true)
  expect(record.mock.calls.filter(([name]) => name === 'attribute')).toEqual([['attribute']])
})

it('restarts an attached stage controller, but not a blank one', () => {
  let motion!: KuiController
  let blank!: KuiController
  function Scene() {
    motion = useKui('fade-in 1s')
    blank = useKui('  ')
    return <Kui fx="switcher" parts={{
      'choice:A': <Text>A</Text>, 'choice:B': <Text>B</Text>, 'choice:C': <Text>C</Text>,
      'stage:A': <Kui motion={motion} />, 'stage:B': <Kui motion={blank} />,
      'stage:C': <Kui data-kui=" " />,
    }} />
  }
  const tree = mount(<Scene />)
  act(() => motion.play())
  step(200)
  expect(elapsed(motion)).toBe(200)
  press(tree, 0)
  expect(elapsed(motion)).toBe(0)
  expect(motion.state.value).toBe('running')
  press(tree, 1)
  press(tree, 1)
  expect(blank.state.value).toBe('idle')
  press(tree, 2)
  press(tree, 2)
  expect(buttons(tree).map(node => node.props.accessibilityState.selected)).toEqual([false, false, true])
})

it('warns for missing keyed parts, unsupported web-only controls and non-vertical story ancestors', () => {
  mount(<>
    <Kui fx="scroll-story" />
    <Kui fx="switcher reopen:true" />
    <Kui fx="pause-scope pause:#button" />
    <Kui.ScrollView horizontal><Kui fx="scroll-story" parts={{ 'section:a': <Text>a</Text> }} /></Kui.ScrollView>
  </>)
  expect(warn.mock.calls.flat()).toEqual(expect.arrayContaining([
    '"scroll-story": requires keyed section:<key> parts',
    '"switcher": native stages swap keyed content without reopening a DOM panel',
    '"switcher": requires keyed choice:<key> parts',
    '"pause-scope": native scopes render their own control; pause: selectors are unavailable',
    '"scroll-story": sticky media require a vertical Kui.ScrollView ancestor',
  ]))
})
