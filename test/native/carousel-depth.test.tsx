import { useEffect } from 'react'
import { Button, Pressable, Text, View } from 'react-native'
import * as reanimated from 'react-native-reanimated'
import { act, create } from 'react-test-renderer'
import type { ReactTestRenderer } from 'react-test-renderer'
import * as worklets from 'react-native-worklets'
import { Kui, useKui } from '../../src/native/index'
import type { Fx, KuiController } from '../../src/native/index'
import { depthCards, depthPosition } from '../../src/native/carousel/stack-orbit'
import { answerOs } from './os'

jest.mock('react-native-reanimated', () => {
  const { useRef } = jest.requireActual('react')
  return { __esModule: true, ...jest.requireActual('react-native-reanimated'),
    useFrameCallback: () => useRef({ setActive() {} }).current }
})

const stackKeys = ['a', 'b', 'c', 'd', 'e', 'f']
const orbitKeys = ['b', 'z', 'c', 'a']
const keyExtractor = (key: string) => key
const mountCard = jest.fn()
const tapCard = jest.fn()
const warn = jest.fn()
const reporter = { warn }
const stackFx = 'carousel-stack 400ms ease:linear controls:auto'
const orbitFx = 'carousel-orbit 400ms ease:linear controls:auto'
const { getAnimatedStyle } = reanimated as unknown as { getAnimatedStyle(component: object): Record<string, unknown> }
let motion: KuiController
let tree: ReactTestRenderer

function Card({ item }: Readonly<{ item: string }>) {
  useEffect(() => { mountCard(item) }, [item])
  return <Pressable onPress={() => tapCard(item)}><Text>{item}</Text></Pressable>
}

function Deck({ fx, data }: Readonly<{ fx: Fx; data: readonly string[] }>) {
  motion = useKui(fx)
  return <Kui.Carousel motion={motion} data={data} keyExtractor={keyExtractor} renderItem={({ item }) => <Card item={item} />} />
}

function render(fx: Fx, data: readonly string[]) {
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

function paint(key: string) {
  return getAnimatedStyle(card(key))
}

function interactions(key: string) {
  return card(key).props.jestAnimatedProps.value
}

const eligible = { pointerEvents: 'auto', accessibilityElementsHidden: false, importantForAccessibility: 'auto' }
const hidden = { pointerEvents: 'none', accessibilityElementsHidden: true, importantForAccessibility: 'no-hide-descendants' }

function button(title: string) {
  act(() => tree.root.findAllByType(Button).find(({ props }) => props.title === title)!.props.onPress())
}

function seek(progress: number) {
  act(() => { motion.pause(); motion.seek(progress) })
}

function viewport() {
  return tree.root.findAllByType(View).find(({ props }) => typeof props.style?.height === 'number' && props.onLayout)!
}

function layout(width: number, height: number) {
  return { nativeEvent: { layout: { x: 0, y: 0, width, height } } }
}

beforeEach(() => {
  mountCard.mockClear()
  tapCard.mockClear()
  warn.mockClear()
  jest.spyOn(worklets, 'scheduleOnUI').mockImplementation((fn: (...args: unknown[]) => void, ...args: unknown[]) => fn(...args))
})

afterEach(() => {
  act(() => tree?.unmount())
  tree = undefined as unknown as ReactTestRenderer
  jest.restoreAllMocks()
})

it('paints the stack in shared place order and culls both ends while preserving keyed children', () => {
  render(stackFx, stackKeys)
  act(() => {
    viewport().props.onLayout(layout(300, 0))
    stackKeys.forEach((key) => card(key).props.onLayout(layout(80, key === 'b' ? 64 : 60)))
    card('a').props.onLayout(layout(80, 60))
  })
  expect(viewport().props.style.height).toBe(172)
  expect(paint('a')).toMatchObject({ opacity: 1, zIndex: 5, transform: [
    { translateX: 0 }, { translateY: 0 }, { scale: 1 }, { rotate: '0deg' },
  ] })
  expect(paint('b')).toMatchObject({ opacity: 0.8, zIndex: 4, transform: [
    { translateX: 48 }, { translateY: -36 }, { scale: 0.92 }, { rotate: '0deg' },
  ] })
  expect(stackKeys.map((key) => interactions(key))).toEqual([eligible, hidden, hidden, hidden, hidden, hidden])
  expect([paint('e').opacity, paint('f').opacity]).toEqual([0, 0])

  button('Next')
  seek(0.25)
  expect(paint('a')).toMatchObject({ opacity: 0.5, zIndex: 5 })
  expect(paint('b')).toMatchObject({ opacity: 0.85, zIndex: 4 })
  expect(interactions('a')).toEqual(eligible)
  seek(0.5)
  expect(paint('a')).toMatchObject({ opacity: 0, zIndex: 6 })
  expect(interactions('a')).toEqual(hidden)
  expect(interactions('b')).toEqual(eligible)
  seek(1)
  button('Next')
  seek(0.5)
  expect(paint('a')).toMatchObject({ opacity: 0, zIndex: 1 })
  expect(paint('c')).toMatchObject({ opacity: 0.9, zIndex: 5 })
  expect(interactions('c')).toEqual(eligible)
  expect(mountCard.mock.calls).toEqual(stackKeys.map((key) => [key]))
})

it('fits flat orbit using the widest card and keeps symmetric ties in key order through a reorder', () => {
  render(orbitFx, orbitKeys)
  act(() => {
    viewport().props.onLayout(layout(180, 0))
    orbitKeys.forEach((key) => card(key).props.onLayout(layout(key === 'c' ? 80 : 60, 60)))
  })
  expect(viewport().props.style.height).toBe(180)
  expect(paint('b')).toMatchObject({ zIndex: 4, transform: [{ rotate: '0deg' }, { translateY: -50 }, { rotate: '0deg' }] })
  expect(paint('z')).toMatchObject({ zIndex: 3, transform: [{ rotate: '90deg' }, { translateY: -50 }, { rotate: '-90deg' }] })
  expect(paint('a')).toMatchObject({ zIndex: 2, transform: [{ rotate: '-90deg' }, { translateY: -50 }, { rotate: '90deg' }] })
  render(orbitFx, ['b', 'a', 'c', 'z'])
  expect([paint('a').zIndex, paint('z').zIndex]).toEqual([2, 3])
  expect(mountCard.mock.calls).toEqual(orbitKeys.map((key) => [key]))
  act(() => viewport().props.onLayout(layout(280, 180)))
  expect(viewport().props.style.height).toBeCloseTo(227.0782105)

  button('Previous')
  seek(0.25)
  expect(paint('b').transform).toEqual([{ rotate: '22.5deg' }, { translateY: expect.closeTo(-73.5391052) }, { rotate: '-22.5deg' }])
  seek(0.75)
  expect(interactions('z')).toEqual(eligible)
  expect(interactions('b')).toEqual(hidden)
  render(orbitFx, ['b'])
  expect(interactions('b')).toEqual(eligible)
  expect(tree.root.findAllByType(Button)).toHaveLength(0)
  render(orbitFx, [])
  expect(viewport().props.style.height).toBe(0)
  render(orbitFx, ['a', 'b'])
  expect(interactions('a')).toEqual(eligible)
  expect(interactions('b')).toEqual(hidden)
})

it('[preset carousel-orbit] keeps the fourth card continuous across the midpoint of a 180° orbit', () => {
  render('carousel-orbit 400ms ease:linear controls:auto arc:180deg radius:40px', ['a', 'b', 'c', 'd'])
  act(() => {
    viewport().props.onLayout(layout(200, 0))
    for (const key of ['a', 'b', 'c', 'd']) card(key).props.onLayout(layout(60, 60))
  })
  button('Next')
  for (const [progress, degrees] of [[0.49, 112.95], [0.51, 112.05]] as const) {
    seek(progress)
    expect(paint('d').opacity).toBe(1)
    const [rotation, translation] = paint('d').transform as [{ rotate: string }, { translateY: number }]
    expect(parseFloat(rotation.rotate)).toBeCloseTo(degrees, 8)
    expect(translation.translateY).toBe(-40)
  }
})

it.each([
  ['1turn', '22.5deg', 'Next', 'b'],
  ['.5turn', '-33.75deg', 'Previous', 'c'],
])('uses the %s orbit route for a dot and continues from an interrupted pose', (arc, angle, action, selected) => {
  render(`carousel-orbit 400ms ease:linear controls:auto facing:inward radius:40px arc:${arc}`, orbitKeys)
  act(() => {
    viewport().props.onLayout(layout(200, 0))
    orbitKeys.forEach((key) => card(key).props.onLayout(layout(60, 60)))
    const dot = tree.root.findAll(({ props }) => props.accessibilityLabel === 'Go to slide 4 of 4' && typeof props.onPress === 'function')[0]!
    dot.props.onPress()
  })
  seek(0.25)
  const pose = [{ rotate: angle }, { translateY: -40 }, { rotate: '180deg' }]
  expect(paint('b').transform).toEqual(pose)
  button(action)
  expect(paint('b').transform).toEqual(pose)
  seek(1)
  expect(interactions(selected)).toEqual(eligible)
})

it('supports the flat pile and swipe leave pose and diagnoses other shapes', () => {
  render('carousel-stack 400ms ease:linear controls:auto pile:flat leave:swipe', stackKeys)
  expect(paint('b')).toMatchObject({ opacity: 1, transform: [
    { translateX: 0 }, { translateY: 0 }, { scale: 1 }, { rotate: '0deg' },
  ] })
  button('Next')
  seek(0.75)
  expect(paint('a')).toMatchObject({ opacity: 0.25, transform: [
    { translateX: -225 }, { translateY: 0 }, { scale: 1 }, { rotate: '-11.25deg' },
  ] })
  expect(interactions('a')).toEqual(hidden)
  seek(1)
  expect(paint('a').opacity).toBe(0)
  render('carousel-stack shape:fan', stackKeys)
  render('carousel-orbit plane:depth', orbitKeys)
  expect(warn.mock.calls).toEqual([
    ['carousel-stack: only shape:depth is supported here'],
    ['carousel-orbit: only a flat ring is supported here'],
  ])
})

it('[preset carousel-stack] crossfades with fixed depth poses, hides a fully transparent frame and preserves mounts', () => {
  answerOs(true)
  render('carousel-stack 400ms ease:linear controls:auto rm:crossfade', stackKeys)
  button('Next')
  seek(0.25)
  expect(paint('a')).toMatchObject({ opacity: 0.5, transform: [{ translateX: 0 }, { translateY: 0 }, { scale: 1 }, { rotate: '0deg' }] })
  seek(0.5)
  expect(stackKeys.map((key) => interactions(key))).toEqual(stackKeys.map(() => hidden))
  seek(0.75)
  expect(paint('b')).toMatchObject({ opacity: 0.5, transform: [{ translateX: 0 }, { translateY: 0 }, { scale: 1 }, { rotate: '0deg' }] })
  expect(interactions('b')).toEqual(eligible)
  expect(mountCard.mock.calls).toEqual(stackKeys.map((key) => [key]))
})

it('keeps the native pose sampler and all reachable shared functions workletized', () => {
  const visited = new Set<unknown>()
  function check(fn: unknown) {
    if (visited.has(fn)) return
    visited.add(fn)
    expect(fn).toHaveProperty('__workletHash', expect.any(Number))
    const { __closure } = fn as { __closure?: Record<string, unknown> }
    for (const value of Object.values(__closure ?? {})) {
      if (typeof value === 'function' && !value.name.startsWith('cov_')) check(value)
    }
  }
  check(depthCards)
  check(depthPosition)
  expect(new Set([...visited].map((fn) => (fn as { name: string }).name))).toEqual(new Set([
    'circularOffset', 'clamp', 'compareDepth', 'coverflowFace', 'deckPose', 'depthCards', 'depthPose', 'depthPosition', 'helixCentre', 'orbitPose', 'orbitStyle',
    'planeBasis', 'projectBasis', 'ringAngle', 'ringFacesCamera', 'ringPose', 'ringStyle', 'ringTilt', 'snapPosition', 'spatialPose',
    'sphereFacesCamera', 'sphereNormal', 'stackFace', 'stackPlace', 'stackPose', 'stackStyle', 'wrapPlace',
  ]))
})
