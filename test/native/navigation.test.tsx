import { useEffect } from 'react'
import type { ReactElement } from 'react'
import { AccessibilityInfo, StyleSheet, Text, unstable_TextAncestorContext, View } from 'react-native'
import Animated from 'react-native-reanimated'
import { act, create } from 'react-test-renderer'
import type { ReactTestRenderer } from 'react-test-renderer'
import * as worklets from 'react-native-worklets'
import { compileDeclaration } from '../../src/native/compile/index'
import { deviceSnapshot } from '../../src/native/device'
import type { KuiController } from '../../src/native/index'
import { Kui, useKui } from '../../src/native/index'
import { buildPlan, sampleDeclaration } from '../../src/native/playhead/sample'
import { baseOf, styleAt, styleSet } from '../../src/native/style'
import { normalizeFx } from '../../src/shared/fx'
import { backToTopVisible, headerHideAt, headerShrinkAt } from '../../src/shared/motion/navigation'
import { answerOs } from './os'

const mockFrames = new Set<{ read(info: object): void; active: boolean }>()
const mockReactions = new Set<() => void>()
jest.mock('react-native-reanimated', () => {
  const actual = jest.requireActual('react-native-reanimated')
  const { useRef, useEffect } = jest.requireActual('react')
  return {
    __esModule: true, ...actual,
    useFrameCallback(read: (info: object) => void) {
      const frame = useRef({ read, active: false, setActive(active: boolean) { this.active = active } }).current
      frame.read = read
      mockFrames.add(frame)
      return frame
    },
    useAnimatedReaction(prepare: () => unknown, react: (value: unknown, previous: unknown) => void) {
      const previous = useRef(null)
      useEffect(() => {
        const run = () => {
          const value = prepare()
          react(value, previous.current)
          previous.current = value
        }
        mockReactions.add(run)
        return () => { mockReactions.delete(run) }
      })
    },
  }
})

const trees: ReactTestRenderer[] = []
function mount(element: ReactElement) {
  let tree!: ReactTestRenderer
  act(() => { tree = create(element) })
  trees.push(tree)
  return tree
}
const update = (tree: ReactTestRenderer, element: ReactElement) => act(() => tree.update(element))
const flush = (ms = 32) => act(() => { jest.advanceTimersByTime(ms) })
const painted = (tree: ReactTestRenderer, id: string) => tree.root.findAllByType(View).find((view) => view.props.testID === id)!
const advance = (ms: number) => {
  act(() => {
    for (const frame of mockFrames) if (frame.active) frame.read({ timeSincePreviousFrame: ms })
  })
  flush()
  act(() => mockReactions.forEach((reaction) => reaction()))
}

function scroll(tree: ReactTestRenderer, y: number, inset = 0) {
  const deliver = tree.root.findByType(Animated.ScrollView).props.onScrollWorklet.workletEventHandler.worklet
  act(() => deliver({
    eventName: 'onScroll', contentOffset: { x: 0, y },
    contentSize: { width: 100, height: 1200 },
    layoutMeasurement: { width: 100, height: 500 },
    contentInset: { top: inset, bottom: 0, left: 0, right: 0 },
  }))
  for (let pass = 0; pass < 2; pass++) {
    flush()
    act(() => mockReactions.forEach((reaction) => reaction()))
  }
  flush(256)
}

beforeEach(() => {
  jest.useFakeTimers()
  mockFrames.clear()
  mockReactions.clear()
  jest.spyOn(worklets, 'scheduleOnUI').mockImplementation((fn: (...args: unknown[]) => void, ...args: unknown[]) => fn(...args))
  jest.spyOn(worklets, 'scheduleOnRN').mockImplementation((fn: (...args: unknown[]) => void, ...args: unknown[]) => fn(...args))
})
afterEach(() => {
  act(() => trees.splice(0).forEach((tree) => tree.unmount()))
  jest.restoreAllMocks()
  jest.useRealTimers()
})

it.each([
  ['drawer-slide', 600, { transform: [{ translateX: '50%' }, { translateY: 0 }] }],
  ['menu-stagger-open', 600, { opacity: 0.5, transform: [{ translateX: 0 }, { translateY: 8 }] }],
  ['menu-fullscreen', 600, { opacity: 0.5 }],
  ['dropdown-open', 600, { opacity: 0.5, transform: [{ translateX: 0 }, { translateY: -5 }] }],
  ['mega-menu-drop', 550, { opacity: 0.5, transform: [{ translateX: 0 }, { translateY: -5 }] }],
  ['fade-open', 240, { opacity: 0.5 }],
  ['pop-open', 240, { opacity: 0.5, transform: [{ scale: 0.96 }] }],
  ['scale-open', 240, { transform: [{ scale: 0.925 }] }],
  ['drop-open', 240, { opacity: 0.5, transform: [{ translateX: 0 }, { translateY: -6 }] }],
  ['slide-open-up', 240, { opacity: 0.5, transform: [{ translateX: 0 }, { translateY: 8 }] }],
  ['slide-open-down distance:24px', 240, { opacity: 0.5, transform: [{ translateX: 0 }, { translateY: -12 }] }],
] as const)('[preset %s] paints the authored midpoint for', (fx, duration, expected) => {
  const compiled = compileDeclaration(normalizeFx(`${fx} ease:linear`))
  expect(compiled.spanMs).toBe(duration)
  expect(compiled.steps[0]?.renderer).toBe('style')
  const samples = sampleDeclaration(buildPlan(compiled, jest.fn()), duration / 2)
  expect(styleAt({ steps: styleSet(compiled), base: baseOf(undefined), dir: 1 }, samples, false)).toEqual(expected)
})

it('keeps the panel and reverses its displayed pose on both interrupted edges', () => {
  const onOpened = jest.fn()
  const onExited = jest.fn()
  const setup = jest.fn()
  const cleanup = jest.fn()
  function Content() {
    useEffect(() => { setup(); return cleanup }, [])
    return <View accessible testID="item" />
  }
  const scene = (present: boolean) => (
    <Kui testID="panel" fx="fade-open 400ms ease:linear" present={present} onExited={onExited} inputs={{ onOpened }}>
      <Content />
    </Kui>
  )
  const tree = mount(scene(false))
  expect(painted(tree, 'item')).toBeUndefined()
  update(tree, scene(true))
  advance(200)
  expect(painted(tree, 'panel')).toHaveAnimatedStyle({ opacity: 0.5 })
  const item = painted(tree, 'item')
  update(tree, scene(false))
  flush()
  expect(painted(tree, 'panel').props).toMatchObject({
    pointerEvents: 'none', importantForAccessibility: 'no-hide-descendants', accessibilityElementsHidden: true,
  })
  expect(painted(tree, 'panel')).toHaveAnimatedStyle({ opacity: 0.5 })
  advance(50)
  expect(painted(tree, 'panel')).toHaveAnimatedStyle({ opacity: 0.375 })
  update(tree, scene(true))
  flush()
  expect(painted(tree, 'panel')).toHaveAnimatedStyle({ opacity: 0.375 })
  expect(painted(tree, 'panel').props.accessibilityElementsHidden).toBeUndefined()
  expect(painted(tree, 'item')).toBe(item)
  expect(setup).toHaveBeenCalledTimes(1)
  expect(cleanup).not.toHaveBeenCalled()
  expect(onExited).not.toHaveBeenCalled()
  advance(250)
  expect(painted(tree, 'panel')).toHaveAnimatedStyle({ opacity: 1 })
  expect(onOpened).toHaveBeenCalledTimes(1)
  update(tree, scene(false))
  advance(400)
  expect(painted(tree, 'item')).toBeUndefined()
  expect(cleanup).toHaveBeenCalledTimes(1)
  expect(onExited).toHaveBeenCalledTimes(1)
})

it('reuses cascade timing when controlled menu items reopen from fully closed', () => {
  const scene = (present: boolean) => (
    <Kui fx="cascade:65ms">
      <Kui key="first" testID="first" present={present} fx="menu-stagger-open 100ms ease:linear" />
      <Kui key="second" testID="second" present={present} fx="menu-stagger-open 100ms ease:linear" />
    </Kui>
  )
  const tree = mount(scene(true))
  advance(200)
  update(tree, scene(false))
  advance(200)
  expect(painted(tree, 'second')).toBeUndefined()
  update(tree, scene(true))
  advance(50)
  expect(painted(tree, 'first')).toHaveAnimatedStyle({ opacity: 0.5 })
  expect(painted(tree, 'second')).toHaveAnimatedStyle({ opacity: 0, transform: [{ translateX: 0 }, { translateY: 16 }] })
})

it('accepts a controller, leaves focusable content in the reduced pose and delivers an exit once', () => {
  answerOs(true)
  const onOpened = jest.fn()
  const onExited = jest.fn()
  let controller!: KuiController
  function Scene({ present }: Readonly<{ present: boolean }>) {
    const motion = useKui([{ effect: 'pop-open', duration: 400, scale: 0.8, rm: 'disable' }])
    controller = motion
    return (
      <Kui motion={motion} present={present} inputs={{ onOpened }} onExited={onExited} testID="panel">
        <View accessible testID="focusable" />
      </Kui>
    )
  }
  const tree = mount(<Scene present={false} />)
  expect(deviceSnapshot().reducedMotion).toBe(true)
  expect(controller.declaration?.compiled.reducedMotion).toBe('disable')
  update(tree, <Scene present />)
  advance(0)
  expect(controller.state.value).toBe('finished')
  // A freshly attached view has its mount style before Jest's animated override cache updates.
  expect(StyleSheet.flatten(painted(tree, 'panel').props.style)).toMatchObject({ opacity: 1, transform: [{ scale: 1 }] })
  expect(painted(tree, 'focusable').props.accessible).toBe(true)
  expect(onOpened).toHaveBeenCalledTimes(1)
  update(tree, <Scene present={false} />)
  advance(500)
  expect(painted(tree, 'focusable')).toBeUndefined()
  expect(onExited).toHaveBeenCalledTimes(1)
})

it('[preset back-to-top-fade] shows back-to-top strictly past 400 points and uses B20 start inset normalization', () => {
  const tree = mount(<Kui.ScrollView>
    <Kui.Pressable fx="back-to-top-fade" testID="back" accessibilityRole="button" />
  </Kui.ScrollView>)
  scroll(tree, 380, 20)
  expect(painted(tree, 'back')).toHaveAnimatedStyle({ opacity: 0, transform: [{ translateY: 12 }] })
  expect(painted(tree, 'back').props.pointerEvents).toBe('none')
  scroll(tree, 381, 20)
  expect(painted(tree, 'back')).toHaveAnimatedStyle({ opacity: 1, transform: [{ translateY: 0 }] })
  expect(painted(tree, 'back').props.pointerEvents).toBeUndefined()
  scroll(tree, 380, 20)
  expect(painted(tree, 'back')).toHaveAnimatedStyle({ opacity: 0 })
  expect(painted(tree, 'back').props.accessibilityElementsHidden).toBe(true)
  const reduce = jest.mocked(AccessibilityInfo.addEventListener).mock.calls.find(([name]) => name === 'reduceMotionChanged')![1]
  act(() => reduce(true))
  flush()
  expect(painted(tree, 'back').props.accessibilityElementsHidden).toBeUndefined()
  expect(painted(tree, 'back')).toHaveAnimatedStyle({ opacity: 1, transform: [] })
})

it('[preset header-hide-on-scroll] ignores jitter in both directions and toggles the header once per decided edge', () => {
  const tree = mount(<Kui.ScrollView><Kui fx="header-hide-on-scroll" testID="header" /></Kui.ScrollView>)
  const seen: boolean[] = []
  for (const y of [-10, 7, 8, 15, 16, 20, 12, 8, 0]) {
    scroll(tree, y)
    seen.push(painted(tree, 'header').props.accessibilityElementsHidden === true)
  }
  expect(seen).toEqual([false, false, false, false, true, true, true, false, false])
  scroll(tree, 16)
  expect(painted(tree, 'header')).toHaveAnimatedStyle({ transform: [{ translateY: '-100%' }] })
  scroll(tree, 8)
  expect(painted(tree, 'header')).toHaveAnimatedStyle({ transform: [{ translateY: '0%' }] })
})

it('[preset header-shrink] shrinks a view and a text header over the shared 120-point range', () => {
  const tree = mount(<Kui.ScrollView>
    <Kui fx="header-shrink" style={{ paddingVertical: 6, boxShadow: '0px 1px 2px rgba(0, 0, 0, 0.2)' }} testID="header" />
    <Kui.Text fx="header-shrink" style={{ fontSize: 20 }} testID="label">Title</Kui.Text>
    <unstable_TextAncestorContext.Provider value={true}>
      <Text><Kui.Text fx="header-shrink" testID="default-label">Inline</Kui.Text></Text>
    </unstable_TextAncestorContext.Provider>
  </Kui.ScrollView>)
  scroll(tree, 60)
  expect(painted(tree, 'header').props.jestAnimatedStyle.value.paddingVertical).toBeCloseTo(16.8)
  expect(painted(tree, 'header')).toHaveAnimatedStyle({ boxShadow: 'none' })
  const text = tree.root.findAllByType(Text).filter((node) => node.props.testID)
  expect(text.map((node) => node.props.jestAnimatedStyle.value.fontSize)).toEqual([18.5, 14.8])
  scroll(tree, 120)
  expect(painted(tree, 'header')).toHaveAnimatedStyle({ paddingVertical: 11.2, boxShadow: '0px 2px 10px rgba(0, 0, 0, 0.12)' })
  const reduce = jest.mocked(AccessibilityInfo.addEventListener).mock.calls.find(([name]) => name === 'reduceMotionChanged')![1]
  act(() => reduce(true))
  flush()
  expect(painted(tree, 'header')).toHaveAnimatedStyle({ paddingVertical: 6, boxShadow: '0px 1px 2px rgba(0, 0, 0, 0.2)' })
  expect(text[0]).toHaveAnimatedStyle({ fontSize: 20 })
  expect(headerShrinkAt).toHaveProperty('__closure.0.__workletHash', expect.any(Number))
  for (const helper of [headerShrinkAt, headerHideAt, backToTopVisible]) {
    expect(helper).toHaveProperty('__workletHash', expect.any(Number))
  }
})

it('reports missing scroll sources and unsupported browser options and timelines', () => {
  const reporter = { warn: jest.fn() }
  mount(<Kui.Provider reporter={reporter}>
    <Kui fx="back-to-top-fade" />
    <Kui fx="fade-open shape:circle backdrop:red enter-delay:15ms" />
    <Kui fx="drop-open distance:2em" />
    <Kui fx="pop-open timeline:scroll" />
    <Kui fx="header-shrink timeline:view" />
  </Kui.Provider>)
  expect(reporter.warn.mock.calls.flat()).toEqual(expect.arrayContaining([
    expect.stringContaining('scroll effects require a Kui.ScrollView or Kui.FlatList ancestor'),
    expect.stringContaining('parameter "shape"'),
    expect.stringContaining('parameter "backdrop"'),
    expect.stringContaining('parameter "enter-delay"'),
    expect.stringContaining('unit "em"'),
    expect.stringContaining('timeline:scroll has no native driver for controlled presence'),
    expect.stringContaining('timeline:view has no native driver for this renderer'),
  ]))
})

it('opens a finite drawer at 600ms even while its unrelated rotation loops', () => {
  const onOpened = jest.fn()
  const tree = mount(<Kui testID="drawer" fx="drawer-slide 600ms linear, rotate-in 400ms linear repeat:infinite at:with"
    inputs={{ onOpened }} />)
  advance(599)
  expect(onOpened).not.toHaveBeenCalled()
  advance(1)
  expect(painted(tree, 'drawer').props.jestAnimatedStyle.value.transform[0]).toEqual({ translateX: '0%' })
  expect(onOpened).toHaveBeenCalledTimes(1)
  advance(600)
  expect(onOpened).toHaveBeenCalledTimes(1)
})

it('ignores a queued forward endpoint from before a drawer replay, and focuses once per open', () => {
  let motion!: KuiController
  const onOpened = jest.fn()
  function Scene() {
    motion = useKui('drawer-slide 600ms linear, rotate-in 400ms linear repeat:infinite at:with')
    return <Kui motion={motion} inputs={{ onOpened }} />
  }
  mount(<Scene />)
  const queue: (() => void)[] = []
  jest.mocked(worklets.scheduleOnRN).mockImplementation((fn, ...args) => { queue.push(() => fn(...args)) })
  const deliver = () => act(() => queue.splice(0).forEach((fn) => fn()))
  act(() => motion.play())
  advance(600)
  expect(queue).not.toHaveLength(0)
  act(() => motion.restart())
  deliver()
  expect(onOpened).not.toHaveBeenCalled()
  advance(600)
  deliver()
  expect(onOpened).toHaveBeenCalledTimes(1)
  act(() => motion.restart())
  advance(600)
  deliver()
  expect(onOpened).toHaveBeenCalledTimes(1)
})
