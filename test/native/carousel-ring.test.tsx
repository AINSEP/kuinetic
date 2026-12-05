import { Button, I18nManager, Platform, Pressable, Text, View } from 'react-native'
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

function Deck({ fx, data }: Readonly<{ fx: string; data: readonly string[] }>) {
  motion = useKui(fx)
  return (
    <Kui.Carousel motion={motion} testID="ring" data={data} keyExtractor={keyExtractor}
      renderItem={({ item }) => <Pressable testID={`tap-${item}`} onPress={() => {}}><Text>{item}</Text></Pressable>} />
  )
}

function render(fx: string, data = keys) {
  const node = <Kui.Provider reporter={reporter}><Deck fx={fx} data={data} /></Kui.Provider>
  act(() => {
    if (tree) tree.update(node)
    else tree = create(node)
  })
}

function card(key: string) {
  return tree.root.findAllByType(View).find((view) => view.props.jestAnimatedProps && view.props.onLayout &&
    view.findAllByType(Text).some((label) => label.props.children === key))!
}

const paint = (key: string) => getAnimatedStyle(card(key))
const matrix = (key: string) => paint(key).transform[0].matrix
const touch = (key: string) => card(key).props.jestAnimatedProps.value.pointerEvents
const layout = (width: number, height: number) => ({ nativeEvent: { layout: { x: 0, y: 0, width, height } } })

function projectedX(key: string, x: number) {
  const m = matrix(key)
  return (m[0]! * x + m[12]!) / (m[3]! * x + m[15]!)
}

function viewport() {
  return tree.root.findAllByType(View).find(({ props }) => typeof props.style?.height === 'number' && props.onLayout)!
}

function measure(width: number, height = 60) {
  act(() => {
    viewport().props.onLayout(layout(width, 0))
    keys.forEach((key) => card(key).props.onLayout(layout(80, height)))
  })
}

function seek(progress: number) {
  act(() => { motion.pause(); motion.seek(progress) })
}

beforeEach(() => {
  warn.mockClear()
  jest.spyOn(worklets, 'scheduleOnUI').mockImplementation((fn: (...args: unknown[]) => void, ...args: unknown[]) => fn(...args))
  jest.spyOn(worklets, 'scheduleOnRN').mockImplementation((fn: (...args: unknown[]) => void, ...args: unknown[]) => fn(...args))
})

afterEach(() => {
  act(() => tree?.unmount())
  tree = undefined as unknown as ReactTestRenderer
  jest.restoreAllMocks()
})

it('spaces four faces a quarter turn apart and orders the planes at a fixed point in their overlap', () => {
  render('carousel-3d 400ms ease:linear tilt:0deg radius:30px perspective:1000px controls:auto')
  measure(300)
  expect(matrix('a')[14]).toBe(30)
  expect(matrix('a')[15]).toBe(0.97)
  // The two neighbours are exactly edge-on. The fourth plane faces away.
  expect(keys.map((key) => paint(key).opacity)).toEqual([1, 0, 0, 0])
  expect(keys.map(touch)).toEqual(['auto', 'none', 'none', 'none'])

  act(() => tree.root.findAllByType(Button).find(({ props }) => props.title === 'Next')!.props.onPress())
  for (const [progress, front, back] of [[0.49, 'a', 'b'], [0.51, 'b', 'a']] as const) {
    seek(progress)
    for (const key of [front, back]) {
      expect(touch(key)).toBe('auto')
      // At centre height the projected left and right edges straddle the fixed point x = 0.
      expect(projectedX(key, -40)).toBeLessThan(0)
      expect(projectedX(key, 40)).toBeGreaterThan(0)
    }
    expect(paint(front).zIndex).toBeGreaterThan(paint(back).zIndex)
  }
  seek(0.5)
  // Both centres are at depth 30 / sqrt(2), with equal width and opposite yaw.
  expect(matrix('a')[0]).toBeCloseTo(0.7071067812)
  expect(matrix('b')[2]).toBeCloseTo(-0.7071067812)
  expect(matrix('a')[12]).toBeCloseTo(-21.21320344)
  expect(matrix('b')[12]).toBeCloseTo(21.21320344)
  expect(projectedX('a', 40)).toBeGreaterThan(0)
  expect(projectedX('b', -40)).toBeLessThan(0)
  expect(paint('b').zIndex).toBeGreaterThan(paint('a').zIndex)
  seek(1)
  expect(keys.map(touch)).toEqual(['none', 'auto', 'none', 'none'])
})

it('culls the 30-point radial plane at the finite camera silhouette', () => {
  render('carousel-3d 400ms ease:linear tilt:0deg radius:30px perspective:1000px controls:auto')
  measure(300)
  act(() => tree.root.findAllByType(Button).find(({ props }) => props.title === 'Next')!.props.onPress())
  // The signed distance is 1000 cos(theta) - 30. It changes sign at about 88.28°.
  seek(1 - 88 / 90)
  expect(paint('b').opacity).toBe(1)
  expect(touch('b')).toBe('auto')
  seek(1 - 89 / 90)
  expect(paint('b').opacity).toBe(0)
  expect(touch('b')).toBe('none')
})

it('uses a flat crossfade and a single touch target for Android ring navigation', () => {
  jest.replaceProperty(Platform, 'OS', 'android')
  render('carousel-3d 400ms ease:linear tilt:0deg radius:30px perspective:1000px controls:auto')
  act(() => tree.root.findAllByType(Button).find(({ props }) => props.title === 'Next')!.props.onPress())
  seek(0.5)
  const flat = tree.root.findAllByType(View).filter(({ props }) => props.accessibilityElementsHidden !== undefined)
  expect(flat.map((node) => getAnimatedStyle(node).opacity)).toEqual([0.5, 0.5, 0, 0])
  expect(flat.map((node) => getAnimatedStyle(node).transform)).toEqual(Array.from({ length: 4 }, () => [{ translateX: '0%' }]))
  expect(flat.map(({ props }) => props.pointerEvents)).toEqual(['none', 'auto', 'none', 'none'])
})

it.each([
  ['carousel-3d', -0.2079116908, 0.96821020298],
  ['carousel-3d-high', -0.5, 0.9624722325],
  ['carousel-3d-low', 0.3090169944, 0.97252503397],
])('[preset %s] uses the web tilt and perspective defaults for', (fx, sinTilt, w) => {
  render(fx)
  measure(300)
  // Default radius is (80 + 24) / 2 = 52 for a four-card ring.
  expect(matrix('a')[6]).toBeCloseTo(sinTilt, 9)
  expect(matrix('a')[15]).toBeCloseTo(w, 8)
  expect(warn).not.toHaveBeenCalled()
})

it('keeps camera-facing planes upright and fits their radius again when the viewport shrinks', () => {
  render('carousel-3d tilt:0deg facing:camera radius:60px perspective:1000px')
  measure(300)
  expect(matrix('a')[14]).toBe(60)
  expect(viewport().props.style.height).toBeCloseTo(63.82978723)
  act(() => viewport().props.onLayout(layout(140, 64)))
  // For half-width 40 in a viewport of 140, r * sqrt(1 + .07²) <= 30.
  expect(matrix('a')[14]).toBe(29.92)
  expect(viewport().props.style.height).toBeCloseTo(61.85056903)
})

it('advances with the existing mirrored swipe and keeps a single card centred', () => {
  const constants = I18nManager.getConstants()
  jest.spyOn(I18nManager, 'getConstants').mockReturnValue({ ...constants, isRTL: true })
  render('carousel-3d 400ms ease:linear tilt:0deg radius:30px')
  measure(300)
  const pan = createGestureController(getByGestureTestId('ring-swipe') as PanGesture)
  act(() => { pan.begin(); pan.activate(); pan.end({ velocityX: 500 }) })
  seek(0.5)
  expect(matrix('a')[12]).toBeCloseTo(21.21320344)
  expect(matrix('b')[12]).toBeCloseTo(-21.21320344)
  seek(1)
  expect(touch('b')).toBe('auto')
  render('carousel-3d tilt:0deg radius:30px', ['b'])
  expect(matrix('b')[14]).toBe(0)
})

it.each(['plane:screen', 'facing:inward'])('diagnoses the unsupported ring variant %s', (option) => {
  render(`carousel-3d ${option}`)
  expect(warn).toHaveBeenCalledWith('carousel-3d: unsupported combination of shape, axis, plane and facing')
})

it('culls a face whose corner reaches the camera and keeps the viewport finite', () => {
  expect(projectPlane({ x: 0, y: 0, z: 0, pitch: 0, yaw: Math.PI / 6 }, 20, 80, 60)).toBeUndefined()
  render('carousel-3d-high perspective:10px')
  measure(300)
  expect(viewport().props.style.height).toBe(60)
  expect(paint('a')).toMatchObject({ opacity: 0, transform: [] })
  expect(touch('a')).toBe('none')
})
