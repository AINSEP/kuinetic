import { View } from 'react-native'
import type { LayoutRectangle, ViewStyle } from 'react-native'
import * as reanimated from 'react-native-reanimated'
import { Path, RNSVGGroup } from 'react-native-svg'
import { act, create } from 'react-test-renderer'
import type { ReactTestInstance, ReactTestRenderer } from 'react-test-renderer'
import * as worklets from 'react-native-worklets'
import { Kui, useKui } from '../../src/native/index'
import type { KuiController, KuiProps } from '../../src/native/index'
import { compileDeclaration } from '../../src/native/compile/index'
import * as geometry from '../../src/native/path/geometry'
import { normalizeFx } from '../../src/shared/fx'

const mockFrames = new Set<{ read(info: { timeSincePreviousFrame: number }): void; active: boolean }>()
jest.mock('react-native-reanimated', () => {
  const { useRef } = jest.requireActual('react')
  return {
    __esModule: true, ...jest.requireActual('react-native-reanimated'),
    useFrameCallback(read: (info: object) => void) {
      const frame = useRef({ read, active: false, setActive(active: boolean) { this.active = active } }).current
      frame.read = read
      mockFrames.add(frame)
      return frame
    },
  }
})

const trees: ReactTestRenderer[] = []
beforeEach(() => {
  mockFrames.clear()
  jest.spyOn(worklets, 'scheduleOnUI').mockImplementation((fn: (...args: unknown[]) => void, ...args: unknown[]) => fn(...args))
})
afterEach(() => {
  act(() => trees.splice(0).forEach((tree) => tree.unmount()))
  jest.restoreAllMocks()
})

const LINE = 'motion-path 1000ms linear path:"M0 0 L100 0"'
const BOX = { x: 0, y: 0, width: 20, height: 20 }
const { getAnimatedStyle } = reanimated as unknown as { getAnimatedStyle(component: object): Record<string, unknown> }
const triggerLayout = (node: ReactTestInstance, layout: LayoutRectangle) =>
  act(() => node.props.onLayout({ nativeEvent: { layout } }))

function mount(fx: string, props: KuiProps = {}) {
  let controller!: KuiController
  const reporter = { warn: jest.fn() }
  function Scene({ declaration }: Readonly<{ declaration: string }>) {
    controller = useKui(declaration)
    return <Kui motion={controller} {...props} testID="mover" />
  }
  const scene = (declaration: string) => <Kui.Provider reporter={reporter}><Scene declaration={declaration} /></Kui.Provider>
  let tree!: ReactTestRenderer
  act(() => { tree = create(scene(fx)) })
  trees.push(tree)
  const mover = () => tree.root.findAllByType(View).find((view) => view.props.testID === 'mover')!
  return {
    tree, reporter, mover,
    update: (declaration: string) => act(() => tree.update(scene(declaration))),
    seek: (progress: number) => act(() => controller.seek(progress)),
    reverse: () => act(() => controller.reverse()),
    play: () => act(() => controller.play()),
    layout: (box = BOX) => triggerLayout(tree.root.findAllByType(View).find((view) =>
      view.props.collapsable === false && view.props.children?.props.testID === 'mover')!, box),
  }
}

function expectOffset(view: ReturnType<typeof mount>, x: number, y: number, rotate: string) {
  // getAnimatedStyle throws when an authored inline style value is undefined.
  const transform = view.mover().props.jestAnimatedStyle.value.transform as [{ translateX: number }, { translateY: number }, { rotate: string }]
  expect(transform[0].translateX).toBeCloseTo(x)
  expect(transform[1].translateY).toBeCloseTo(y)
  expect(transform[2]).toEqual({ rotate })
}

it('seeks a 25–75% span and keeps static rotation and authored transforms in order', () => {
  const view = mount(`${LINE} from:25% to:75%, rotate-static angle:30deg`, { style: { transform: [{ scale: 1.5 }] } })
  view.layout()
  for (const [progress, x] of [[0, 25], [0.5, 50], [1, 75]] as const) {
    view.seek(progress)
    expect(view.mover()).toHaveAnimatedStyle({ transform: [
      { translateX: x }, { translateY: 0 }, { rotate: '0deg' }, { rotate: '30deg' }, { scale: 1.5 },
    ] })
  }
  expect(view.tree.root.findAllByType(Path)).toHaveLength(0)
})

it('centers a 20-point mover and retraces the same table on yoyo and controller reverse', () => {
  const view = mount(`${LINE} anchor:center rotate:auto repeat:2 yoyo:true`)
  view.layout()
  view.seek(0.125)
  expectOffset(view, 15, -10, '0deg')
  view.seek(0.875)
  expectOffset(view, 15, -10, '180deg')
  view.reverse()
  expectOffset(view, 15, -10, '0deg')
  view.seek(0.125)
  expectOffset(view, 15, -10, '180deg')
  view.play()
  act(() => {
    for (const frame of mockFrames) if (frame.active) frame.read({ timeSincePreviousFrame: 100 })
  })
  expectOffset(view, 5, -10, '180deg')
})

it('faces against travel for rotate:reverse, including a descending range', () => {
  const view = mount(`${LINE} anchor:center rotate:reverse from:75% to:25%`)
  view.layout()
  view.seek(0.25)
  expectOffset(view, 52.5, -10, '0deg')
  view.reverse()
  expectOffset(view, 52.5, -10, '180deg')
})

it('paints the midpoint and tangent of a closepath through the controller', () => {
  const view = mount('motion-path 1000ms linear path:"M0 0 L0 0 V10 Z" anchor:center rotate:auto')
  view.layout()
  view.seek(0.75)
  expect(getAnimatedStyle(view.mover()).transform).toEqual([
    { translateX: -10 }, { translateY: -5 }, { rotate: '-90deg' },
  ])
})

it.each([
  [undefined, 40, -10], ['bottom right', 20, -10], ['5px 75%', 40, -20], [[5, '75%', 0], 40, -20],
] as const)('preserves the path anchor with authored transformOrigin %j', (origin, x, y) => {
  const transformOrigin: ViewStyle['transformOrigin'] = typeof origin === 'object' ? [...origin] : origin
  const view = mount(`${LINE} anchor:center rotate:0.25turn`, { style: { transformOrigin } })
  view.layout()
  view.reverse()
  view.seek(0.5)
  expectOffset(view, x, y, '90deg')
})

it('honors the ordinary effect pivot while the path rotates around its own anchor', () => {
  const view = mount(`${LINE} anchor:center rotate:90deg, rotate-in 1000ms linear origin:right-angle angle:60deg at:with`)
  view.layout()
  view.seek(0.5)
  expectOffset(view, 60, -10, '90deg')
  const style = getAnimatedStyle(view.mover())
  expect(style.transformOrigin).toBe('0% 0%')
  expect((style.transform as object[]).at(-1)).toEqual({ rotate: '30deg' })
})

it('holds a delayed start and shares geometry across consecutive claims on offset', () => {
  const read = jest.spyOn(geometry, 'preparePathGeometry')
  const view = mount(`${LINE} delay:200ms from:10% to:50%, ${LINE} at:after from:70%`)
  view.layout()
  expectOffset(view, 10, 0, '0deg')
  view.seek(0.5) // 1,100ms, just before the first path gives up the offset channel at 1,200ms.
  expectOffset(view, 46, 0, '0deg')
  view.seek(1)
  expectOffset(view, 100, 0, '0deg')
  expect(read).toHaveBeenCalledTimes(1)
})

it('fits the mover and guide together and rebuilds once per changed fitted path', () => {
  const read = jest.spyOn(geometry, 'preparePathGeometry')
  const onLayout = jest.fn()
  const fx = 'motion-path 1000ms linear path:"M0 0 L100 100" viewbox:"0 0 100 100" anchor:center'
  const view = mount(`${fx} guide:true`, { onLayout })
  const overlay = view.tree.root.findAllByType(View).find((node) => node.props.importantForAccessibility === 'no-hide-descendants')!
  const coordinates = () => view.tree.root.findByType(Path).props.d.match(/-?\d+/g).map(Number)
  view.layout({ ...BOX, x: 35, y: 45 })
  expect(onLayout).toHaveBeenCalledWith({ nativeEvent: { layout: { x: 35, y: 45, width: 20, height: 20 } } })
  expect(read).not.toHaveBeenCalled()
  const initial = { ...BOX, width: 220, height: 220 }
  triggerLayout(overlay, initial)
  expect(overlay.props.pointerEvents).toBe('none')
  expect(overlay.props.accessibilityElementsHidden).toBe(true)
  // Svg inserts an outer group. The inner native group receives the guide's matrix.
  expect(overlay.findAllByType(RNSVGGroup).at(-1)?.props.matrix).toEqual([1, 0, 0, 1, 35, 45])
  expect(coordinates()).toEqual([-25, -35, 175, 165])
  view.seek(0.5)
  expectOffset(view, 65, 55, '0deg')
  expect(read).toHaveBeenCalledTimes(1)
  const resized = { ...initial, width: 120 }
  triggerLayout(overlay, resized)
  triggerLayout(overlay, { ...resized })
  expect(coordinates()).toEqual([-25, 15, 75, 115])
  expectOffset(view, 15, 55, '0deg')
  expect(read).toHaveBeenCalledTimes(2)
  view.update(`${fx} guide:false`)
  view.seek(0.5)
  expect(view.tree.root.findAllByType(Path)).toHaveLength(0)
  expectOffset(view, 15, 55, '0deg')
  expect(read).toHaveBeenCalledTimes(2)
})

it.each([
  ['motion-path', [0, 0], [120, 0]], ['path-arc', [0, 0], [160, 0]], ['path-wave', [0, 0], [150, 0]],
  ['path-loop', [0, 0], [0, 0]], ['path-swoop', [-120, 70], [0, 0]],
] as const)('[preset %s] runs on the shared motion path track', (fx, [startX, startY], [endX, endY]) => {
  const compiled = compileDeclaration(normalizeFx(fx))
  expect(compiled.steps[0]).toMatchObject({ support: 'supported', channels: ['offset'], tracks: [{ id: 'kui-motion-travel' }] })
  const view = mount(fx)
  view.layout()
  expectOffset(view, startX, startY, '0deg')
  view.seek(1)
  expectOffset(view, endX, endY, '0deg')
})

it('paints the opposite end of path-loop at half progress even though its endpoints coincide', () => {
  const view = mount('path-loop')
  view.layout()
  // The web preset has two equal reflected cubics meeting at (110, 0).
  view.seek(0.5)
  expectOffset(view, 110, 0, '0deg')
})

it.each([
  ['motion-path path:"M0 0 L0 0" guide:true', /zero length/],
  [`${LINE} viewbox:"0 0 0 100"`, /viewbox expects/],
] as const)('reports unusable paths and leaves a static pose for %s', (fx, warning) => {
  const view = mount(fx)
  if (fx.includes('guide:true')) view.layout()
  expect(view.reporter.warn).toHaveBeenCalledTimes(1)
  expect(view.reporter.warn).toHaveBeenCalledWith(expect.stringMatching(warning))
  expect(getAnimatedStyle(view.mover())).toEqual({ flexGrow: 1, flexShrink: 1 })
  expect(view.tree.root.findAllByType(Path)).toHaveLength(0)
})

it('leaves a scroll-driven motion path at its authored pose without a scroll source', () => {
  const view = mount(`${LINE} timeline:scroll`, { onLayout: jest.fn() })
  view.layout()
  view.seek(0.5)
  expect(view.reporter.warn).toHaveBeenCalledWith('scroll effects require a Kui.ScrollView or Kui.FlatList ancestor')
  expect(getAnimatedStyle(view.mover()).transform).toBeUndefined()
})
