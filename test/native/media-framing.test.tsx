import { Image, ScrollView, StyleSheet, Text, View } from 'react-native'
import type { LayoutRectangle } from 'react-native'
import Animated from 'react-native-reanimated'
import { Image as SvgImage, Polygon, RNSVGFeGaussianBlur, RNSVGGroup, RNSVGPath } from 'react-native-svg'
import { act, create } from 'react-test-renderer'
import type { ReactTestRenderer } from 'react-test-renderer'
import * as worklets from 'react-native-worklets'
import { Kui, useKui } from '../../src/native/index'
import type { KuiController, MediaInputs } from '../../src/native/index'
import { segment } from '../../src/native/media/flight'
import { flightStart } from '../../src/shared/media/flight'
import { answerOs } from './os'

type Worklet = (() => unknown) & { __workletHash?: number; __closure?: readonly unknown[] }
let mockFlightQueue: (() => void)[] | undefined
const mockPainters = new Set<Worklet>()
const mockFrames = new Set<{ read: (info: object) => void; active: boolean }>()
jest.mock('react-native-reanimated', () => {
  const { useRef } = jest.requireActual('react')
  const actual = jest.requireActual('react-native-reanimated')
  return {
    __esModule: true, ...actual,
    useAnimatedProps(updater: Worklet, deps?: unknown[]) {
      mockPainters.add(updater)
      return actual.useAnimatedProps(updater, deps)
    },
    useAnimatedStyle(updater: Worklet, deps?: unknown[]) {
      mockPainters.add(updater)
      return actual.useAnimatedStyle(updater, deps)
    },
    useSharedValue(initial: unknown) {
      const value = actual.useSharedValue(initial)
      const { useMemo } = jest.requireActual('react')
      // Model Reanimated's asynchronous JS writes to a flight path. UI writes are immediate.
      return useMemo(() => initial && typeof initial === 'object' && 'first' in initial && 'last' in initial
        ? new Proxy(value, {
          set(target, key, next) {
            if (key !== 'value' || !mockFlightQueue) return Reflect.set(target, key, next)
            mockFlightQueue.push(() => { Reflect.set(target, key, next) })
            return true
          },
        }) : value, [value])
    },
    useFrameCallback(read: (info: object) => void) {
      const frame = useRef({ read, active: false, setActive(active: boolean) { this.active = active } }).current
      frame.read = read
      mockFrames.add(frame)
      return frame
    },
  }
})

const trees: ReactTestRenderer[] = []
const original = { uri: 'original.png' }
const alternate = { uri: 'alternate.png' }
const media = { image: original, viewBox: '0 0 200 100' }
const rect = (x: number, y: number, width: number, height: number): LayoutRectangle => ({ x, y, width, height })
const layout = (width: number, height: number) => ({ nativeEvent: { layout: rect(0, 0, width, height) } })

beforeEach(() => {
  jest.useFakeTimers()
  answerOs(false)
  mockFrames.clear()
  mockPainters.clear()
  jest.spyOn(worklets, 'scheduleOnUI').mockImplementation((fn: (...args: unknown[]) => void, ...args: unknown[]) => fn(...args))
  jest.spyOn(worklets, 'scheduleOnRN').mockImplementation((fn: (...args: unknown[]) => void, ...args: unknown[]) => fn(...args))
})
afterEach(() => {
  act(() => trees.splice(0).forEach((tree) => tree.unmount()))
  mockFlightQueue = undefined
  jest.restoreAllMocks()
  jest.useRealTimers()
})

function mount(fx: string, inputs: MediaInputs = media, scroll = false) {
  let motion!: KuiController
  let tree!: ReactTestRenderer
  const warn = jest.fn()
  function Scene({ source }: { source: MediaInputs }) {
    motion = useKui(fx)
    const node = <Kui motion={motion} inputs={{ media: source }} style={{ width: 200, height: 100 }}>
      <Text>Readable fallback</Text>
    </Kui>
    return scroll ? <Kui.ScrollView>{node}</Kui.ScrollView> : node
  }
  const scene = (source: MediaInputs, focused: boolean) => <Kui.Provider reporter={{ warn }} focused={focused}><Scene source={source} /></Kui.Provider>
  act(() => { tree = create(scene(inputs, true)) })
  trees.push(tree)
  return {
    tree, warn, motion,
    seek: (p: number) => act(() => motion.seek(p)),
    update: (source: MediaInputs, focused = true) => act(() => tree.update(scene(source, focused))),
    measure: (width: number, height: number) => {
      const stage = tree.root.findAllByType(View).find(({ props }) => props.accessibilityElementsHidden && props.onLayout)!
      act(() => { stage.props.onLayout(layout(width, height)); jest.advanceTimersByTime(32) })
    },
    matrix: () => tree.root.findAllByType(RNSVGGroup).find(({ props }) => props.jestAnimatedProps)!.props.jestAnimatedProps.value.matrix as number[],
    images: () => tree.root.findAllByType(Image),
  }
}

const tick = (ms: number) => act(() => {
  for (const frame of mockFrames) if (frame.active) frame.read({ timeSincePreviousFrame: ms })
  // Jest suppresses re-entrant mapper runs. Flush the paint after the frame selection reaction.
  const { __mapperRun: flushPaint } = globalThis as typeof globalThis & { __mapperRun: () => void }
  flushPaint()
})

it.each([
  ['ken-burns 1000ms linear distance:40px scale:1.1', 1, [1.4, 0, -40]],
  ['ken-burns-out 1000ms linear distance:40px scale:1.6', 0, [1.6, -100, -30]],
])('[preset %s] keeps a 200×100 crop covered at the maximum pan in', (fx, progress, expected) => {
  const [scale, left, top] = expected as number[]
  const view = mount(fx)
  view.measure(200, 100)
  view.seek(progress)
  const [sx, zeroY, zeroX, sy, x, y] = view.matrix()
  expect([zeroY, zeroX]).toEqual([0, 0])
  expect(sx).toBeCloseTo(scale!)
  expect(sy).toBeCloseTo(scale!)
  expect(x).toBeCloseTo(left!)
  expect(y).toBeCloseTo(top!)
  expect(x! + sx! * 200).toBeGreaterThanOrEqual(200)
  expect(y! + sy! * 100).toBeGreaterThanOrEqual(100)
})

it('[preset image-parallax-frame] drives framed parallax from real scroll samples and keeps fixed overscan after resizing', () => {
  const view = mount('image-parallax-frame timeline:scroll distance:25% linear', media, true)
  view.measure(200, 100)
  const receive = view.tree.root.findByType(Animated.ScrollView).props.onScrollWorklet.workletEventHandler.worklet
  const scroll = (y: number) => {
    const event = {
    eventName: 'onScroll', contentOffset: { x: 0, y }, layoutMeasurement: { width: 200, height: 100 }, contentSize: { width: 200, height: 500 },
    contentInset: { top: 0, right: 0, bottom: 0, left: 0 },
    }
    act(() => {
      receive(event)
      view.tree.root.findByType(ScrollView).props.onScroll({ nativeEvent: event })
      jest.advanceTimersByTime(32)
    })
  }
  scroll(0)
  expect(view.matrix()).toEqual([1.5, 0, 0, 1.5, -50, -50])
  scroll(200)
  expect(view.matrix()).toEqual([1.5, 0, 0, 1.5, -50, -25])
  view.measure(200, 160)
  scroll(400)
  expect(view.matrix()).toEqual([1.5, 0, 0, 1.5, -50, 0])
  view.measure(0, 0)
  expect(view.tree.root.findAllByType(SvgImage)).toHaveLength(0)
})

it('[preset before-after-wipe] uses the B35 mask for a 50% foreground wipe, leaving the base image underneath', () => {
  const view = mount('before-after-wipe 1000ms linear', { ...media, after: alternate })
  view.measure(200, 100)
  view.seek(0.5)
  const root = view.tree.root
  expect(root.findAllByType(SvgImage).map(({ props }) => props.href)).toEqual([original, alternate])
  expect(root.findByType(RNSVGPath).props.jestAnimatedProps.value.d).toBe('M0,0 H100 V100 H0 Z')
})

it('hands off sequential framing effects while an ordinary host step shares the clock', () => {
  const view = mount('ken-burns 200ms linear, fade-in 200ms linear at:with, before-after-wipe 200ms linear at:after',
    { ...media, after: alternate })
  view.measure(200, 100)
  const layers = () => view.tree.root.findAllByType(View).flatMap(({ props }) => {
    const style = StyleSheet.flatten(props.style)
    const opacity = props.jestAnimatedStyle?.value.opacity
    return style?.position === 'absolute' && opacity !== undefined ? [opacity] : []
  })
  view.seek(0.25)
  expect(layers()).toEqual([1, 0])
  view.seek(0.75)
  expect(layers()).toEqual([0, 1])
  expect(view.tree.root.findByType(RNSVGPath).props.jestAnimatedProps.value.d).toBe('M0,0 H100 V100 H0 Z')
})

it('[preset slat-assemble] covers the fitted image without gaps and honors the outside-alternating stagger ranks', () => {
  const view = mount('slat-assemble slats:4 200ms stagger:100ms linear', media)
  view.measure(200, 100)
  expect(view.tree.root.findAllByType(SvgImage).map(({ props }) => [props.width, props.height, props.preserveAspectRatio]))
    .toEqual(Array.from({ length: 4 }, () => [200, 100, 'xMidYMid slice']))
  expect(view.tree.root.findAllByType(Polygon).map(({ props }) => props.points)).toEqual([
    '-1.00 350.00, -1.00 -250.00, 51.00 -250.00, 51.00 350.00',
    '49.00 350.00, 49.00 -250.00, 101.00 -250.00, 101.00 350.00',
    '99.00 350.00, 99.00 -250.00, 151.00 -250.00, 151.00 350.00',
    '149.00 350.00, 149.00 -250.00, 201.00 -250.00, 201.00 350.00',
  ])
  const slats = () => view.tree.root.findAllByType(View).flatMap(({ props }) => {
    const style = props.jestAnimatedStyle?.value
    return style?.transform?.[1]?.translateY === undefined ? [] : [style]
  })
  view.seek(0.5)
  // At 250 of 500ms, ranks 0/2/3/1 have moved 200+/50/not yet/150ms respectively.
  expect(slats().map(({ opacity }) => opacity)).toEqual([1, 1, 0, 1])
  slats().forEach(({ transform }, i) => expect(transform[1].translateY).toBeCloseTo([0, 28.5, -38, 9.5][i]!))
  view.seek(1)
  expect(slats().map(({ opacity }) => opacity)).toEqual([1, 1, 1, 1])
  expect(view.warn).not.toHaveBeenCalled()
})

it('falls back on an unreadable stagger and keeps animation timing finite', () => {
  const invalid = mount('slat-assemble slats:2 200ms stagger:calc(100ms) linear')
  expect(invalid.warn).toHaveBeenCalledWith(expect.stringContaining('using default "60ms"'))
  // 200ms per band, plus the second band's 60ms of stagger.
  expect(invalid.motion.declaration?.compiled.spanMs).toBe(260)
})

it('uses an exact stagger with zero-duration bands and supports an angled cut', () => {
  const view = mount('slat-assemble angle:45deg slats:2 0ms stagger:100ms linear')
  view.measure(200, 100)
  const bands = () => view.tree.root.findAllByType(View).filter(({ props }) =>
    props.jestAnimatedStyle?.value.transform?.[1]?.translateY !== undefined)
  view.seek(0.5)
  expect(bands().map(({ props }) => props.jestAnimatedStyle.value.opacity)).toEqual([1, 0])
  expect(bands()[1]!.props.jestAnimatedStyle.value.transform[0].translateX).toBeCloseTo(-53.740115)
  view.seek(1)
  expect(bands().map(({ props }) => props.jestAnimatedStyle.value.opacity)).toEqual([1, 1])
})

it('paints folding horizontal bands and settles decorative motion at the OS preference', () => {
  const folded = mount('slat-assemble axis:horizontal slats:2 fold:true 100ms stagger:0ms linear')
  folded.measure(200, 100)
  const fold = folded.tree.root.findAllByType(View).find(({ props }) => props.jestAnimatedStyle?.value.opacity === 0)!
  const transforms = fold.props.jestAnimatedStyle.value.transform
  expect(transforms[0].translateX).toBeCloseTo(76)
  expect(transforms[2]).toEqual({ perspective: 600 })
  expect(transforms[3]).toEqual({ rotateX: '-38deg' })
  act(() => trees.shift()!.unmount())
  answerOs(true)
  const reduced = mount('ken-burns 1000ms distance:40px')
  reduced.measure(200, 100)
  expect(reduced.matrix()).toEqual([1, 0, 0, 1, 0, 0])
  const slats = mount('slat-assemble slats:2')
  slats.measure(200, 100)
  expect(slats.tree.root.findAllByType(View).filter(({ props }) => props.jestAnimatedStyle?.value.transform?.length === 2 && props.jestAnimatedStyle.value.opacity === 1)).toHaveLength(2)
})

it('[preset image-flight] reuses the last displayed flight box, including lift, and never swaps to a source that did not decode', () => {
  const from = { ...media, destinations: { detail: rect(100, 40, 300, 160) } }
  const view = mount('image-flight destination:detail lift:20px 1000ms linear', from)
  view.measure(200, 100)
  expect(StyleSheet.flatten(view.images()[0]!.props.style)).toMatchObject({ opacity: 0 })
  act(() => view.images()[0]!.props.onLoad())
  const box = () => {
    const { left, top, width, height } = view.images()[0]!.props.jestAnimatedStyle.value
    return { left, top, width: Number(width.toFixed(6)), height: Number(height.toFixed(6)) }
  }
  view.seek(0.5)
  expect(box()).toEqual({ left: 50, top: 0, width: 250, height: 130 })
  const retarget = { ...from, destinations: { detail: rect(150, 80, 150, 90) } }
  view.update({ ...retarget, image: alternate })
  expect(box()).toEqual({ left: 50, top: 0, width: 250, height: 130 })
  expect(view.images().map(({ props }) => [props.source, StyleSheet.flatten(props.style).opacity])).toEqual([[original, undefined], [alternate, 0]])
  const staleDecode = view.images()[1]!.props.onLoad
  view.seek(0.75)
  const halfway = box()
  expect(halfway.left).toBe(100)
  expect(halfway.top).toBe(20)
  expect(halfway.width).toBeCloseTo(200)
  expect(halfway.height).toBeCloseTo(110)
  view.seek(0.25)
  expect(box()).toEqual({ left: 25, top: 0, width: 225, height: 115 })
  const third = { uri: 'third.png' }
  view.update({ ...retarget, image: third })
  act(() => staleDecode())
  expect(view.images().map(({ props }) => [props.source, StyleSheet.flatten(props.style).opacity])).toEqual([[original, undefined], [third, 0]])
  act(() => view.images()[1]!.props.onLoad())
  expect(view.images().map(({ props }) => [props.source, StyleSheet.flatten(props.style).opacity])).toEqual([[third, undefined]])
  view.seek(1)
  expect(box()).toEqual({ left: 150, top: 80, width: 150, height: 90 })
  view.update({ ...from, image: third })
  expect(box()).toEqual({ left: 100, top: 40, width: 300, height: 160 })
})

it('lands a reduced-motion flight without traversing the overlay path', () => {
  answerOs(true)
  const view = mount('image-flight destination:detail lift:20px 1000ms', { ...media, destinations: { detail: rect(90, 30, 80, 55) } })
  view.measure(200, 100)
  expect(view.images()[0]!.props.jestAnimatedStyle.value).toEqual({ left: 90, top: 30, width: 80, height: 55 })
})

it('[preset line-boil] cycles decoded drawings by fps and does not advance on a focus or playhead hold', () => {
  const source = { ...media, frames: [original, alternate, { uri: 'frame-three.png' }] }
  const view = mount('line-boil fps:10', source)
  view.measure(200, 100)
  const poses = () => view.images().map(({ props }) => props.jestAnimatedStyle.value.opacity)
  act(() => view.motion.play())
  tick(100)
  expect(poses()).toEqual([1, 0, 0])
  act(() => view.images().forEach(({ props }) => props.onLoad()))
  expect(poses()).toEqual([0, 1, 0])
  view.update(source, false)
  tick(1000)
  expect(poses()).toEqual([0, 1, 0])
  view.update(source)
  tick(100)
  expect(poses()).toEqual([0, 0, 1])
  act(() => view.motion.pause())
  tick(100)
  expect(poses()).toEqual([0, 0, 1])
  act(() => view.motion.play())
  tick(100)
  expect(poses()).toEqual([1, 0, 0])
  expect(view.motion.progress.value).toBeUndefined()
})

it('holds a loaded drawing under reduced motion and reports a missing frame source', () => {
  answerOs(true)
  const view = mount('line-boil fps:8', { ...media, frames: [original, alternate] })
  view.measure(200, 100)
  act(() => view.images().forEach(({ props }) => props.onLoad()))
  act(() => view.motion.play())
  tick(125)
  expect(view.images().map(({ props }) => props.jestAnimatedStyle.value.opacity)).toEqual([1, 0])
  expect(view.motion.elapsed.value).toBe(0)
  const warn = jest.fn()
  act(() => { trees.push(create(<Kui.Provider reporter={{ warn }}><Kui fx="line-boil" /></Kui.Provider>)) })
  expect(warn).toHaveBeenCalledWith('"line-boil": line-boil requires inputs.media.frames')
})

it.each([
  ['line-boil', media, 'requires inputs.media.frames'],
  ['line-boil', { ...media, frames: [] }, 'requires inputs.media.frames'],
  ['ken-burns', { viewBox: media.viewBox }, 'requires inputs.media.image'],
  ['before-after-wipe', media, 'requires inputs.media.after'],
  ['image-flight destination:bad', { ...media, destinations: { bad: rect(0, 0, 0, 20) } }, 'requires a positive measured'],
  ['image-flight destination:bad', { ...media, destinations: { bad: rect(0, 0, 20, -1) } }, 'requires a positive measured'],
  ['image-flight destination:bad', { ...media, destinations: { bad: rect(Infinity, 0, 20, 20) } }, 'requires a positive measured'],
  ['image-flight destination:absent', media, 'requires a positive measured'],
  ['image-flight lift:5em', media, 'cannot convert here'],
  ["slat-assemble ease:'steps(2, jump-none)'", media, 'ease-out'],
  ['line-boil timeline:scroll', { ...media, frames: [original] }, 'has no native media driver'],
])('reports %s without a usable binding and keeps children readable', (fx, inputs, warning) => {
  const view = mount(fx, inputs)
  expect(view.warn.mock.calls.flat().join('\n')).toContain(warning)
  expect(view.tree.root.findAllByType(Text)[0]!.props.children).toBe('Readable fallback')
  expect(view.images()).toHaveLength(0)
})

it('keeps the captured framing geometry and timing helpers workletized', () => {
  mount('ken-burns').measure(200, 100)
  mount('slat-assemble slats:2').measure(200, 100)
  mount('image-flight destination:detail', { ...media, destinations: { detail: rect(30, 20, 80, 50) } }).measure(200, 100)
  const painters = [...mockPainters].filter(({ name }) => name.startsWith('framingTsx'))
  const captured = new Map<string, Worklet>()
  const visit = (fn: Worklet) => {
    if (captured.has(fn.name)) return
    captured.set(fn.name, fn)
    for (const value of fn.__closure ?? []) {
      if (typeof value === 'function' && !value.name.startsWith('cov_')) visit(value as Worklet)
    }
  }
  painters.forEach(visit)
  expect([...captured.keys()]).toEqual(expect.arrayContaining(['paintSample', 'activePaint', 'applyCurve', 'clamp01', 'flightBox', 'mix']))
  for (const [name, fn] of captured) expect([name, typeof fn.__workletHash]).toEqual([name, 'number'])
})

it('paints a Ken Burns pan, left wipe and blur on the same bound image and clock', () => {
  const view = mount('ken-burns 900ms linear, wipe-left 900ms linear, blur-in 900ms linear')
  view.measure(200, 100)
  view.seek(0.5)
  const [scale, , , , x] = view.matrix()
  expect(scale).toBeCloseTo(1.12)
  expect(x).toBeCloseTo(0)
  const root = view.tree.root
  expect(root.findByType(RNSVGPath).props.jestAnimatedProps.value.d).toBe('M100,0 H200 V100 H100 Z')
  expect(root.findByType(RNSVGFeGaussianBlur).props.jestAnimatedProps.value).toMatchObject({ stdDeviationX: 6, stdDeviationY: 6 })
  const surface = root.findAllByType(RNSVGGroup).find(({ props }) => props.filter && props.clipPath)!
  expect(surface.findByType(SvgImage).props.href).toEqual(original)
  expect(view.warn).not.toHaveBeenCalled()
})

it('diagnoses a mask or filter that cannot share a framed surface', () => {
  const view = mount('line-boil fps:10, wipe-left 900ms, blur-in 900ms', { ...media, frames: [original, alternate] })
  view.measure(200, 100)
  expect(view.warn).toHaveBeenCalledWith(expect.stringMatching(/"wipe-left".*cannot share.*line-boil/))
  expect(view.warn).toHaveBeenCalledWith(expect.stringMatching(/"blur-in".*cannot share.*line-boil/))
  expect(view.images()).toHaveLength(2)
})

it('splices a retarget at x=55 when the UI advances from .50 to .55 before applying it', () => {
  const from = { ...media, destinations: { detail: rect(100, 0, 200, 100) } }
  const view = mount('image-flight destination:detail lift:0px 1000ms linear', from)
  view.measure(200, 100)
  act(() => { view.images()[0]!.props.onLoad(); view.motion.play() })
  const left = () => view.images()[0]!.props.jestAnimatedStyle.value.left
  tick(500)
  expect(left()).toBe(50)
  const queue: (() => void)[] = []
  mockFlightQueue = queue
  jest.mocked(worklets.scheduleOnUI).mockImplementation((fn, ...args) => queue.push(() => fn(...args)))
  view.update({ ...from, destinations: { detail: rect(300, 0, 200, 100) } })
  tick(50)
  expect(left()).toBeCloseTo(55)
  mockFlightQueue = undefined
  act(() => queue.splice(0).forEach((write) => write()))
  expect(left()).toBeCloseTo(55)
  tick(225)
  expect(left()).toBeCloseTo(177.5)
})

it('shows the first usable boil frame when frame zero errors and keeps the last painted frame on a failed slot', () => {
  const view = mount('line-boil fps:10', { ...media, frames: [original, alternate, { uri: 'third.png' }] })
  view.measure(200, 100)
  const poses = () => view.images().map(({ props }) => props.jestAnimatedStyle.value.opacity)
  const frames = view.images()
  act(() => frames[0]!.props.onError?.({ nativeEvent: { error: 'decode failed' } }))
  tick(0)
  expect(poses()).toEqual([0, 0, 0])
  act(() => {
    frames[2]!.props.onLoad()
    frames[1]!.props.onLoad()
    view.motion.play()
  })
  expect(poses()).toEqual([0, 0, 1])
  tick(100)
  expect(poses()).toEqual([0, 1, 0])
  tick(100)
  expect(poses()).toEqual([0, 0, 1])
  tick(100)
  expect(poses()).toEqual([0, 0, 1])
})


it('keeps the shared numeric flight start inside the native retarget worklet closure', () => {
  const retarget = segment as unknown as Worklet
  expect(Object.values(retarget.__closure ?? {})).toContain(flightStart)
  expect(typeof (flightStart as unknown as Worklet).__workletHash).toBe('number')
})
