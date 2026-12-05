import type { ReactElement } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { Circle, Path } from 'react-native-svg'
import { act, create } from 'react-test-renderer'
import type { ReactTestRenderer } from 'react-test-renderer'
import * as worklets from 'react-native-worklets'
import { Kui, useKui } from '../../src/native/index'
import type { KuiController } from '../../src/native/index'
import { answerOs } from './os'

type Tick = (info: { timeSincePreviousFrame: number }) => void
const mockFrames = new Set<Tick>()
jest.mock('react-native-reanimated', () => {
  const { useRef } = jest.requireActual('react')
  return {
    __esModule: true, ...jest.requireActual('react-native-reanimated'),
    useFrameCallback: (tick: Tick) => {
      const current = useRef(tick)
      current.current = tick
      return useRef({ setActive(active: boolean) {
        mockFrames.delete(current.current)
        if (active) mockFrames.add(current.current)
      } }).current
    },
  }
})

const point = (x?: number, y?: number) => ({
  nativeEvent: { locationX: x, locationY: y, pageX: x, pageY: y },
})
const pressTarget = (tree: ReactTestRenderer) => tree.root.findAll((node) =>
  node.type !== Kui.Pressable && typeof node.props.onPressIn === 'function')[0]!

const trees = new Set<ReactTestRenderer>()
type Measure = { measure: (read: (...bounds: number[]) => void) => void }
const prototype = (View as unknown as { prototype: Measure }).prototype

beforeEach(() => {
  jest.spyOn(prototype, 'measure').mockImplementation((read) => read(0, 0, 100, 80, 0, 0))
  jest.spyOn(worklets, 'scheduleOnUI').mockImplementation((fn: (...args: unknown[]) => void, ...args: unknown[]) => fn(...args))
  jest.spyOn(worklets, 'scheduleOnRN').mockImplementation((fn: (...args: unknown[]) => void, ...args: unknown[]) => fn(...args))
})
afterEach(() => {
  act(() => trees.forEach((tree) => tree.unmount()))
  trees.clear()
  mockFrames.clear()
  jest.restoreAllMocks()
})

function render(node: ReactElement) {
  let tree!: ReactTestRenderer
  act(() => { tree = create(node) })
  trees.add(tree)
  return tree
}

const pressable = (tree: ReactTestRenderer) => pressTarget(tree).props
const advance = (ms: number) => act(() => [...mockFrames].forEach((tick) => tick({ timeSincePreviousFrame: ms })))
const ripple = (tree: ReactTestRenderer) => tree.root.findByType(Circle).props.jestAnimatedProps.value
const pieces = (tree: ReactTestRenderer) => tree.root.findAllByType(View)
  .filter(({ props }) => props.jestAnimatedStyle?.value?.left !== undefined)
const colors = (tree: ReactTestRenderer) => tree.root.findAllByType(View)
  .map(({ props }) => StyleSheet.flatten(props.style)?.backgroundColor).filter(Boolean)
function measure(tree: ReactTestRenderer, width: number, height: number) {
  const layer = tree.root.findAllByType(View).find(({ props }) =>
    props.pointerEvents === 'none' && props.onLayout && StyleSheet.flatten(props.style)?.position === 'absolute')!
  act(() => layer.props.onLayout({ nativeEvent: { layout: { width, height } } }))
}

it('paints a pointer ripple at the tap, then fades, and falls back to the measured center for activation without coordinates', () => {
  const onPressIn = jest.fn()
  const onPress = jest.fn()
  const tree = render(<Kui.Pressable fx="ripple 500ms linear origin:pointer strength:40% color:#f00"
    onPress={onPress} onPressIn={onPressIn} />)
  measure(tree, 100, 80)
  expect(ripple(tree)).toMatchObject({ cx: 50, cy: 40, opacity: 0 })
  act(() => { pressable(tree).onPressIn(point(12, 24)); pressable(tree).onPressOut(point(12, 24)) })
  expect(onPressIn).toHaveBeenCalledTimes(1)
  expect(ripple(tree).opacity).toBe(0)
  act(() => pressable(tree).onPress(point(12, 24)))
  advance(40)
  expect(ripple(tree)).toMatchObject({ cx: 12, cy: 24, opacity: 0.4 })
  expect(ripple(tree).r).toBeCloseTo(3.024)
  expect(tree.root.findByType(Circle).props.fill).toBe('#f00')
  expect(onPress).toHaveBeenCalledTimes(1)
  advance(460)
  expect(ripple(tree).opacity).toBe(0)
  act(() => pressable(tree).onPress(point()))
  advance(40)
  expect(ripple(tree)).toMatchObject({ cx: 50, cy: 40, opacity: 0.4 })
})

it('honours explicit press-in and center activation', () => {
  const tree = render(<Kui.Pressable fx="ripple 500ms linear on:press" />)
  measure(tree, 120, 40)
  act(() => pressable(tree).onPressIn(point(12, 24)))
  advance(40)
  expect(ripple(tree)).toMatchObject({ cx: 60, cy: 20, opacity: 0.6 })
  act(() => pressable(tree).onPress(point(12, 24)))
  advance(230)
  expect(ripple(tree).opacity).toBeCloseTo(0.3)
})

it('reuses a bounded confetti pool after repeated taps, supports cancel and clears frame work on detach', () => {
  let motion!: KuiController
  function Scene() {
    motion = useKui('confetti-burst 1000ms linear origin:pointer pieces:7 size:8px fan:0 color1:#f00')
    return <Kui.Pressable motion={motion} />
  }
  const tree = render(<Scene />)
  const pool = pieces(tree)
  expect(pool).toHaveLength(7)
  expect(colors(tree).filter((color) => color === '#f00')).toHaveLength(2)
  for (let i = 0; i < 25; i += 1) act(() => pressable(tree).onPress(point(12, 24)))
  advance(400)
  expect(pieces(tree)).toEqual(pool)
  expect(pool[0]!.props.jestAnimatedStyle.value).toMatchObject({
    left: 8, top: 20, opacity: 1, transform: [{ translateX: 0 }, { translateY: expect.any(Number) }, { rotate: expect.any(String) }],
  })
  act(() => motion.cancel())
  expect(pool[0]!.props.jestAnimatedStyle.value.opacity).toBe(0)
  act(() => pressable(tree).onPress(point(1, 2)))
  expect(mockFrames.size).toBeGreaterThan(0)
  act(() => tree.unmount())
  trees.delete(tree)
  expect(mockFrames.size).toBe(0)
})

it('paints five hearts and five default confetti pieces with a safe size for unsupported native units', () => {
  const hearts = render(<Kui.Pressable fx="heart-burst 1000ms linear" />)
  expect(hearts.root.findAllByType(Path)).toHaveLength(5)
  const confetti = render(<Kui fx="confetti-burst size:2em" />)
  expect(pieces(confetti)).toHaveLength(5)
  expect(StyleSheet.flatten(pieces(confetti)[0]!.props.style).width).toBe(6)
  const percent = render(<Kui fx="confetti-burst size:10%" />)
  expect(StyleSheet.flatten(pieces(percent)[0]!.props.style).width).toBe(6)
  const max = render(<Kui fx="confetti-burst pieces:96" />)
  expect(pieces(max)).toHaveLength(96)
})

it('suppresses burst particles when the OS requests reduced motion', () => {
  answerOs(true)
  let motion!: KuiController
  function Scene() {
    motion = useKui('confetti-burst 1000ms linear')
    return <Kui.Pressable motion={motion} />
  }
  const tree = render(<Scene />)
  act(() => { pressable(tree).onPress(point(12, 24)); motion.seek(0.5) })
  expect(pieces(tree).map((node) => node.props.jestAnimatedStyle.value.opacity)).toEqual([0, 0, 0, 0, 0])
})

it('latches a pointer origin in the paint host when an offset label gets the hit', () => {
  const tree = render(<Kui.Pressable fx="ripple 500ms linear on:press origin:pointer">
    <Text style={{ marginLeft: 40 }}>Offset label</Text>
  </Kui.Pressable>)
  measure(tree, 100, 80)
  jest.mocked(prototype.measure).mockImplementation((read) => read(0, 0, 100, 80, 100, 200))
  const labelTap = {
    nativeEvent: { locationX: 12, locationY: 24, pageX: 152, pageY: 224, target: 42 },
  }
  act(() => pressable(tree).onPressIn(labelTap))
  advance(40)
  expect(ripple(tree)).toMatchObject({ cx: 52, cy: 24, opacity: 0.6 })
  const release = { ...labelTap, nativeEvent: { ...labelTap.nativeEvent, pageX: 164, locationX: 24 } }
  act(() => { pressable(tree).onPressOut(release); pressable(tree).onPress(release) })
  expect(ripple(tree)).toMatchObject({ cx: 52, cy: 24 })
})

it('ignores a superseded host measurement instead of moving the newer burst', () => {
  const tree = render(<Kui.Pressable fx="ripple 500ms linear origin:pointer" />)
  let first!: (...bounds: number[]) => void
  jest.mocked(prototype.measure).mockImplementationOnce((read) => { first = read })
  act(() => pressable(tree).onPress(point(12, 24)))
  act(() => pressable(tree).onPress(point(32, 44)))
  advance(40)
  expect(ripple(tree)).toMatchObject({ cx: 32, cy: 44, opacity: 0.6 })
  act(() => first(0, 0, 100, 80, 0, 0))
  expect(ripple(tree)).toMatchObject({ cx: 32, cy: 44, opacity: 0.6 })
})
