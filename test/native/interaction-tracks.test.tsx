import type { ReactElement } from 'react'
import { I18nManager, Platform, Text, View } from 'react-native'
import { Rect } from 'react-native-svg'
import { act, create } from 'react-test-renderer'
import type { ReactTestRenderer } from 'react-test-renderer'
import * as worklets from 'react-native-worklets'
import { Kui, useKui } from '../../src/native/index'
import type { KuiController } from '../../src/native/index'
import { answerOs } from './os'

interface Frame {
  read(info: object): void
  active: boolean
  setActive(active: boolean): void
}
const mockFrames = new Set<Frame>()
jest.mock('react-native-reanimated', () => {
  const { useRef } = jest.requireActual('react')
  return { __esModule: true, ...jest.requireActual('react-native-reanimated'), useFrameCallback: (read: Frame['read']) => {
    const frame: Frame = useRef({ read, active: false, setActive(active: boolean) { this.active = active } }).current
    frame.read = read
    mockFrames.add(frame)
    return frame
  } }
})

const trees: ReactTestRenderer[] = []
beforeEach(() => {
  mockFrames.clear()
  answerOs(false)
  jest.spyOn(worklets, 'scheduleOnUI').mockImplementation((fn: (...args: unknown[]) => void, ...args: unknown[]) => fn(...args))
  jest.spyOn(worklets, 'scheduleOnRN').mockImplementation((fn: (...args: unknown[]) => void, ...args: unknown[]) => fn(...args))
})
afterEach(() => {
  act(() => trees.splice(0).forEach((tree) => tree.unmount()))
  jest.restoreAllMocks()
})

function render(element: ReactElement) {
  let tree!: ReactTestRenderer
  act(() => { tree = create(element) })
  trees.push(tree)
  return tree
}

const paintedHost = (tree: ReactTestRenderer) => tree.root.findAllByType(View).find(({ props }) => props.testID === 'target')!
const pressable = (tree: ReactTestRenderer) => tree.root.find((node) => node.props.testID === 'target' && node.props.onPressIn && node.type !== Kui.Pressable)
const press = (tree: ReactTestRenderer, event: string) => act(() => pressable(tree).props[event]({}))
const pointer = (tree: ReactTestRenderer, event: string, pointerType: string) =>
  act(() => paintedHost(tree).props[event]({ nativeEvent: { pointerType } }))
const activeFrames = () => [...mockFrames].filter(({ active }) => active)
const frame = (ms: number) => act(() => activeFrames().forEach(({ read }) => read({ timeSincePreviousFrame: ms })))

function mount(fx: string, extras = {}) {
  let motion!: KuiController
  const warn = jest.fn()
  function Scene() {
    motion = useKui(fx)
    return <Kui testID="target" motion={motion} {...extras}><Text>Label</Text></Kui>
  }
  const tree = render(<Kui.Provider reporter={{ warn }}><Scene /></Kui.Provider>)
  return { tree, warn, controller: motion, seek: (progress: number) => act(() => motion.seek(progress)) }
}

function measure(tree: ReactTestRenderer, width: number, height: number) {
  const overlay = tree.root.findAllByType(View).find(({ props }) => props.pointerEvents === 'none' && props.onLayout)!
  act(() => overlay.props.onLayout({ nativeEvent: { layout: { x: 0, y: 0, width, height } } }))
}
const svgPaint = (tree: ReactTestRenderer) => tree.root.findByType(Rect).props.jestAnimatedProps.value

it('[preset pop] keeps the focused pop pose through press and release, and clears a canceled press without a tap', () => {
  const tap = jest.fn()
  const tree = render(<Kui.Pressable testID="target" fx="pop 100ms linear scale:1.2 press:0.9" onPress={tap} />)
  press(tree, 'onFocus')
  frame(100)
  expect(paintedHost(tree)).toHaveAnimatedStyle({ transform: [{ scale: 1.2 }] })
  press(tree, 'onPressIn')
  expect(paintedHost(tree)).toHaveAnimatedStyle({ transform: [{ scale: 0.9 }] })
  press(tree, 'onPressOut')
  expect(paintedHost(tree)).toHaveAnimatedStyle({ transform: [{ scale: 1.2 }] })
  expect(tap).not.toHaveBeenCalled()
  press(tree, 'onBlur')
  frame(100)
  expect(paintedHost(tree)).toHaveAnimatedStyle({ transform: [{ scale: 1 }] })
  press(tree, 'onPress')
  expect(tap).toHaveBeenCalledTimes(1)
})

it('[preset lift] ignores touch hover and retains focus when a mouse leaves an explicit hover pair', () => {
  const onPointerEnter = jest.fn()
  const onPointerLeave = jest.fn()
  const tree = render(<Kui testID="target" fx="lift 100ms linear on:hover/unhover" onPointerEnter={onPointerEnter} onPointerLeave={onPointerLeave} />)
  pointer(tree, 'onPointerEnter', 'touch')
  frame(100)
  expect(paintedHost(tree)).toHaveAnimatedStyle({ transform: [{ translateY: 0 }] })
  pointer(tree, 'onPointerLeave', 'touch')
  pointer(tree, 'onPointerEnter', 'mouse')
  frame(100)
  expect(paintedHost(tree)).toHaveAnimatedStyle({ transform: [{ translateY: -6 }] })
  act(() => paintedHost(tree).props.onFocus({}))
  pointer(tree, 'onPointerLeave', 'mouse')
  frame(100)
  expect(paintedHost(tree)).toHaveAnimatedStyle({ transform: [{ translateY: -6 }] })
  act(() => paintedHost(tree).props.onBlur({}))
  frame(100)
  expect(paintedHost(tree)).toHaveAnimatedStyle({ transform: [{ translateY: 0 }] })
  expect(onPointerEnter).toHaveBeenCalledTimes(2)
  expect(onPointerLeave).toHaveBeenCalledTimes(2)
})

it('supports raw pen pointer pairs and disables held input when the control is disabled', () => {
  const scene = (disabled: boolean) => <Kui.Pressable disabled={disabled} testID="target" fx="lift 100ms linear on:pointerenter/pointerleave" />
  const tree = render(scene(false))
  pointer(tree, 'onPointerEnter', 'pen')
  frame(100)
  expect(paintedHost(tree)).toHaveAnimatedStyle({ transform: [{ translateY: -6 }] })
  act(() => tree.update(scene(true)))
  frame(100)
  expect(paintedHost(tree)).toHaveAnimatedStyle({ transform: [{ translateY: 0 }] })
  pointer(tree, 'onPointerEnter', 'pen')
  frame(100)
  expect(paintedHost(tree)).toHaveAnimatedStyle({ transform: [{ translateY: 0 }] })
})

it('[preset press-depth] gives press-depth its own press and release defaults and retains lift when composed with focus', () => {
  const tree = render(<Kui.Pressable testID="target" fx="press-depth" />)
  press(tree, 'onFocus')
  frame(120)
  expect(paintedHost(tree)).toHaveAnimatedStyle({ transform: [{ scale: 1 }], boxShadow: [] })
  press(tree, 'onPressIn')
  frame(120)
  expect(paintedHost(tree)).toHaveAnimatedStyle({ transform: [{ scale: 0.96 }] })
  expect(paintedHost(tree).props.jestAnimatedStyle.value.boxShadow).toMatchObject([{ offsetY: 2, blurRadius: 4, spreadDistance: -2 }])
  press(tree, 'onPressOut')
  frame(120)
  expect(paintedHost(tree)).toHaveAnimatedStyle({ transform: [{ scale: 1 }] })
  const both = render(<Kui.Pressable testID="target" fx="lift 100ms linear, press-depth 100ms linear at:with" />)
  press(both, 'onFocus')
  frame(100)
  expect(paintedHost(both)).toHaveAnimatedStyle({ transform: [{ translateY: -6 }, { scale: 1 }] })
  press(both, 'onPressIn')
  expect(paintedHost(both)).toHaveAnimatedStyle({ transform: [{ translateY: -6 }, { scale: 0.96 }] })
  press(both, 'onPressOut')
  expect(paintedHost(both)).toHaveAnimatedStyle({ transform: [{ translateY: -6 }, { scale: 1 }] })
})

it.each([
  ['icon-wiggle 100ms linear', 0.2, [{ rotate: '-12deg' }]],
  ['icon-spin 100ms ease-in', 0.5, [{ rotate: '180deg' }]],
  ['icon-bounce 100ms linear', 0.3, [{ translateX: 0 }, { translateY: -7 }]],
  ['split-flap 100ms linear, pop 100ms linear at:with', 0.5, [{ perspective: 600 }, { rotateX: '-32deg' }, { scale: 1.03 }, { scale: 1.1904761904761905 }]],
] as const)('[preset %s] seeks to its shared pose', (fx, position, transform) => {
  const { tree, seek, warn } = mount(`${fx} on:manual`)
  seek(position)
  const entries = paintedHost(tree).props.jestAnimatedStyle.value.transform as Record<string, string | number>[]
  expect(entries.map((entry) => Object.keys(entry)[0])).toEqual(transform.map((entry) => Object.keys(entry)[0]))
  transform.forEach((entry, i) => {
    const [key, value] = Object.entries(entry)[0]!
    const actual = entries[i]![key]!
    if (typeof value === 'string') expect(actual).toMatch(/deg$/)
    expect(parseFloat(String(actual))).toBeCloseTo(parseFloat(String(value)))
  })
  expect(warn).not.toHaveBeenCalled()
})

it('[preset border-draw] draws half of a measured 100-unit border at a linear midpoint, with no hit surface', () => {
  const { tree, seek, controller } = mount('border-draw 100ms linear width:2px outset:3px color:#123456 on:manual')
  expect(tree.root.findAllByType(Rect)).toHaveLength(0)
  measure(tree, 32, 22)
  expect(tree.root.findByType(Rect).props).toMatchObject({ stroke: '#123456', strokeWidth: 2 })
  expect(svgPaint(tree)).toEqual({ strokeDasharray: [100, 100], strokeDashoffset: 100, opacity: 0 })
  seek(0.5)
  expect(svgPaint(tree)).toEqual({ strokeDasharray: [100, 100], strokeDashoffset: 50, opacity: 1 })
  measure(tree, 42, 22)
  expect(svgPaint(tree)).toMatchObject({ strokeDashoffset: 60 })
  act(() => { controller.samples.value = [] })
  expect(svgPaint(tree).opacity).toBe(0)
})

it('[preset shine-sweep] retains function children and moves the shine inside the measured box', () => {
  const tree = render(<Kui.Pressable testID="target" fx="shine-sweep 100ms linear width:40% angle:90deg">
    {() => <Text>Read me</Text>}
  </Kui.Pressable>)
  measure(tree, 100, 40)
  press(tree, 'onPressIn')
  frame(50)
  expect(svgPaint(tree).x).toBeCloseTo(0)
  expect(svgPaint(tree).opacity).toBe(1)
  frame(50)
  expect(svgPaint(tree).opacity).toBe(0)
  expect(tree.root.findByType(Text).props.children).toBe('Read me')
})

it('[preset underline-slide,underline-center] grows underlines from the inline start or center', () => {
  jest.spyOn(I18nManager, 'getConstants').mockReturnValue({ isRTL: true, doLeftAndRightSwapInRTL: true })
  for (const [fx, x] of [['underline-slide', 50], ['underline-center', 25]] as const) {
    const { tree, seek } = mount(`${fx} 100ms linear on:manual`)
    measure(tree, 100, 40)
    seek(0.5)
    expect(svgPaint(tree)).toEqual({ x, width: 50 })
    expect(tree.root.findByType(Rect).props.y).toBe(38)
  }
})

it('[preset beam-border,beam-border-auto] rotates the hovered and automatic beams, then hides the hover beam on leave', () => {
  const hover = render(<Kui testID="target" fx="beam-border 100ms delay:25ms arc:90deg softness:40%" />)
  measure(hover, 33, 23)
  pointer(hover, 'onPointerEnter', 'mouse')
  frame(15)
  expect(svgPaint(hover).opacity).toBe(0)
  frame(35)
  expect(svgPaint(hover)).toEqual({ strokeDasharray: [25, 75], strokeDashoffset: -25, opacity: 0.8 })
  pointer(hover, 'onPointerLeave', 'mouse')
  expect(svgPaint(hover).opacity).toBe(0)
  const auto = render(<Kui fx="beam-border-auto 100ms arc:180deg" />)
  measure(auto, 33, 23)
  frame(125)
  expect(svgPaint(auto)).toMatchObject({ strokeDasharray: [50, 50], strokeDashoffset: -25 })
})

it('[preset lift-shadow,border-glow] keeps readable content and the lift when native box shadows are unavailable', () => {
  jest.replaceProperty(Platform, 'OS', 'android')
  jest.spyOn(Platform, 'Version', 'get').mockReturnValue(27)
  const { tree, seek, warn } = mount('lift-shadow 100ms linear on:manual')
  seek(0.5)
  expect(paintedHost(tree)).toHaveAnimatedStyle({ transform: [{ translateY: -3 }] })
  expect(paintedHost(tree).props.jestAnimatedStyle.value).not.toHaveProperty('boxShadow')
  expect(tree.root.findByType(Text).props.children).toBe('Label')
  expect(warn).toHaveBeenCalledTimes(1)
  expect(warn).toHaveBeenCalledWith('"lift-shadow": box shadow is unavailable on this native surface')
  const glow = mount('border-glow')
  expect(glow.warn).toHaveBeenCalledTimes(1)
  expect(glow.tree.root.findByType(Text).props.children).toBe('Label')
})

it('resets focus and press together when a focused control becomes disabled', () => {
  const scene = (disabled: boolean) => <Kui.Pressable disabled={disabled} testID="target" fx="pop 100ms linear" />
  const tree = render(scene(false))
  press(tree, 'onFocus')
  press(tree, 'onPressIn')
  frame(100)
  expect(paintedHost(tree)).toHaveAnimatedStyle({ transform: [{ scale: 1.06 }] })
  act(() => tree.update(scene(true)))
  frame(100)
  expect(paintedHost(tree)).toHaveAnimatedStyle({ transform: [{ scale: 1 }] })
})

it('uses a readable fallback for unsupported timelines and reports an incompatible length once', () => {
  const scroll = mount('border-draw timeline:scroll')
  expect(scroll.warn).toHaveBeenCalledTimes(1)
  expect(scroll.warn).toHaveBeenCalledWith('"border-draw": timeline:scroll has no native driver')
  expect(scroll.tree.root.findByType(Text).props.children).toBe('Label')
  const lift = mount('lift distance:5em 100ms linear on:manual')
  lift.seek(0.5)
  expect(lift.warn).toHaveBeenCalledTimes(1)
  expect(lift.warn).toHaveBeenCalledWith('"lift": parameter "distance" needs a native length in px')
  expect(paintedHost(lift.tree)).toHaveAnimatedStyle({ transform: [{ translateY: -3 }] })
})

it('suppresses the automatic beam under reduced motion and keeps the shortened outline', () => {
  answerOs(true)
  const auto = render(<Kui fx="beam-border-auto"><Text>Label</Text></Kui>)
  expect(auto.root.findAllByType(View).some(({ props }) => props.pointerEvents === 'none')).toBe(false)
  const outline = mount('border-draw 100ms linear on:manual')
  measure(outline.tree, 32, 22)
  outline.seek(0.5)
  expect(svgPaint(outline.tree)).toMatchObject({ strokeDashoffset: 50 })
})

it.each([
  ['shine-sweep angle:calc(90deg + 25deg)', 'angle'],
  ['beam-border arc:var(--beam-angle)', 'arc'],
])('keeps readable content when native cannot evaluate %s', (fx, key) => {
  const { tree, warn } = mount(fx)
  expect(tree.root.findByType(Text).props.children).toBe('Label')
  expect(tree.root.findAllByType(Rect)).toHaveLength(0)
  expect(warn.mock.calls).toEqual([[expect.stringContaining(`parameter "${key}" is a CSS expression`)]])
})

it('stops a beam after five minutes and rewinds a finite sibling only through its own exit', () => {
  const solo = mount('beam-border 100ms')
  pointer(solo.tree, 'onPointerEnter', 'mouse')
  frame(300_000)
  pointer(solo.tree, 'onPointerLeave', 'mouse')
  expect(activeFrames()).toHaveLength(0)
  expect(solo.controller.elapsed.value).toBe(0)
  const mixed = mount('lift 100ms linear, beam-border 100ms at:with')
  pointer(mixed.tree, 'onPointerEnter', 'mouse')
  frame(300_000)
  expect(paintedHost(mixed.tree)).toHaveAnimatedStyle({ transform: [{ translateY: -6 }] })
  pointer(mixed.tree, 'onPointerLeave', 'mouse')
  frame(50)
  expect(paintedHost(mixed.tree)).toHaveAnimatedStyle({ transform: [{ translateY: -3 }] })
  frame(50)
  expect(paintedHost(mixed.tree)).toHaveAnimatedStyle({ transform: [{ translateY: 0 }] })
  expect(activeFrames()).toHaveLength(0)
})
