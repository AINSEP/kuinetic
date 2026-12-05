import { Button, Text, View } from 'react-native'
import type { PanGesture } from 'react-native-gesture-handler'
import { createGestureController, getByGestureTestId } from 'react-native-gesture-handler/jest-utils'
import * as reanimated from 'react-native-reanimated'
import { act, create } from 'react-test-renderer'
import type { ReactTestRenderer } from 'react-test-renderer'
import * as worklets from 'react-native-worklets'
import { Kui, useKui } from '../../src/native/index'
import type { KuiController } from '../../src/native/index'
import { projectPlane } from '../../src/native/projection'

jest.mock('react-native-reanimated', () => {
  const { useRef } = jest.requireActual('react')
  return { __esModule: true, ...jest.requireActual('react-native-reanimated'),
    useFrameCallback: () => useRef({ setActive() {} }).current }
})

const keys = ['a', 'b', 'c', 'd']
const keyExtractor = (key: string) => key
const warn = jest.fn()
const reporter = { warn }
const { getAnimatedStyle } = reanimated as unknown as {
  getAnimatedStyle(component: object): { opacity: number; zIndex: number; transform: [{ matrix: number[] }] }
}
let motion: KuiController
let tree: ReactTestRenderer

function Deck({ fx }: Readonly<{ fx: string }>) {
  motion = useKui(fx)
  return <Kui.Carousel motion={motion} testID="spatial" data={keys} keyExtractor={keyExtractor}
    renderItem={({ item }) => <Text>{item}</Text>} />
}

function render(fx: string) {
  act(() => { tree = create(<Kui.Provider reporter={reporter}><Deck fx={fx} /></Kui.Provider>) })
}

function card(key: string) {
  return tree.root.findAllByType(View).find((view) => view.props.jestAnimatedProps && view.props.onLayout &&
    view.findAllByType(Text).some((label) => label.props.children === key))!
}

const paint = (key: string) => getAnimatedStyle(card(key))
const matrix = (key: string) => paint(key).transform[0].matrix
const touch = (key: string) => card(key).props.jestAnimatedProps.value.pointerEvents
const layout = (width: number, height: number) => ({ nativeEvent: { layout: { x: 0, y: 0, width, height } } })
const viewport = () => tree.root.findAllByType(View).find(({ props }) => typeof props.style?.height === 'number' && props.onLayout)!

function measure(width = 300) {
  act(() => {
    viewport().props.onLayout(layout(width, 0))
    keys.forEach((key) => card(key).props.onLayout(layout(80, 60)))
  })
}

const arrow = (title: string) => tree.root.findAllByType(Button).find(({ props }) => props.title === title)!
const dot = (step: number) => tree.root.findAll(({ props }) =>
  props.accessibilityLabel === `Go to slide ${step} of 4` && typeof props.onPress === 'function')[0]!
const seek = (progress: number) => act(() => { motion.pause(); motion.seek(progress) })

function swipe(velocityX: number, velocityY: number) {
  const pan = createGestureController(getByGestureTestId('spatial-swipe') as PanGesture)
  act(() => { pan.begin(); pan.activate(); pan.end({ velocityX, velocityY }) })
}

beforeEach(() => {
  warn.mockClear()
  jest.spyOn(worklets, 'scheduleOnUI').mockImplementation((fn: (...args: unknown[]) => void, ...args: unknown[]) => fn(...args))
  jest.spyOn(worklets, 'scheduleOnRN').mockImplementation((fn: (...args: unknown[]) => void, ...args: unknown[]) => fn(...args))
})

afterEach(() => {
  act(() => tree?.unmount())
  jest.restoreAllMocks()
})

it.each([
  ['carousel-3d', 30, 15, 1],
  ['carousel-3d-inside', -30, -15, 3],
])('projects %s and maps the same right swipe according to the visible curve', (name, z, x, selected) => {
  render(`${name} 400ms ease:linear arc:120deg tilt:0deg facing:camera radius:30px controls:auto`)
  measure()
  expect(matrix('a')[14]).toBe(z)
  expect(matrix('b')[12]).toBeCloseTo(x)
  expect(matrix('b')[0]).toBe(1)
  expect(keys.map(touch)).toEqual(['auto', 'auto', 'auto', 'none'])
  act(() => dot(2).props.onPress())
  seek(1)
  swipe(500, 0)
  expect(dot(selected).props.accessibilityState.selected).toBe(true)
  expect(warn).not.toHaveBeenCalled()
})

it('[preset carousel-3d-inside] stops at both ends and traverses a finite arc without wrapping through a shorter path', () => {
  render('carousel-3d-inside 400ms ease:linear radius:30px controls:auto')
  measure()
  expect(arrow('Previous').props.disabled).toBe(true)
  swipe(-500, 0)
  expect(dot(1).props.accessibilityState.selected).toBe(true)
  act(() => dot(4).props.onPress())
  seek(.5)
  // Four places over 120°, so a three-place move puts a at -45° halfway through.
  expect(matrix('a')[12]).toBeCloseTo(21.21320344)
  expect(matrix('a')[14]).toBeCloseTo(-21.21320344)
  seek(1)
  expect(touch('a')).toBe('none')
  expect(touch('d')).toBe('auto')
  expect(arrow('Next').props.disabled).toBe(true)
  swipe(500, 0)
  expect(dot(4).props.accessibilityState.selected).toBe(true)
  act(() => arrow('Previous').props.onPress())
  seek(1)
  expect(matrix('c')[14]).toBe(-30)
})

it('rolls an x-axis drum down with a vertical swipe and derives radius from height', () => {
  render('carousel-3d 400ms ease:linear axis:x tilt:0deg controls:auto')
  measure()
  // For four cards, r = (60 + 24) / (2 tan 45°) = 42. The front plane sits at z=0.
  expect(matrix('a')[14]).toBe(0)
  expect(touch('b')).toBe('none')
  swipe(500, 0)
  expect(dot(1).props.accessibilityState.selected).toBe(true)
  swipe(0, 500)
  seek(.5)
  expect(matrix('b')[5]).toBeCloseTo(.7071067812)
  expect(matrix('b')[13]).toBeCloseTo(-29.69848481)
  expect(matrix('b')[14]).toBeCloseTo(-12.30151519)
  seek(1)
  expect(touch('b')).toBe('auto')
  swipe(0, -500)
  expect(dot(1).props.accessibilityState.selected).toBe(true)
})

it('applies helix rise and keeps the faded seam out of hit testing', () => {
  render('carousel-3d shape:helix arc:160deg rise:20px tilt:0deg facing:camera perspective:1000px')
  measure(500)
  expect(matrix('a')[13]).toBe(-10)
  expect(matrix('a')[14]).toBeCloseTo(142.86882581)
  expect(matrix('b')[13]).toBe(10)
  expect(paint('b').opacity).toBe(1)
  expect(paint('c').opacity).toBe(0)
  expect(touch('c')).toBe('none')
  expect(viewport().props.style.height).toBeGreaterThan(60)
})

it('gives cards distinct latitudes and scales the entire sphere when its measured width changes', () => {
  render('carousel-3d shape:sphere tilt:0deg radius:40px perspective:1000px')
  measure()
  expect(matrix('a')[13]).toBeCloseTo(0)
  expect(matrix('a')[14]).toBe(40)
  // The web latitudes for b and c are arcsin(-.75) and arcsin(.375).
  expect(matrix('b')[13]).toBeCloseTo(30)
  expect(matrix('b')[4]).toBeCloseTo(-.75)
  expect(matrix('c')[13]).toBeCloseTo(-15)
  expect(paint('c').opacity).toBe(1)
  expect(touch('c')).toBe('none')
  act(() => viewport().props.onLayout(layout(100, 0)))
  // The sphere's corner radius is sqrt(40² + 40² + 30²) = sqrt(4100).
  expect(matrix('a')[0]).toBeCloseTo(.7792663842)
  expect(viewport().props.style.height).toBeCloseTo(100)
})

it('sizes a sphere from the area of the measured cards by default', () => {
  render('carousel-3d shape:sphere tilt:0deg')
  measure()
  expect(matrix('a')[14]).toBeCloseTo(96.276600925)
})

it('culls a sphere plane that crosses the camera and leaves finite pose and layout values', () => {
  render('carousel-3d shape:sphere tilt:0deg radius:100px perspective:60px')
  measure()
  expect(viewport().props.style.height).toBe(60)
  expect(paint('a')).toMatchObject({ opacity: 0, transform: [] })
  expect(touch('a')).toBe('none')
  expect(matrix('c').every(Number.isFinite)).toBe(true)
  expect(projectPlane({ x: Infinity, y: 0, z: 0, pitch: 0, yaw: 0 }, 60, 80, 60)).toBeUndefined()
})

it('projects only the coverflow window and keeps its centre above the tilted neighbours', () => {
  render('carousel-3d shape:coverflow facing:camera perspective:1000px')
  measure()
  expect(matrix('b')[0]).toBeCloseTo(.6156614753)
  expect(matrix('b')[12]).toBeCloseTo(49.6)
  expect(matrix('b')[14]).toBe(-72)
  expect(matrix('d')[12]).toBeCloseTo(-49.6)
  expect(paint('a').zIndex).toBeGreaterThan(paint('b').zIndex)
  expect(keys.map(touch)).toEqual(['auto', 'auto', 'none', 'auto'])
})

it.each(['carousel-3d shape:sphere axis:x', 'carousel-3d-inside shape:helix'])('diagnoses %s', (fx) => {
  render(fx)
  expect(warn).toHaveBeenCalledWith(`${fx.split(' ')[0]}: unsupported combination of shape, axis, plane and facing`)
})
