import { View } from 'react-native'
import Svg, { Path, Rect } from 'react-native-svg'
import { act, create } from 'react-test-renderer'
import type { ReactTestRenderer } from 'react-test-renderer'
import * as worklets from 'react-native-worklets'
import { Kui, useKui } from '../../src/native/index'
import type { Fx, KuiController, KuiInputs } from '../../src/native/index'
import { clamp01 } from '../../src/shared/scroll/progress'
import { dashAt } from '../../src/shared/svg/draw'
import { answerOs } from './os'

type TestFrame = { read: (info: { timeSincePreviousFrame: number }) => void; active: boolean }
const mockFrames = new Set<TestFrame>()
jest.mock('react-native-reanimated', () => ({
  __esModule: true, ...jest.requireActual('react-native-reanimated'),
  useFrameCallback: (read: TestFrame['read']) => {
    const { useRef } = jest.requireActual('react')
    const frame: TestFrame = useRef({ read, active: false, setActive(active: boolean) { this.active = active } }).current
    frame.read = read
    mockFrames.add(frame)
    return frame
  },
}))

const trees: ReactTestRenderer[] = []
beforeEach(() => {
  jest.spyOn(worklets, 'scheduleOnUI').mockImplementation((fn: (...args: unknown[]) => void, ...args: unknown[]) => fn(...args))
  jest.spyOn(worklets, 'scheduleOnRN').mockImplementation((fn: (...args: unknown[]) => void, ...args: unknown[]) => fn(...args))
})
afterEach(() => {
  act(() => trees.splice(0).forEach((tree) => tree.unmount()))
  mockFrames.clear()
  jest.restoreAllMocks()
})

function mount(fx: Fx, initial?: KuiInputs, attached = true) {
  let controller!: KuiController
  const reporter = { warn: jest.fn() }
  function Scene({ inputs }: Readonly<{ inputs?: KuiInputs }>) {
    controller = useKui(attached ? fx : '')
    return <Kui.Provider reporter={reporter}>
      <Kui fx={attached ? undefined : fx} motion={attached ? controller : undefined} inputs={inputs} />
    </Kui.Provider>
  }
  let tree!: ReactTestRenderer
  act(() => { tree = create(<Scene inputs={initial} />) })
  trees.push(tree)
  const meters = () => tree.root.findAllByType(View).filter((node) => node.props.accessibilityRole === 'progressbar')
  return {
    root: tree.root, warn: reporter.warn, meters, motion: controller,
    access: () => meters()[0]!.props.accessibilityValue,
    read: (shape: typeof Path | typeof Rect) => tree.root.findAllByType(shape).find((node) => node.props.jestAnimatedProps)!,
    seek: (value: number) => act(() => controller.seek(value)),
    update: (inputs: KuiInputs) => act(() => tree.update(<Scene inputs={inputs} />)),
  }
}

it.each([
  ['progress-ring', 'M50 8 A42 42 0 0 1 50 92 A42 42 0 0 1 50 8', 263.8937829, 131.9468915],
  ['gauge-sweep', 'M10 50 A40 40 0 0 1 90 50', 125.6637061, 62.8318531],
  ['donut-sweep', 'M50 12 A38 38 0 0 1 50 88 A38 38 0 0 1 50 12', 238.7610417, 119.3805208],
])('[preset %s] paints the shared sweep from empty to full through the playhead', (preset, d, length, half) => {
  const view = mount(`${preset} 1000ms linear`)
  const path = view.read(Path)
  expect(path.props.d).toBe(d)
  expect(path.props.strokeDasharray[0]).toBeCloseTo(length)
  expect(path.props.strokeDasharray[1]).toBeCloseTo(length)
  expect(path.props.jestAnimatedProps.value.strokeDashoffset).toBeCloseTo(length)
  view.seek(0.5)
  expect(path.props.jestAnimatedProps.value.strokeDashoffset).toBeCloseTo(half)
  view.seek(1)
  expect(path.props.jestAnimatedProps.value.strokeDashoffset).toBe(0)
  view.seek(0.5)
  expect(path.props.jestAnimatedProps.value.strokeDashoffset).toBeCloseTo(half)
  expect(view.warn).not.toHaveBeenCalled()
})

it('clamps controlled input to the accessible range without replaying', () => {
  const view = mount('progress-ring 0ms', { meter: { value: 1.4, label: 'Download' } }, false)
  const path = view.read(Path)
  expect(path.props.jestAnimatedProps.value.strokeDashoffset).toBe(0)
  expect(view.access()).toEqual({ min: 0, max: 100, now: 100 })
  expect(view.meters()[0]!.props.accessibilityLabel).toBe('Download')
  view.update({ meter: { value: 0.5 } })
  expect(path.props.jestAnimatedProps.value.strokeDashoffset).toBeCloseTo(131.9468915)
  view.update({ meter: { value: -0.1 } })
  expect(path.props.jestAnimatedProps.value.strokeDashoffset).toBeCloseTo(263.8937829)
  expect(view.access()).toEqual({ min: 0, max: 100, now: 0 })
})

it('[preset progress-segments] lights three of five segments, then changes only palette paint', () => {
  const meter = { value: 3 / 5, label: 'Steps', count: 5 }
  const view = mount({ effect: 'progress-segments', duration: 0 }, { meter }, false)
  const clip = view.read(Rect)
  const active = () => view.root.findAllByType(Rect).filter(({ props }) => props.fill === '#176181' || props.fill === '#963511')
  expect(active().map(({ props }) => [props.x, props.width])).toEqual([[0, 16], [20, 16], [40, 16], [60, 16], [80, 16]])
  expect(clip.props.jestAnimatedProps.value.width).toBe(60)
  expect(view.meters()).toHaveLength(1)
  expect(view.access()).toEqual({ text: '3 of 5' })
  expect(view.root.findByType(Svg).props).toMatchObject({ accessibilityElementsHidden: true, importantForAccessibility: 'no-hide-descendants' })
  view.update({ meter: { ...meter, palette: { active: '#963511', track: '#efcfbe' } } })
  expect(active().map(({ props }) => [props.x, props.width, props.fill])).toEqual([
    [0, 16, '#963511'], [20, 16, '#963511'], [40, 16, '#963511'], [60, 16, '#963511'], [80, 16, '#963511'],
  ])
  expect(view.root.findAllByType(Rect).filter(({ props }) => props.fill === '#efcfbe')).toHaveLength(5)
  expect(clip.props.jestAnimatedProps.value.width).toBe(60)
  expect(view.access()).toEqual({ text: '3 of 5' })
  expect(view.meters()[0]!.props.accessibilityLabel).toBe('Steps')
})

it('[preset progress-bar] moves the leading-edge bar across authored start fractions and keeps one accessible target', () => {
  const view = mount([
    { effect: 'progress-bar', duration: 200, ease: 'linear', from: 0.2 },
    { effect: 'progress-bar', duration: 200, ease: 'linear', from: 0.5, at: 'after' },
    { effect: 'fade-in', duration: 200 },
  ], { meter: { value: 0.8 } })
  const clip = view.read(Rect)
  for (const [progress, width] of [[0, 16], [0.25, 48], [0.75, 60], [1, 80]] as const) {
    view.seek(progress)
    expect(clip.props.jestAnimatedProps.value.width).toBeCloseTo(width)
    expect(view.access()).toEqual({ min: 0, max: 100, now: 80 })
  }
  expect(view.meters()).toHaveLength(1)
  expect(view.warn).not.toHaveBeenCalled()
})

it('[preset star-rating-fill] clips a fractional star and falls back to five stars for a nonfinite count', () => {
  const view = mount('star-rating-fill 0ms', { meter: { value: 0.7, count: Infinity } }, false)
  expect(view.root.findAllByType(Path)).toHaveLength(10)
  expect(view.read(Rect).props.jestAnimatedProps.value.width).toBe(70)
  expect(view.access()).toEqual({ text: '3.5 of 5' })
})

it('[preset sparkline-draw] uses shared chart geometry and measures a sparkline in its authored viewBox', () => {
  const view = mount('sparkline-draw 1000ms linear', {
    svg: { viewBox: '5 10 40 20', values: [{ key: 'a', value: 1 }, { key: 'b', value: 1 }] },
  })
  view.seek(0.5)
  expect(view.root.findByType(Svg).props.viewBox).toBe('5 10 40 20')
  expect(view.read(Path).props).toMatchObject({ d: 'M15,12 L35,12', strokeWidth: 2, strokeDasharray: [20, 20] })
  expect(view.read(Path).props.jestAnimatedProps.value.strokeDashoffset).toBe(10)
  expect(view.warn).not.toHaveBeenCalled()
  for (const worklet of [clamp01, dashAt]) expect(worklet).toHaveProperty('__workletHash', expect.any(Number))
})

it('honors a custom SVG path and measured length for a stroke meter', () => {
  const view = mount('gauge-sweep 1000ms linear', {
    svg: { viewBox: '0 0 100 60', paths: { gauge: { d: 'M5 10 H85', pathLength: 80, strokeWidth: 4 } } },
  })
  view.seek(0.5)
  expect(view.read(Path).props).toMatchObject({ d: 'M5 10 H85', strokeWidth: 4, strokeDasharray: [80, 80] })
  expect(view.read(Path).props.jestAnimatedProps.value.strokeDashoffset).toBe(40)
  view.update({ svg: { viewBox: '0 0 100 60', paths: { gauge: { d: 'M5 10 H85' } } } })
  expect(view.read(Path).props).toMatchObject({ strokeWidth: 10, strokeDasharray: [80, 80] })
})

it.each([
  [undefined, /at least two/],
  [{ viewBox: '0 0 100 40', values: [{ key: 'a', value: -1 }, { key: 'b', value: 1 }] }, /finite, nonnegative/],
  [{ viewBox: '0 0 0 40' }, /valid SVG viewBox/],
  [{ viewBox: '0 0 100 40', paths: { empty: { d: 'M5 10' } } }, /invalid or empty SVG geometry/],
] as const)('refuses sparkline artwork that cannot paint (%j)', (svg, warning) => {
  const view = mount('sparkline-draw', { svg })
  expect(view.meters()).toHaveLength(0)
  expect(view.warn).toHaveBeenCalledTimes(1)
  expect(view.warn).toHaveBeenCalledWith(expect.stringMatching(warning))
})

it('paints the controlled target with reduced motion disabled by policy', () => {
  answerOs(true)
  const view = mount('progress-ring 1000ms linear rm:disable', { meter: { value: 0.75 } })
  expect(view.read(Path).props.jestAnimatedProps.value.strokeDashoffset).toBeCloseTo(65.9734457)
  expect(view.access()).toEqual({ min: 0, max: 100, now: 75 })
})

it('reports the same sampled fraction that the uncontrolled ring paints while paused and reversed', () => {
  const view = mount('progress-ring 1000ms linear')
  const path = view.read(Path)
  act(() => { view.motion.play(); view.motion.seek(0.5); view.motion.pause() })
  expect(view.motion.state.value).toBe('paused')
  expect(path.props.jestAnimatedProps.value.strokeDashoffset).toBeCloseTo(131.9468915)
  expect(view.access()).toEqual({ min: 0, max: 100, now: 50 })
  act(() => { view.motion.reverse(); view.motion.play() })
  act(() => mockFrames.forEach((frame) => { if (frame.active) frame.read({ timeSincePreviousFrame: 250 }) }))
  act(() => view.motion.pause())
  expect(path.props.jestAnimatedProps.value.strokeDashoffset).toBeCloseTo(197.9203372)
  expect(view.access()).toEqual({ min: 0, max: 100, now: 25 })
  expect(view.meters()).toHaveLength(1)
})

it('bounds running accessibility updates but publishes the sampled meter value on pause', () => {
  jest.spyOn(Date, 'now').mockReturnValue(1000)
  const view = mount('progress-bar 1000ms linear from:0')
  act(() => { view.motion.play(); view.motion.seek(0.5) })
  expect(view.access()).toEqual({ min: 0, max: 100, now: 50 })
  act(() => view.motion.seek(0.55))
  expect(view.read(Rect).props.jestAnimatedProps.value.width).toBeCloseTo(55)
  expect(view.access()).toEqual({ min: 0, max: 100, now: 50 })
  act(() => view.motion.pause())
  expect(view.access()).toEqual({ min: 0, max: 100, now: 55 })
})
