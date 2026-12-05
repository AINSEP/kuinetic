import { useLayoutEffect } from 'react'
import type { ReactElement } from 'react'
import { Text, View } from 'react-native'
import { act, create } from 'react-test-renderer'
import type { ReactTestRenderer } from 'react-test-renderer'
import * as worklets from 'react-native-worklets'
import { Kui, useKui } from '../../src/native/index'
import type { Fx, KuiController, KuiProps } from '../../src/native/index'
import { compileDeclaration, prepareDeclaration } from '../../src/native/compile/index'
import { normalizeFx } from '../../src/shared/fx'

const mockFrames = new Set<{ read(info: { timeSincePreviousFrame: number }): void; active: boolean }>()
jest.mock('react-native-reanimated', () => {
  const actual = jest.requireActual('react-native-reanimated')
  const { useRef } = jest.requireActual('react')
  return Object.assign({ __esModule: true }, actual, {
    useFrameCallback: (read: (info: object) => void) => {
      const frame = useRef({ read, active: false, setActive(active: boolean) { this.active = active } }).current
      frame.read = read
      mockFrames.add(frame)
      return frame
    },
  })
})

const trees: ReactTestRenderer[] = []
beforeEach(() => {
  mockFrames.clear()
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

const painted = (tree: ReactTestRenderer, id = 'paint') =>
  tree.root.findAll((node) => (node.type === View || node.type === Text) && node.props.testID === id).at(-1)!
const pressable = (tree: ReactTestRenderer) =>
  tree.root.findAll((node) => node.type !== Kui.Pressable && typeof node.props.onPressIn === 'function')[0]!
const compile = (fx: string) => compileDeclaration(normalizeFx(fx))

function controlled(fx: Fx, style?: KuiProps['style']) {
  let controller!: KuiController
  const reporter = { warn: jest.fn() }
  function Scene() {
    const motion = useKui(fx)
    useLayoutEffect(() => { controller = motion }, [motion])
    return <Kui motion={motion} style={style} testID="paint" />
  }
  const tree = mount(<Kui.Provider reporter={reporter}><Scene /></Kui.Provider>)
  return { node: painted(tree), seek: (at: number) => act(() => controller.seek(at)), reporter }
}

it('keeps the opacity start open until binding and paints the same midpoint for all declaration shapes', () => {
  const step = { effect: 'tween', duration: 1000, ease: 'linear', opacity: 1 } as const
  expect(compile('tween 1000ms linear opacity:1').steps[0]!.style.channels[0]!.stops).toEqual([{ at: 1, value: 1 }])
  for (const fx of ['tween 1000ms linear opacity:1', step, [step]]) {
    const view = controlled(fx, { opacity: 0.4 })
    view.seek(0.5)
    expect(view.node).toHaveAnimatedStyle({ opacity: 0.7 })
    expect(view.reporter.warn).not.toHaveBeenCalled()
  }
})

it('ends a tween-from at the host transform and leaves unrelated transform entries in place', () => {
  const view = controlled('tween-from 1000ms linear x:-20 rotate:10', {
    transform: [{ rotate: '30deg' }, { translateX: 20 }, { skewX: '5deg' }],
  })
  view.seek(0.5)
  expect(view.node).toHaveAnimatedStyle({ transform: [{ rotate: '20deg' }, { translateX: 0 }, { skewX: '5deg' }] })
  view.seek(1)
  expect(view.node).toHaveAnimatedStyle({ transform: [{ rotate: '30deg' }, { translateX: 20 }, { skewX: '5deg' }] })
})

it('gives an authored axis precedence over uniform scale and preserves an unclaimed base axis', () => {
  const view = controlled('tween 1000ms linear scale:2 scale-x:3', { transform: [{ scale: 0.5 }] })
  view.seek(1)
  expect(view.node).toHaveAnimatedStyle({ transform: [{ scaleX: 3 }, { scaleY: 2 }] })
  const axis = controlled('tween 1000ms linear scale-y:3', { transform: [{ scale: 1 }] })
  axis.seek(0.5)
  expect(axis.node).toHaveAnimatedStyle({ transform: [{ scaleX: 1 }, { scaleY: 2 }] })
  const opacity = controlled('tween 1000ms linear opacity:0', { transform: [{ scale: 1.5 }] })
  opacity.seek(0.5)
  expect(opacity.node).toHaveAnimatedStyle({ opacity: 0.5, transform: [{ scale: 1.5 }] })
})

it('lands on the middle waypoint, holds a scalar neighbour, and eases each interval independently', () => {
  const view = controlled("tween 1000ms linear x:'0,80,20' y:10 translate-ease:step-end opacity:0")
  view.seek(0.25)
  expect(view.node).toHaveAnimatedStyle({ transform: [{ translateX: 0 }, { translateY: 10 }], opacity: 0.75 })
  view.seek(0.5)
  expect(view.node).toHaveAnimatedStyle({ transform: [{ translateX: 80 }, { translateY: 10 }], opacity: 0.5 })
  view.seek(0.75)
  expect(view.node).toHaveAnimatedStyle({ transform: [{ translateX: 80 }, { translateY: 10 }], opacity: 0.25 })
  view.seek(1)
  expect(view.node).toHaveAnimatedStyle({ transform: [{ translateX: 20 }, { translateY: 10 }], opacity: 0 })
})

it('uses the plain value for a rejected waypoint and accepts up to eight stops', () => {
  const view = controlled("tween 1000ms linear x:'20,bad,100' y:'0,10'")
  view.seek(0.5)
  expect(view.node).toHaveAnimatedStyle({ transform: [{ translateX: 20 }, { translateY: 10 }] })
  expect(view.reporter.warn.mock.calls.flat()).toEqual([
    expect.stringContaining('"y" has 2 waypoints'), expect.stringContaining('parameter "x[2]"'),
  ])
  const eight = controlled("tween 700ms linear x:'0,10,20,30,40,50,60,70'")
  eight.seek(1)
  expect(eight.node).toHaveAnimatedStyle({ transform: [{ translateX: 70 }] })
})

it('falls back to identity for rejected waypoints without a plain value and retains valid intermediate stops', () => {
  const view = controlled("tween 1000ms linear x:'bad,50,bad'")
  expect(view.node).toHaveAnimatedStyle({ transform: [{ translateX: 0 }] })
  view.seek(0.5)
  expect(view.node).toHaveAnimatedStyle({ transform: [{ translateX: 50 }] })
  expect(view.reporter.warn.mock.calls.flat()).toContainEqual(expect.stringContaining('parameter "x": not a valid length'))
})

it.each([
  ["tween x:'0,10,20,30,40,50,60,70,80'", '"x" has 9 waypoints — at most 8 are supported'],
  ['tween', 'no tween properties to animate'],
  ['tween z:50', 'parameter "z" requires a projection'],
  ['tween z:50 perspective:20%', 'parameter "perspective" must be a native length greater than 1px'],
  ['tween z:50 perspective:1px', 'parameter "perspective" must be a native length greater than 1px'],
  ['tween z:50 perspective:2rem', 'parameter "perspective" must be a native length greater than 1px'],
  ['tween blur:3', 'filter channels require a supported SVG surface'],
  ['tween x:3rem', 'parameter "x": "3rem" has unit "rem"'],
  ["tween x:'10,50%'", 'parameter "x" mixes "px" and "%"'],
  ['tween background-color:currentcolor', 'is not a static native color'],
])('reports unsupported motion for %s and leaves the base pose', (fx, warning) => {
  const view = controlled(fx, { opacity: 0.4 })
  view.seek(1)
  expect(view.node).toHaveAnimatedStyle({ opacity: 0.4 })
  expect(view.reporter.warn.mock.calls.flat()).toContainEqual(expect.stringContaining(warning))
  expect(prepareDeclaration(normalizeFx(fx)).bind({ kind: 'view', parts: undefined, styleFunction: false }).steps[0])
    .toMatchObject({ support: 'unsupported', channels: [] })
})

it('paints projected z, percent translation and a pinned origin in transform order', () => {
  const view = controlled('tween 1000ms linear z:100 perspective:200px x:50% origin:left')
  view.seek(0.5)
  expect(view.node).toHaveAnimatedStyle({ transform: [{ scale: 4 / 3 }, { translateX: '25%' }], transformOrigin: 'left' })
})

it('interpolates native colors and radius and requires Text for foreground color', () => {
  const fx = 'tween 1000ms linear color:#c86428 background-color:#6478c8 border-radius:20'
  const plain = controlled(fx)
  expect(plain.reporter.warn.mock.calls).toEqual([['"tween": parameter "color" requires Kui.Text']])
  const tree = mount(
    <Kui.Text testID="paint" style={{ color: '#000000', backgroundColor: '#000000', borderRadius: 4 }} fx={fx}>Paint</Kui.Text>,
  )
  advance(500)
  expect(painted(tree)).toHaveAnimatedStyle({
    color: 'rgba(100, 50, 20, 1)', backgroundColor: 'rgba(50, 60, 100, 1)', borderRadius: 12,
  })
})

it('retains the unit of a nonzero length when one end is zero and refuses incompatible host units', () => {
  const view = controlled('tween 1000ms linear x:0', { transform: [{ translateX: '40%' }] })
  view.seek(0.5)
  expect(view.node).toHaveAnimatedStyle({ transform: [{ translateX: '20%' }] })
  const zero = controlled('tween 1000ms linear x:40%', { transform: [{ translateX: 0 }] })
  zero.seek(0.5)
  expect(zero.node).toHaveAnimatedStyle({ transform: [{ translateX: '20%' }] })
  const bad = controlled('tween x:20%', { transform: [{ translateX: 10 }] })
  expect(bad.reporter.warn.mock.calls).toEqual([['"tween": channel "translateX" mixes "px" from the host and "%" from the tween']])
  expect(bad.node).toHaveAnimatedStyle({ transform: [{ translateX: 10 }] })
})

it('reports a nonstatic color on attachment and leaves it under host control', () => {
  const reporter = { warn: jest.fn() }
  const style = { backgroundColor: { dynamic: { light: 'white', dark: 'black' } } } as unknown as KuiProps['style']
  mount(<Kui.Provider reporter={reporter}><Kui fx="tween background-color:red" style={style} /></Kui.Provider>)
  expect(reporter.warn.mock.calls).toEqual([['"tween": channel "backgroundColor": the host style is not static']])
})

it('composes only actual claims and keeps the authored timing for handoffs', () => {
  const view = controlled('tween 1000ms linear opacity:1, rotate-in 1000ms linear angle:90 at:with', { opacity: 0.4 })
  view.seek(0.5)
  expect(view.node).toHaveAnimatedStyle({ opacity: 0.7, transform: [{ rotate: '45deg' }] })
  expect(view.reporter.warn).not.toHaveBeenCalled()
  const overlap = compile('tween 1000ms linear opacity:0, fade-in 1000ms at:with')
  expect(overlap.steps.map((step) => step.support)).toEqual(['supported', 'dropped'])
  expect(overlap.diagnostics).toEqual([expect.stringContaining('"tween" and "fade-in" both animate opacity')])
  const handoff = controlled('tween 200ms linear opacity:1, tween-from 200ms linear opacity:1 at:after', { opacity: 0.4 })
  handoff.seek(0.25)
  expect(handoff.node).toHaveAnimatedStyle({ opacity: 0.7 })
  handoff.seek(0.75)
  expect(handoff.node).toHaveAnimatedStyle({ opacity: 0.7 })
})

it('holds the first pose through a delay and applies the same local time across repeat and yoyo', () => {
  const view = controlled("tween 400ms 100ms linear x:'0,80,20' opacity:0 repeat:2 yoyo:true")
  expect(view.node).toHaveAnimatedStyle({ opacity: 1, transform: [{ translateX: 0 }] })
  view.seek(1 / 3)
  expect(view.node).toHaveAnimatedStyle({ opacity: 0.5, transform: [{ translateX: 80 }] })
  view.seek(7 / 9)
  expect(view.node).toHaveAnimatedStyle({ opacity: 0.5, transform: [{ translateX: 80 }] })
  view.seek(1)
  expect(view.node).toHaveAnimatedStyle({ opacity: 1, transform: [{ translateX: 0 }] })
})

function advance(ms: number) {
  act(() => {
    for (const frame of mockFrames) if (frame.active) frame.read({ timeSincePreviousFrame: ms })
  })
}

it('advances the toggle on completed taps and reverses without jumping', () => {
  const press = jest.fn()
  const tree = mount(<Kui.Pressable fx="tween 1000ms linear toggle:true opacity:1" style={{ opacity: 0.4 }} testID="paint" onPress={press} />)
  const target = pressable(tree)
  const tap = () => act(() => target.props.onPress({}))
  const node = painted(tree)
  advance(500)
  expect(node).toHaveAnimatedStyle({ opacity: 0.4 })
  act(() => target.props.onPressIn({}))
  advance(500)
  expect(node).toHaveAnimatedStyle({ opacity: 0.4 })
  tap()
  advance(500)
  expect(node).toHaveAnimatedStyle({ opacity: 0.7 })
  tap()
  expect(node).toHaveAnimatedStyle({ opacity: 0.7 })
  advance(500)
  expect(node).toHaveAnimatedStyle({ opacity: 0.4 })
  tap()
  advance(1000)
  expect(node).toHaveAnimatedStyle({ opacity: 1 })
  expect(press).toHaveBeenCalledTimes(3)
})

it.each(['tween-from opacity:0 toggle:true', "tween x:'0,10' toggle:true"])('diagnoses scalar-only toggles on %s', (fx) => {
  expect(compile(fx).diagnostics).toEqual([expect.stringContaining('toggle:true needs a scalar tween')])
})

it('honors an authored activation that uses a different edge from tap', () => {
  const tree = mount(<Kui.Pressable testID="paint" fx="tween 1000ms linear opacity:0 toggle:true on:press" />)
  const target = pressable(tree)
  const node = painted(tree)
  act(() => target.props.onPress({}))
  advance(500)
  expect(node).toHaveAnimatedStyle({ opacity: 1 })
  act(() => target.props.onPressIn({}))
  advance(500)
  expect(node).toHaveAnimatedStyle({ opacity: 0.5 })
})

it('starts an omitted scale-x endpoint from the last authored scale slot', () => {
  const view = controlled('tween scale-x:2', { transform: [{ scaleX: 1.5 }, { scale: 2 }] })
  view.seek(0)
  expect(view.node).toHaveAnimatedStyle({ transform: [{ scaleX: 1.5 }, { scaleX: 2 }, { scaleY: 2 }] })
})
