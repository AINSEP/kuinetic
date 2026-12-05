import { useLayoutEffect } from 'react'
import type { ReactElement } from 'react'
import { AccessibilityInfo, AppState, Dimensions, ScrollView, StyleSheet, Text, View } from 'react-native'
import type { EmitterSubscription } from 'react-native'
import { act, create } from 'react-test-renderer'
import type { ReactTestRenderer } from 'react-test-renderer'
import * as worklets from 'react-native-worklets'
import { Kui, useKui } from '../../src/native/index'
import type { KuiController, KuiTextProps } from '../../src/native/index'
import type { Measurable } from '../../src/native/visibility'
import { answerOs } from './os'

type Pose = { time: number; status: string; run: number }
type Frame = { tick(info: { timeSincePreviousFrame: number }): void; active: boolean }
const mockFrames = new Set<Frame>()
const mockReactions = new Set<() => void>()
jest.mock('react-native-reanimated', () => {
  const actual = jest.requireActual('react-native-reanimated')
  const { useRef, useLayoutEffect } = jest.requireActual('react')
  return Object.assign({ __esModule: true }, actual, {
    useFrameCallback: (tick: Frame['tick']) => {
      const frame = useRef({ tick, active: false, setActive(active: boolean) { this.active = active } }).current
      frame.tick = tick
      mockFrames.add(frame)
      return frame
    },
    useAnimatedReaction: (read: () => Pose, react: (current: Pose, previous: Pose | null) => void) => {
      const last = useRef(null)
      useLayoutEffect(() => {
        const run = () => {
          const current = read()
          react(current, last.current)
          last.current = current
        }
        mockReactions.add(run)
        return () => mockReactions.delete(run)
      })
    },
  })
})

let app: Parameters<typeof AppState.addEventListener>[1]
let reduce: (reduced: boolean) => void
let defer = false
const pending: (() => void)[] = []
const trees: ReactTestRenderer[] = []
const paints = jest.fn()
beforeEach(() => {
  mockFrames.clear()
  paints.mockClear()
  defer = false
  pending.length = 0
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_, listener) => {
    app = listener
    return { remove() {} } as EmitterSubscription
  })
  jest.spyOn(AccessibilityInfo, 'addEventListener').mockImplementation(((_: string, listener: typeof reduce) => {
    reduce = listener
    reduce(false)
    return { remove() {} } as EmitterSubscription
  }) as typeof AccessibilityInfo.addEventListener)
  jest.spyOn(worklets, 'scheduleOnUI').mockImplementation((fn: (...args: unknown[]) => void, ...args) => fn(...args))
  jest.spyOn(worklets, 'scheduleOnRN').mockImplementation((fn: (...args: unknown[]) => void, ...args) => {
    if (args.length === 3) paints(...args)
    if (defer && args.length === 3) pending.push(() => fn(...args))
    else fn(...args)
  })
})
afterEach(() => {
  act(() => trees.splice(0).forEach((tree) => tree.unmount()))
  jest.restoreAllMocks()
  jest.useRealTimers()
})

function sample() {
  act(() => mockReactions.forEach((run) => run()))
}

function frame(ms: number) {
  act(() => {
    for (const callback of mockFrames) if (callback.active) callback.tick({ timeSincePreviousFrame: ms })
  })
  sample()
}

function mount(element: ReactElement) {
  let tree!: ReactTestRenderer
  act(() => { tree = create(element) })
  trees.push(tree)
  sample()
  return tree
}

function controlled(fx: string, props: KuiTextProps) {
  let motion!: KuiController
  function Scene(props: KuiTextProps) {
    const controller = useKui(fx)
    useLayoutEffect(() => { motion = controller }, [controller])
    return <Kui.Text {...props} motion={controller} testID="label" />
  }
  const tree = mount(<Scene {...props} />)
  return {
    tree,
    control: (fn: (motion: KuiController) => void) => { act(() => fn(motion)); sample() },
    update: (props: KuiTextProps) => { act(() => tree.update(<Scene {...props} />)); sample() },
  }
}

const label = (tree: ReactTestRenderer) => tree.root.findAllByType(Text).find(({ props }) => props.testID === 'label')!
const ink = (tree: ReactTestRenderer) => label(tree).props.children

it('[preset typewriter] types whole graphemes, ignores queued frames from replaced content, and replays the replacement', () => {
  const view = controlled('typewriter step:100ms', { children: 'A👩🏽‍💻' })
  const complete = jest.fn()
  view.control((motion) => { motion.onComplete(complete); motion.play() })
  expect(ink(view.tree)).toBe('')
  frame(100)
  expect(ink(view.tree)).toBe('A')
  frame(50)
  expect(ink(view.tree)).toBe('A')
  frame(50)
  expect(ink(view.tree)).toBe('A👩🏽‍💻')
  expect(complete).toHaveBeenCalledTimes(1)
  view.control((motion) => motion.restart())
  frame(100)
  defer = true
  frame(50)
  view.update({ children: 'OK' })
  expect(label(view.tree).props).toMatchObject({ children: 'OK', accessibilityLabel: 'OK' })
  act(() => pending.splice(0).forEach((deliver) => deliver()))
  expect(ink(view.tree)).toBe('OK')
  defer = false
  frame(25)
  expect(ink(view.tree)).toBe('OK')
  view.control((motion) => motion.restart())
  frame(100)
  expect(ink(view.tree)).toBe('O')
  frame(100)
  expect(ink(view.tree)).toBe('OK')
  expect(complete).toHaveBeenCalledTimes(2)
})

it('retimes a naturally paced typewriter for the following step and supports exact paused seeks', () => {
  const view = controlled('typewriter rhythm:natural step:100ms delay:50ms, rotate-in 100ms linear at:after', { children: 'A!' })
  view.control((motion) => motion.seek(0.1))
  expect(ink(view.tree)).toBe('A!')
  view.control((motion) => {
    motion.seek(0.5)
    expect(motion.elapsed.value).toBe(162)
  })
  expect(ink(view.tree)).toBe('A')
  view.control((motion) => motion.seek(1))
  expect(ink(view.tree)).toBe('A!')
  view.control((motion) => motion.cancel())
  expect(ink(view.tree)).toBe('A!')
})

it('replays replacement at time zero and settles transient text when reduced motion is enabled', () => {
  const view = controlled('typewriter 240ms', { children: 'AB' })
  view.control((motion) => motion.play())
  view.update({ children: 'OK' })
  expect(ink(view.tree)).toBe('OK')
  view.control((motion) => motion.restart())
  expect(ink(view.tree)).toBe('')
  frame(120)
  expect(ink(view.tree)).toBe('O')
  defer = true
  frame(32)
  act(() => { reduce(true); pending.splice(0).forEach((deliver) => deliver()) })
  expect(ink(view.tree)).toBe('OK')
  act(() => reduce(false))
  expect(ink(view.tree)).toBe('OK')
  defer = false
  expect(ink(mount(<Kui.Text fx="typewriter" testID="label">{''}</Kui.Text>))).toBe('')
})

it.each([
  // Mulberry32 seeds 0 and 1, with a draw only for each unresolved glyph.
  ['scramble', 'GA', 'AQ'],
  ['decode', '00', 'A1'],
  ['glitch', '_!', 'A='],
])('[preset %s] paints a pinned frame and resolves to the original string', (effect, noisy, intermediate) => {
  const view = controlled(`${effect} step:100ms revealEvery:1`, { children: 'AB', accessibilityLabel: 'Read me', accessible: false })
  view.control((motion) => motion.play())
  expect(ink(view.tree)).toBe(noisy)
  frame(100)
  expect(ink(view.tree)).toBe(intermediate)
  frame(100)
  view.control((motion) => motion.restart())
  frame(100)
  expect(ink(view.tree)).toBe(intermediate)
  frame(100)
  expect(label(view.tree).props).toMatchObject({ children: 'AB', accessibilityLabel: 'Read me', accessible: false })
})

it('uses the registry’s 700ms default and honors an authored scramble duration', () => {
  for (const [fx, end] of [['scramble', 700], ['scramble 320ms step:500ms', 320]] as const) {
    const view = controlled(fx, { children: 'AB' })
    view.control((motion) => { motion.seek(1); expect(motion.elapsed.value).toBe(end) })
    expect(ink(view.tree)).toBe('AB')
  }
})

it('[preset typewriter-loop] erases and cycles words, including the scatter erase and wrap', () => {
  const bounds = visibility()
  const loop = mount(<Kui.Text fx="typewriter-loop step:100ms" testID="label">AB</Kui.Text>)
  bounds.flush()
  frame(200)
  expect(ink(loop)).toBe('AB')
  frame(100)
  expect(ink(loop)).toBe('A')
  frame(100)
  expect(ink(loop)).toBe('')
  const scatter = mount(<Kui.Text fx="typewriter words:A|B step:100ms interval:200ms erase:scatter" testID="label">Label</Kui.Text>)
  bounds.flush()
  frame(100)
  expect(ink(scatter)).toBe('A')
  frame(300)
  expect(ink(scatter)).toMatch(/^[^a-z0-9\s]$/i)
  frame(400)
  expect(ink(scatter)).toBe('')
  frame(100)
  expect(ink(scatter)).toBe('B')
  frame(800)
  expect(ink(scatter)).toBe('A')
})

it('holds text through background and resume without a burst, including a queued delivery', () => {
  const view = controlled('typewriter step:100ms', { children: 'ABCD' })
  view.control((motion) => motion.play())
  frame(100)
  expect(ink(view.tree)).toBe('A')
  paints.mockClear()
  defer = true
  frame(100)
  act(() => { app('background'); pending.splice(0).forEach((deliver) => deliver()) })
  frame(10000)
  expect(ink(view.tree)).toBe('A')
  expect(paints).toHaveBeenCalledTimes(1)
  defer = false
  act(() => app('active'))
  frame(100)
  expect(ink(view.tree)).toBe('ABC')
  expect(paints).toHaveBeenCalledTimes(2)
})

it('[preset word-cycler] swaps words with fade and scramble while exposing only the original spoken value', () => {
  const bounds = visibility()
  const fade = mount(<Kui.Text fx="word-cycler words:One|Two interval:500ms" testID="label" style={{ opacity: 0.8 }}>Changing word</Kui.Text>)
  const scramble = mount(<Kui.Text fx="word-cycler words:AB|CD swap:scramble from:end interval:500ms step:100ms" testID="label">Changing word</Kui.Text>)
  bounds.flush()
  sample()
  expect(ink(fade)).toBe('One')
  expect(ink(scramble)).toBe('AB')
  frame(600)
  expect(ink(fade)).toBe('One')
  expect(StyleSheet.flatten(label(fade).props.style).opacity).toBeCloseTo(0.2667, 3)
  expect(ink(scramble)).toMatch(/^A[^a-z0-9\s]$/i)
  frame(200)
  expect(ink(scramble)).toMatch(/^[^a-z0-9\s]{2}$/i)
  frame(100)
  expect(ink(scramble)).toMatch(/^[^a-z0-9\s]D$/i)
  frame(100)
  expect(ink(scramble)).toBe('CD')
  expect(ink(fade)).toBe('Two')
  frame(150)
  expect(ink(fade)).toBe('One')
  expect(fade.root.findAll((node) => typeof node.type === 'string' && node.props.accessibilityLabel)
    .map(({ props }) => props.accessibilityLabel)).toEqual(['Changing word'])
})

it('uses B04 cadence to advance one word at a time after first activation', () => {
  jest.useFakeTimers({ doNotFake: ['requestAnimationFrame', 'cancelAnimationFrame'] })
  const raf: Parameters<typeof globalThis.requestAnimationFrame>[0][] = []
  jest.spyOn(globalThis, 'requestAnimationFrame').mockImplementation((read) => raf.push(read))
  jest.spyOn(Dimensions, 'get').mockReturnValue({ width: 100, height: 100, scale: 1, fontScale: 1 })
  const measure = (View as unknown as { prototype: Measurable }).prototype
  jest.spyOn(measure, 'measureInWindow').mockImplementation((read) => read(0, 0, 20, 20))
  const tree = mount(<Kui.Text fx="word-cycler words:One|Two|Three interval:500ms on:manual every:2s" testID="label">Label</Kui.Text>)
  act(() => raf.splice(0).forEach((read) => read(0)))
  expect(ink(tree)).toBe('Label')
  act(() => jest.advanceTimersByTime(2000))
  frame(1000)
  expect(ink(tree)).toBe('One')
  act(() => jest.advanceTimersByTime(2000))
  frame(150)
  expect(StyleSheet.flatten(label(tree).props.style).opacity).toBe(0)
  frame(150)
  expect(ink(tree)).toBe('Two')
  act(() => jest.advanceTimersByTime(2000))
  frame(300)
  expect(ink(tree)).toBe('Three')
})

it('keeps authored text for reduced motion, missing words, and unsupported text surfaces', () => {
  answerOs(true)
  const warn = jest.fn()
  const tree = mount(<Kui.Provider reporter={{ warn }}>
    <Kui.Text fx="typewriter" testID="label">Authored</Kui.Text>
    <Kui.Text fx="word-cycler">No words</Kui.Text>
    <Kui.Text fx="typewriter"><Text>Nested</Text></Kui.Text>
    <Kui.Text fx="typewriter timeline:scroll">Scroll</Kui.Text>
    <Kui.Text fx="scramble">{''}</Kui.Text>
    <Kui fx="decode" />
  </Kui.Provider>)
  expect(ink(tree)).toBe('Authored')
  expect(warn.mock.calls).toEqual([
    ['"word-cycler": word-cycler requires words:'],
    ['"typewriter": text playback requires string children'],
    ['"typewriter": timeline:scroll has no native driver'],
    ['"decode": no renderer for the "view" host'],
  ])
  const descriptor = Object.getOwnPropertyDescriptor(Intl, 'Segmenter')!
  Object.defineProperty(Intl, 'Segmenter', { ...descriptor, value: undefined })
  try {
    const fallback = mount(<Kui.Provider reporter={{ warn }}><Kui.Text fx="scramble" testID="label">Fallback</Kui.Text></Kui.Provider>)
    expect(ink(fallback)).toBe('Fallback')
    expect(warn).toHaveBeenLastCalledWith('"scramble": text playback requires Intl.Segmenter')
  } finally {
    Object.defineProperty(Intl, 'Segmenter', descriptor)
  }
})

function visibility() {
  const raf: Parameters<typeof globalThis.requestAnimationFrame>[0][] = []
  jest.spyOn(globalThis, 'requestAnimationFrame').mockImplementation((read) => raf.push(read))
  jest.spyOn(Dimensions, 'get').mockReturnValue({ width: 100, height: 100, scale: 1, fontScale: 1 })
  let y = 0
  type MeasuredNode = Measurable & { props: { testID?: string } }
  const view = (View as unknown as { prototype: MeasuredNode }).prototype
  const scroll = (ScrollView as unknown as { prototype: MeasuredNode }).prototype
  function measure(this: MeasuredNode, read: Parameters<Measurable['measureInWindow']>[0]) {
    if (this.props.testID === 'viewport') read(0, 0, 100, 50)
    else read(0, y, 20, 20)
  }
  jest.spyOn(view, 'measureInWindow').mockImplementation(measure)
  jest.spyOn(scroll, 'measureInWindow').mockImplementation(measure)
  return {
    move: (at: number) => { y = at },
    flush: () => act(() => raf.splice(0).forEach((read) => read(0))),
  }
}

it('lets the 500ms scramble settle before a 1s cadence tick can advance it again', () => {
  jest.useFakeTimers({ doNotFake: ['requestAnimationFrame', 'cancelAnimationFrame'] })
  const bounds = visibility()
  const warn = jest.fn()
  const tree = mount(<Kui.Provider reporter={{ warn }}>
    <Kui.Text fx="word-cycler words:ALPHA|BRAVO|CHARLIE swap:scramble step:500ms every:1s" testID="label">Label</Kui.Text>
  </Kui.Provider>)
  expect(warn).toHaveBeenCalledWith('every: minimum is 2s; clamped to 2s')
  bounds.flush()
  const tick = () => act(() => jest.advanceTimersByTime(2000))
  frame(2000)
  tick()
  frame(500)
  expect(ink(tree)).not.toBe('ALPHA')
  frame(1500)
  tick()
  frame(2000)
  tick()
  frame(1500)
  expect(ink(tree)).toBe('BRAVO')
  frame(500)
  expect(ink(tree)).toBe('BRAVO')
  tick()
  frame(500)
  expect(ink(tree)).not.toBe('BRAVO')
})

it('stops automatic typewriter deliveries outside its scroll viewport and resumes the same phase', () => {
  const bounds = visibility()
  const tree = mount(<Kui.ScrollView testID="viewport"><Kui.Text fx="typewriter-loop step:100ms" testID="label">ABCD</Kui.Text></Kui.ScrollView>)
  bounds.flush()
  frame(100)
  expect(ink(tree)).toBe('A')
  const scrollTo = (y: number) => {
    bounds.move(y)
    const event = { nativeEvent: { contentOffset: { x: 0, y: Math.abs(y) },
      contentSize: { width: 100, height: 500 }, layoutMeasurement: { width: 100, height: 50 } } }
    act(() => tree.root.findByType(ScrollView).props.onScroll(event))
    bounds.flush()
  }
  paints.mockClear()
  scrollTo(60)
  frame(10000)
  frame(10000)
  expect(paints).not.toHaveBeenCalled()
  expect(ink(tree)).toBe('A')
  scrollTo(0)
  frame(100)
  expect(ink(tree)).toBe('AB')
  expect(paints).toHaveBeenCalledTimes(1)
})

it('discards a queued typewriter delivery during a pause scope and resumes from the held time', () => {
  const bounds = visibility()
  const tree = mount(<Kui.ScrollView testID="viewport"><Kui fx="pause-scope">
    <Kui.Text fx="typewriter-loop step:100ms" testID="label">ABCD</Kui.Text>
  </Kui></Kui.ScrollView>)
  bounds.flush()
  const toggle = () => act(() => tree.root.findAll(({ props }) =>
    props.accessibilityRole === 'togglebutton' && typeof props.onPress === 'function')[0]!.props.onPress())
  frame(100)
  expect(ink(tree)).toBe('A')
  defer = true
  frame(100)
  expect(pending).toHaveLength(1)
  toggle()
  act(() => pending.splice(0).forEach((deliver) => deliver()))
  expect(ink(tree)).toBe('A')
  paints.mockClear()
  frame(1000)
  expect(paints).not.toHaveBeenCalled()
  defer = false
  toggle()
  frame(100)
  expect(ink(tree)).toBe('ABC')
})

it('resets a cadence-driven word to the first value when the caller restarts', () => {
  jest.useFakeTimers({ doNotFake: ['requestAnimationFrame', 'cancelAnimationFrame'] })
  const bounds = visibility()
  const view = controlled('word-cycler words:One|Two every:2s', { children: 'Label' })
  bounds.flush()
  view.control((motion) => motion.play())
  frame(2000)
  act(() => jest.advanceTimersByTime(2000))
  frame(300)
  expect(ink(view.tree)).toBe('Two')
  view.control((motion) => motion.restart())
  expect(ink(view.tree)).toBe('One')
})
