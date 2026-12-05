import { useContext } from 'react'
import type { ComponentType, ReactElement, ReactNode } from 'react'
import { AccessibilityInfo, Button, Dimensions, ScrollView, StyleSheet, Text, View } from 'react-native'
import type { EmitterSubscription } from 'react-native'
import { useSharedValue } from 'react-native-reanimated'
import type { FrameInfo } from 'react-native-reanimated'
import { Circle, Ellipse, LinearGradient, Path, Pattern, Rect, Stop } from 'react-native-svg'
import { act, create } from 'react-test-renderer'
import type { ReactTestInstance, ReactTestRenderer } from 'react-test-renderer'
import * as worklets from 'react-native-worklets'
import { ambientContent } from '../../src/native/ambient'
import { compileDeclaration } from '../../src/native/compile/index'
import { KuiPlayheadContext } from '../../src/native/context'
import { Kui, useKui } from '../../src/native/index'
import type { KuiController, KuiProps, StepSample } from '../../src/native/index'
import type { Measurable } from '../../src/native/visibility'
import { normalizeFx } from '../../src/shared/fx'

jest.mock('kuinetic/native', () => jest.requireActual('../../src/native/index'), { virtual: true })
const { default: Ambient } = jest.requireActual<{ default: ComponentType }>('../../examples/native/screens/Ambient')

interface Frame {
  read(info: FrameInfo): void
  active: boolean
  setActive(active: boolean): void
}

const mockFrames = new Set<Frame>()
jest.mock('react-native-reanimated', () => {
  const actual = jest.requireActual('react-native-reanimated')
  const { useRef } = jest.requireActual('react')
  return { __esModule: true, ...actual,
    useFrameCallback: (read: Frame['read']) => {
      const frame: Frame = useRef({ read, active: false, setActive(active: boolean) { this.active = active } }).current
      frame.read = read
      mockFrames.add(frame)
      return frame
    },
  }
})

const trees: ReactTestRenderer[] = []
const raf = new Map<number, (timestamp: number) => void>()
const nativeView = (View as unknown as { prototype: Measurable }).prototype
let frameId = 0
let box = { y: 0, width: 80, height: 80 }
let changeMotion: (reduced: boolean) => void
let controller: KuiController

beforeEach(() => {
  mockFrames.clear()
  box = { y: 0, width: 80, height: 80 }
  jest.spyOn(globalThis, 'requestAnimationFrame').mockImplementation((read) => {
    raf.set(++frameId, read)
    return frameId
  })
  jest.spyOn(globalThis, 'cancelAnimationFrame').mockImplementation((id) => { if (id != null) raf.delete(id) })
  jest.spyOn(Dimensions, 'get').mockReturnValue({ width: 800, height: 600, scale: 1, fontScale: 1 })
  jest.spyOn(nativeView, 'measureInWindow').mockImplementation((read) => read(0, box.y, box.width, box.height))
  jest.spyOn(AccessibilityInfo, 'addEventListener').mockImplementation(((_: string, listener: typeof changeMotion) => {
    changeMotion = listener
    listener(false)
    return { remove() {} } as EmitterSubscription
  }) as typeof AccessibilityInfo.addEventListener)
  jest.spyOn(worklets, 'scheduleOnUI').mockImplementation((fn: (...args: unknown[]) => void, ...args: unknown[]) => fn(...args))
  jest.spyOn(worklets, 'scheduleOnRN').mockImplementation((fn: (...args: unknown[]) => void, ...args: unknown[]) => fn(...args))
})

afterEach(() => {
  act(() => trees.splice(0).forEach((tree) => tree.unmount()))
  raf.clear()
  jest.restoreAllMocks()
})

function measure() {
  const frames = [...raf.values()]
  raf.clear()
  act(() => frames.forEach((read) => read(0)))
}

function frame(delta: number | null, timestamp = delta ?? 0) {
  act(() => {
    for (const frame of mockFrames) if (frame.active) {
      frame.read({ timestamp, timeSincePreviousFrame: delta, timeSinceFirstFrame: delta ?? 0 })
    }
  })
}
const activeFrames = () => [...mockFrames].filter(({ active }) => active).length
const painted = (node: ReactTestInstance) => node.props.jestAnimatedProps.value

function Probe() {
  controller = useContext(KuiPlayheadContext)!
  return null
}

function render(element: ReactElement) {
  let tree!: ReactTestRenderer
  act(() => { tree = create(element) })
  trees.push(tree)
  return tree
}

type MountProps = Omit<KuiProps, 'children'> & { children?: ReactNode }

function mount(props: MountProps, controlled = false) {
  function Controlled({ fx, ...props }: Readonly<KuiProps>) {
    const motion = useKui(fx!)
    return <Kui {...props} motion={motion} />
  }
  const warning = jest.fn()
  const Host = controlled ? Controlled : Kui
  const element = (props: MountProps) => <Kui.Provider reporter={{ warn: warning }}>
    <Host testID="ambient" {...props}><Probe />{props.children}</Host>
  </Kui.Provider>
  const tree = render(element(props))
  return {
    root: tree.root, warning,
    update: (next: Partial<MountProps>) => act(() => tree.update(element({ ...props, ...next }))),
    layout: () => {
      const stable = tree.root.findAllByType(View).find((node) => node.props.pointerEvents === 'box-none')!
      act(() => stable.props.onLayout({ nativeEvent: { layout: { ...box, x: 0 } } }))
      measure()
    },
  }
}

it.each([
  ['float 4000ms', 2000, { transform: [{ translateX: 0 }, { translateY: -14 }] }],
  ['bob 2000ms', 1000, { transform: [{ translateX: 0 }, { translateY: -8 }] }],
  ['orbit 3500ms', 1750, { transform: [{ rotate: '180deg' }] }],
  ['floating-shapes 6000ms', 1980, { transform: [{ translateX: 6 }, { translateY: -10 }] }],
  ['glow-pulse 2200ms', 1100, { transform: [{ scale: 1.15 }], opacity: 1 }],
] as const)('paints the shared catalog pose for %s', (fx, elapsed, pose) => {
  const view = mount({ fx: `${fx} ease:linear` })
  measure()
  frame(elapsed)
  expect(view.root.findAllByType(View).find((node) => node.props.testID === 'ambient')).toHaveAnimatedStyle(pose)
  expect(view.warning).not.toHaveBeenCalled()
})

it.each([
  ['gradient-mesh from:#aabbcc', 5000, [[25, 35], [75, 30], [35, 70]], '#aabbcc'],
  ['aurora', 5000, [[60, 30], [40, 70], [55, 60]], '#34d399'],
  ['wave-blob', 3960, [[70, 20]], '#22d3ee'],
  ['spotlight-follow', 2250, [[85, 20]], '#fde68a'],
] as const)('[preset %s] moves through the shared background positions', (fx, elapsed, centers, color) => {
  const view = mount({ fx: `${fx} ease:linear` })
  measure()
  frame(elapsed)
  const ellipses = view.root.findAllByType(Ellipse)
  expect(ellipses.map((node) => [painted(node).cx, painted(node).cy])).toEqual(centers)
  expect(view.root.findAllByType(Stop)[0]!.props.stopColor).toBe(color)
  if (fx === 'wave-blob') expect(painted(ellipses[0]!).rx).toBeCloseTo(67.2)
})

it('uses explicit spotlight coordinates within the host and falls back on non-finite input', () => {
  const view = mount({ fx: 'spotlight-follow', inputs: { ambientPoint: { x: 0.25, y: 1.4 } } })
  const spot = () => painted(view.root.findByType(Ellipse))
  expect(spot()).toMatchObject({ cx: 25, cy: 100 })
  view.update({ inputs: { ambientPoint: { x: Number.NaN, y: 0 } } })
  expect(spot()).toMatchObject({ cx: 10, cy: 15 })
  view.update({ inputs: { ambientPoint: { x: 0, y: Infinity } } })
  expect(spot()).toMatchObject({ cx: 10, cy: 15 })
})

it.each([
  ['dot-grid-drift', [22], [11, 11], { circles: 1, lines: 0 }],
  ['line-grid-drift', [26, 26], [0, 13], { circles: 0, lines: 2 }],
  ['starfield', [170, 380, 210, 230, 250, 540, 290], [85, 85], { circles: 7, lines: 0 }],
] as const)('[preset %s] keeps within a fixed SVG node count across resize', (fx, sizes, offset, { circles, lines }) => {
  const view = mount({ fx: `${fx} 4000ms ease:linear` })
  measure()
  frame(2000)
  const patterns = view.root.findAllByType(Pattern)
  expect(patterns.map(({ props }) => props.width)).toEqual(sizes)
  expect(painted(patterns[0]!)).toMatchObject({ x: offset[0], y: offset[1] })
  box = { y: 0, width: 20000, height: 12000 }
  view.update({ style: { width: box.width, height: box.height } })
  view.layout()
  const resized = view.root.findAllByType(Pattern)
  expect(resized).toHaveLength(patterns.length)
  expect(resized.every((pattern, i) => pattern === patterns[i])).toBe(true)
  expect(view.root.findAllByType(Circle)).toHaveLength(circles)
  expect(view.root.findAllByType(Path)).toHaveLength(lines)
  expect(view.root.findAllByType(Rect)).toHaveLength(sizes.length)
})

it.each([
  ['gradient-border from:#990000 to:#008800', ['#990000', '#008800'], 16],
  ['gradient-rotate-border', ['#f472b6', '#60a5fa', '#34d399', '#fbbf24'], undefined],
] as const)('[preset %s] paints only the edge for', (fx, colors, radius) => {
  const view = mount({ fx, style: { borderRadius: radius } })
  measure()
  frame(1500)
  expect(view.root.findByType(Rect).props).toMatchObject({ fill: 'none', strokeWidth: 6, rx: radius ?? 8 })
  expect(view.root.findAllByType(Stop).map(({ props }) => props.stopColor)).toEqual(colors)
  expect(painted(view.root.findByType(LinearGradient)).y1).toBe('0%')
})

it('[preset scanline] moves a bounded scanline and hands paint over to a later effect', () => {
  const view = mount({ fx: 'scanline 1000ms repeat:1 ease:linear, wave-blob 1000ms repeat:1 ease:linear at:after' })
  const layers = () => view.root.findAllByType(View).filter((node) => node.props.pointerEvents === 'none')
  measure()
  frame(500)
  expect(painted(view.root.findByType(Rect))).toMatchObject({ y: 35 })
  expect(layers()[0]).toHaveAnimatedStyle({ opacity: 1 })
  frame(750)
  expect(layers()[0]).toHaveAnimatedStyle({ opacity: 0 })
})

it.each([false, true])('holds offscreen and ignores the deferred first frame (controller: %s)', (controlled) => {
  const view = mount({ fx: 'dot-grid-drift 4000ms ease:linear' }, controlled)
  if (controlled) act(() => controller.play())
  expect(activeFrames()).toBe(0)
  measure()
  expect(activeFrames()).toBe(1)
  frame(1000)
  expect(controller.elapsed.value).toBe(1000)
  box.y = 2000
  view.layout()
  expect(activeFrames()).toBe(0)
  frame(10000)
  expect(controller.elapsed.value).toBe(1000)
  box.y = 0
  view.layout()
  frame(null, 12000)
  expect(controller.elapsed.value).toBe(1000)
  frame(1000)
  expect(painted(view.root.findByType(Pattern)).x).toBe(11)
  act(() => changeMotion(true))
  expect(activeFrames()).toBe(0)
  frame(15000)
  expect(controller.elapsed.value).toBe(0)
})

it('allows a retained ambient exit to reach zero and finish', () => {
  const onExited = jest.fn()
  const view = mount({ fx: 'starfield', onExited })
  measure()
  frame(300)
  view.update({ present: false })
  frame(300)
  expect(onExited).toHaveBeenCalledTimes(1)
  expect(view.root.findAllByType(Pattern)).toHaveLength(0)
})

it('[preset glass] puts authored glass tint over the optional app blur and under one content layer', () => {
  const child = <Text testID="glass-label">Label</Text>
  const blur = <View testID="app-blur" />
  const view = mount({ fx: 'glass tint:#123456 opacity:35% radius:25% rim:#ffeecc rim-width:2px sheen:25%', children: child })
  expect(view.root.findAllByType(Rect)[0]!.props).toMatchObject({ fill: '#123456', fillOpacity: 0.35 })
  expect(view.root.findAllByType(Stop)[0]!.props).toMatchObject({ stopColor: '#ffeecc', stopOpacity: 0.25 })
  const layer = view.root.findAllByType(View).find(({ props }) => props.pointerEvents === 'none')!
  expect(StyleSheet.flatten(layer.props.style)).toMatchObject({ borderRadius: '25%', overflow: 'hidden' })
  view.update({ parts: { blur } })
  const content = view.root.findByType(Text)
  expect(layer.findAllByType(Text)).toHaveLength(0)
  expect(view.root.findAllByType(Text)).toHaveLength(1)
  const hostLayer = layer.children[0] as ReactTestInstance
  expect((hostLayer.children[0] as ReactTestInstance).props.testID).toBe('app-blur')
  expect(content.props.testID).toBe('glass-label')
})

it('honors zero blur and uses the host radius or the glass fallback', () => {
  const disabled = mount({ fx: 'glass blur:0px rim-width:1em', style: { borderRadius: 7 }, parts: { blur: <Text>Blur</Text> } })
  const layer = (view: ReturnType<typeof mount>) => view.root.findAllByType(View).find(({ props }) => props.pointerEvents === 'none')!
  expect(disabled.root.findAllByType(Text)).toHaveLength(0)
  expect(StyleSheet.flatten(layer(disabled).props.style).borderRadius).toBe(7)
  const fallback = mount({ fx: 'glass radius:20px' })
  expect(StyleSheet.flatten(layer(fallback).props.style).borderRadius).toBe(20)
  const defaults = mount({ fx: 'glass timeline:view' })
  expect(StyleSheet.flatten(layer(defaults).props.style).borderRadius).toBe(16)
  expect(defaults.root.findAllByType(Rect)[0]!.props).toMatchObject({ fill: '#ffffff', fillOpacity: 0.12 })
  expect(defaults.warning).not.toHaveBeenCalled()
})

it('reports unsupported paint timelines and hosts without mounting decorative layers', () => {
  const timeline = mount({ fx: 'scanline timeline:scroll' })
  expect(timeline.warning).toHaveBeenCalledWith('"scanline": timeline:scroll has no native driver')
  expect(timeline.root.findAllByType(Rect)).toHaveLength(0)
  const warn = jest.fn()
  const text = render(<Kui.Provider reporter={{ warn }}><Kui.Text fx="gradient-border">Text</Kui.Text></Kui.Provider>)
  expect(warn).toHaveBeenCalledWith('"gradient-border": no renderer for the "text" host')
  expect(text.root.findAllByType(Rect)).toHaveLength(0)
})

it('paints the first layer at rest while the playhead swaps its samples', () => {
  const bound = compileDeclaration(normalizeFx('scanline repeat:1, wave-blob repeat:1 at:after'))
  function PendingSamples() {
    const samples = useSharedValue<StepSample[]>([])
    return <>{ambientContent(null, bound, { samples }, { style: undefined }).children}</>
  }
  const view = render(<PendingSamples />)
  expect(painted(view.root.findByType(Rect)).y).toBe(-85)
  const layer = view.root.findAllByType(View).find((node) => node.props.pointerEvents === 'none')
  expect(layer).toHaveAnimatedStyle({ opacity: 1 })
})

it('ignores an obsolete completion after restarting a finite paint run', () => {
  const completions: (() => void)[] = []
  jest.mocked(worklets.scheduleOnRN).mockImplementation((fn: (...args: unknown[]) => void, ...args: unknown[]) => {
    completions.push(() => fn(...args))
  })
  mount({ fx: 'scanline 100ms repeat:1' })
  measure()
  const done = jest.fn()
  controller.onComplete(done)
  frame(100)
  expect(completions).toHaveLength(1)
  act(() => controller.restart())
  act(() => completions[0]!())
  expect(activeFrames()).toBe(1)
  expect(done).not.toHaveBeenCalled()
  frame(100)
  act(() => completions[1]!())
  expect(done).toHaveBeenCalledTimes(1)
})

it('reports native easing fallback only in development', () => {
  const fx = 'scanline ease:steps(2,jump-none)'
  expect(mount({ fx }).warning).toHaveBeenCalledWith(expect.stringContaining('has no JS equivalent'))
  const globals = globalThis as unknown as { __DEV__: boolean }
  const dev = globals.__DEV__
  try {
    globals.__DEV__ = false
    expect(mount({ fx }).warning).not.toHaveBeenCalled()
  } finally {
    globals.__DEV__ = dev
  }
})

it('does not keep an offscreen controller running for an attachment with no paint', () => {
  function Pair() {
    const motion = useKui('wave-blob')
    return <Kui.Provider reporter={{ warn: jest.fn() }}>
      <Kui motion={motion}><Probe /></Kui>
      <Kui.Text motion={motion}>Text</Kui.Text>
    </Kui.Provider>
  }
  box.y = 2000
  render(<Pair />)
  act(() => controller.play())
  measure()
  expect(activeFrames()).toBe(0)
  expect(controller.elapsed.value).toBe(0)
})

it('holds and resumes the Ambient example starfield on ordinary scrolling without a layout event', () => {
  const tree = render(<Kui.Provider><Ambient /></Kui.Provider>)
  const button = tree.root.findAllByType(Button).find(({ props }) => props.title === 'starfield')!
  act(() => button.props.onPress())
  const scroller = tree.root.findByType(ScrollView)
  // The viewport stays fixed while scrolling moves only the measured preview.
  scroller.instance.measureInWindow = (read: (x: number, y: number, w: number, h: number) => void) => read(0, 0, 300, 250)
  measure()
  expect(activeFrames()).toBe(1)
  frame(1000)
  const pattern = tree.root.findAllByType(Pattern)[0]!
  const start = painted(pattern).x
  expect(start).toBeGreaterThan(0)
  const scroll = (y: number) => {
    box.y = -y
    act(() => scroller.props.onScroll?.({ nativeEvent: {
      contentOffset: { x: 0, y }, layoutMeasurement: { width: 300, height: 250 }, contentSize: { width: 300, height: 1500 },
      contentInset: { top: 0, right: 0, bottom: 0, left: 0 },
    } }))
    measure()
  }
  scroll(250)
  expect(activeFrames()).toBe(0)
  frame(1000)
  expect(painted(pattern).x).toBe(start)
  scroll(0)
  expect(activeFrames()).toBe(1)
  frame(null, 2500)
  expect(painted(pattern).x).toBe(start)
  frame(1000)
  expect(painted(pattern).x).toBeGreaterThan(start)
})
