import type { ReactElement } from 'react'
import { View } from 'react-native'
import { Path, Rect, RNSVGGroup } from 'react-native-svg'
import { act, create } from 'react-test-renderer'
import type { ReactTestInstance, ReactTestRenderer } from 'react-test-renderer'
import * as worklets from 'react-native-worklets'
import { Kui, useKui } from '../../src/native/index'
import type { Fx, KuiController, KuiProps, SvgInputs } from '../../src/native/index'
import { dashAt } from '../../src/shared/svg/draw'
import { answerOs } from './os'

jest.mock('react-native-reanimated', () => {
  const frame = { setActive() {} }
  return {
    __esModule: true, ...jest.requireActual('react-native-reanimated'),
    useFrameCallback: () => frame,
  }
})

const d = 'M0 20 H100'
const artwork: SvgInputs = { viewBox: '0 0 100 100', paths: { ink: { d, stroke: '#f00' } } }
const trees: ReactTestRenderer[] = []

beforeEach(() => {
  jest.spyOn(worklets, 'scheduleOnUI').mockImplementation((fn: (...args: unknown[]) => void, ...args: unknown[]) => fn(...args))
})
afterEach(() => {
  act(() => trees.splice(0).forEach((tree) => tree.unmount()))
  jest.restoreAllMocks()
})

function render(scene: ReactElement) {
  let tree!: ReactTestRenderer
  act(() => { tree = create(scene) })
  trees.push(tree)
  return tree
}

function painted(node: ReactTestInstance) {
  return node.props.jestAnimatedProps.value
}

function mount(fx: Fx, svg?: SvgInputs, props: KuiProps = {}) {
  let controller!: KuiController
  const reporter = { warn: jest.fn() }
  function Scene({ input, declaration }: Readonly<{ input?: SvgInputs; declaration: Fx }>) {
    controller = useKui(declaration)
    return <Kui motion={controller} inputs={{ svg: input }} {...props} />
  }
  const scene = (input?: SvgInputs, declaration = fx) => <Kui.Provider reporter={reporter}><Scene input={input} declaration={declaration} /></Kui.Provider>
  const tree = render(scene(svg))
  return {
    root: tree.root,
    warn: reporter.warn,
    update: (input: SvgInputs, declaration?: Fx) => act(() => tree.update(scene(input, declaration))),
    seek: (progress: number) => act(() => controller.seek(progress)),
  }
}

it.each(['draw-stroke', 'draw-signature', 'draw-underline', 'checkmark-draw', 'cross-draw'])('[preset %s] draws a 100-unit path on', (name) => {
  const view = mount(`${name} 1000ms linear`, artwork)
  const path = view.root.findByType(Path)
  for (const [progress, offset] of [[0, 100], [0.5, 50], [1, 0]] as const) {
    view.seek(progress)
    expect(painted(path)).toMatchObject({ strokeDasharray: [100, 100], strokeDashoffset: offset })
  }
  expect(view.warn).not.toHaveBeenCalled()
})

it('accepts measured lengths and declaration overrides, and hands a stroke channel over on time', () => {
  const svg = { ...artwork, paths: { ink: { d, pathLength: 80 } } }
  const view = mount([
    { effect: 'draw-stroke', duration: 1000, ease: 'linear' },
    { effect: 'draw-signature', duration: 1000, ease: 'linear', length: 60, at: 'after' },
  ], svg)
  const path = view.root.findByType(Path)
  view.seek(0.25)
  expect(painted(path)).toMatchObject({ strokeDasharray: [80, 80], strokeDashoffset: 40 })
  view.seek(0.75)
  expect(painted(path)).toMatchObject({ strokeDasharray: [60, 60], strokeDashoffset: 30 })
})

it('retains the remaining paths when one is invalid and removes the artwork when all are invalid', () => {
  const view = mount('draw-stroke', {
    ...artwork, paths: { ...artwork.paths, broken: { d: 'M0 invalid' } },
  })
  expect(view.root.findByType(Path).props.d).toBe(d)
  expect(view.warn).toHaveBeenCalledWith(expect.stringMatching(/path.*broken.*invalid/))
  view.update({ ...artwork, paths: { broken: { d: 'M0 invalid' } } })
  expect(view.root.findAllByType(Path)).toHaveLength(0)
  expect(view.warn).toHaveBeenCalledTimes(1)
})

it.each([
  ['draw-stroke', undefined, /requires a valid viewBox/],
  ['draw-stroke', { viewBox: '0 0 0 100' }, /requires a valid viewBox/],
  ['draw-stroke', { viewBox: '0 0 100 100' }, /requires SVG path artwork/],
  ['logo-build', artwork, /requires keyed SVG parts/],
  ['chart-bar-grow', { ...artwork, values: [{ key: 'bad', value: -1 }] }, /finite, nonnegative numbers/],
  ['chart-line-draw values:"2,bad"', artwork, /finite, nonnegative numbers/],
  ['draw-stroke timeline:scroll', artwork, /timeline:scroll has no native driver/],
] as const)('reports the fallback for %s', (fx, svg, warning) => {
  const view = mount(fx, svg)
  expect(view.warn).toHaveBeenCalledTimes(1)
  expect(view.warn).toHaveBeenCalledWith(expect.stringMatching(warning))
  expect(view.root.findAllByType(Path)).toHaveLength(0)
  expect(view.root.findAllByType(Rect)).toHaveLength(0)
})

it('[preset heart-fill,bookmark-fill,chart-area-fill] directs chart clips horizontally and authored fills vertically, with an optional outline', () => {
  const heart = mount('heart-fill 100ms linear outline:true', {
    viewBox: '10 20 100 80', paths: { heart: { d: 'M10 20 L110 100 H10 Z', fill: '#f00' } },
  })
  heart.seek(0.5)
  expect(painted(heart.root.findByType(Rect))).toMatchObject({ x: 10, y: 60, width: 100, height: 40 })
  expect(heart.root.findAllByType(Path).map((path) => path.props.fill)).toEqual(['none', '#f00'])

  const bookmark = mount('bookmark-fill 100ms linear', artwork)
  bookmark.seek(1)
  expect(painted(bookmark.root.findByType(Rect))).toMatchObject({ x: 0, y: 0, width: 100, height: 100 })
  expect(bookmark.root.findAllByType(Path)).toHaveLength(1)

  const chart = mount('chart-area-fill 100ms linear values:"0,0,0"', { viewBox: '10 20 120 80' })
  chart.seek(0.5)
  expect(chart.root.findByType(Path).props.d).toBe('M30,100 L70,100 L110,100 L110,100 L30,100 Z')
  expect(painted(chart.root.findByType(Rect))).toMatchObject({ x: 10, y: 20, width: 60, height: 80 })
})

it('[preset chart-line-draw] generates the line and measures it in SVG units, even on an all-zero chart', () => {
  const view = mount('chart-line-draw 100ms linear values:"0,0,0"', { viewBox: '10 20 120 80' })
  view.seek(0.5)
  const line = view.root.findByType(Path)
  expect(line.props.d).toBe('M30,100 L70,100 L110,100')
  expect(painted(line!)).toMatchObject({ strokeDasharray: [80, 80], strokeDashoffset: 40 })
  const point = mount('chart-line-draw 100ms linear', { ...artwork, values: [{ key: 'only', value: 0 }] })
  expect(painted(point.root.findByType(Path))).toMatchObject({ strokeDashoffset: 0 })

  const explicit = mount('chart-line-draw length:70', artwork)
  expect(painted(explicit.root.findByType(Path))).toMatchObject({ strokeDasharray: [70, 70] })
})

it('[preset chart-bar-grow] keeps three keyed bars mounted across reorder, with a fixed baseline and finite zero values', () => {
  const view = mount('chart-bar-grow 1000ms linear from:0.25', { viewBox: '10 20 120 100', values: [{ key: '0', value: 0 }, { key: '1', value: 2 }, { key: '2', value: 4 }] })
  view.seek(0.5)
  const [a, b, c] = view.root.findAllByType(Rect)
  expect(painted(a!)).toMatchObject({ x: 16, y: 120, width: 28, height: 0 })
  expect(painted(b!)).toMatchObject({ x: 56, y: 91.875, width: 28, height: 28.125 })
  expect(painted(c!)).toMatchObject({ x: 96, y: 63.75, width: 28, height: 56.25 })
  view.update({ viewBox: '10 20 120 100', values: [{ key: '2', value: 4 }, { key: '0', value: 0 }, { key: '1', value: 2 }] })
  expect(view.root.findAllByType(Rect)).toEqual([c, a, b])
  expect(painted(c!)).toMatchObject({ x: 16, y: 63.75, width: 28, height: 56.25 })
  view.update({ viewBox: '10 20 120 100', values: ['2', '0', '1'].map((key) => ({ key, value: 0 })) })
  for (const bar of view.root.findAllByType(Rect)) expect(painted(bar)).toMatchObject({ y: 120, height: 0 })
})

it('uses positional keys for authored CSV and paints the final chart height', () => {
  const view = mount('chart-bar-grow 100ms linear values:"1,2"', { viewBox: '0 0 100 100' })
  view.seek(1)
  const [first, second] = view.root.findAllByType(Rect)
  expect(painted(first!)).toMatchObject({ x: 7.5, y: 55, width: 35, height: 45 })
  expect(painted(second!)).toMatchObject({ x: 57.5, y: 10, width: 35, height: 90 })
})

it('[preset gradient-stroke] interpolates three stroke colors and uses the authored stroke for omitted stops', () => {
  const view = mount('gradient-stroke 1000ms linear repeat:1 stroke-via:#00f stroke-to:#0f0', artwork)
  const path = view.root.findByType(Path)
  view.seek(0)
  expect(painted(path)).toMatchObject({ stroke: 'rgba(255, 0, 0, 1)' })
  view.seek(0.5)
  expect(painted(path)).toMatchObject({ stroke: { type: 0, payload: 0xff0000ff } })
  view.seek(1)
  expect(painted(path)).toMatchObject({ stroke: { type: 0, payload: 0xff00ff00 } })
})

it('hands a dash over to animated color and uses a solid fallback for SVG paint servers', () => {
  const view = mount('draw-stroke 100ms linear, gradient-stroke 100ms linear repeat:1 at:after stroke-via:#00f',
    { ...artwork, paths: { ink: { d, stroke: 'url(#paint)' } } })
  const path = view.root.findByType(Path)
  view.seek(0.25)
  expect(painted(path)).toMatchObject({ strokeDashoffset: 50, stroke: { type: 0, payload: 0xff176181 } })
  view.seek(0.75)
  expect(painted(path)).toMatchObject({ strokeDasharray: [100, 100], strokeDashoffset: 0,
    stroke: { type: 0, payload: 0xff0000ff } })
})

it('[preset logo-build] assembles keyed React artwork with the registry endpoints around the SVG center', () => {
  const view = mount('logo-build 100ms linear', artwork, {
    parts: { missing: null, first: <Path d={d} />, second: <Rect width={10} height={10} /> },
  })
  const groups = view.root.findAllByType(RNSVGGroup).slice(1)
  expect(groups).toHaveLength(2)
  view.seek(0)
  for (const group of groups) {
    const { matrix, opacity } = painted(group)
    expect(opacity).toBe(0)
    expect(matrix[0]).toBeCloseTo(0.614)
    expect(matrix[1]).toBeCloseTo(-0.086)
    expect(matrix[4]).toBeCloseTo(14.99, 1)
    expect(matrix[5]).toBeCloseTo(23.61, 1)
  }
  view.seek(0.5)
  for (const group of groups) expect(painted(group)).toMatchObject({ opacity: 0.5 })
  view.seek(1)
  for (const group of groups) expect(painted(group)).toMatchObject({ matrix: [1, 0, -0, 1, 0, 0], opacity: 1 })
})

it('starts new artwork at its initial pose while the attached declaration changes', () => {
  const view = mount('fade-in', artwork)
  view.seek(1)
  view.update(artwork, 'fade-in, draw-stroke 100ms linear')
  expect(painted(view.root.findByType(Path))).toMatchObject({ strokeDashoffset: 100 })
  view.seek(1)
  expect(painted(view.root.findByType(Path))).toMatchObject({ strokeDashoffset: 0 })
})

it('shows the completed geometry under reduced motion and can crossfade the SVG host', () => {
  answerOs(true)
  const view = mount('draw-stroke 100ms linear rm:crossfade', artwork, { testID: 'fade' })
  const host = view.root.findAllByType(View).find((node) => node.props.testID === 'fade')
  expect(host).toHaveAnimatedStyle({ opacity: 0 })
  expect(painted(view.root.findByType(Path))).toMatchObject({ strokeDashoffset: 0 })
  view.seek(0.5)
  expect(host).toHaveAnimatedStyle({ opacity: 0.5 })
})

it('uses the winning data-kui declaration and preserves ordinary children and host style motion', () => {
  const reporter = { warn: jest.fn() }
  const tree = render(<Kui.Provider reporter={reporter}>
    <Kui.Pressable fx="unknown" data-kui="draw-stroke 100ms linear, fade-in at:with" inputs={{ svg: artwork }}>
      <View testID="child" />
    </Kui.Pressable>
    <Kui.Text fx="draw-stroke" inputs={{ svg: artwork }}>Text</Kui.Text>
  </Kui.Provider>)
  expect(tree.root.findByType(Path).props.d).toBe(d)
  expect(tree.root.findAllByProps({ testID: 'child' }).length).toBeGreaterThan(0)
  expect(reporter.warn).toHaveBeenCalledWith(expect.stringContaining('data-kui` wins'))
  expect(reporter.warn).toHaveBeenCalledWith(expect.stringContaining('no renderer for the "text" host'))
})

it('workletizes dashAt and its shared clamp dependency', () => {
  type Worklet = { __workletHash: number; __closure: Record<string, unknown> }
  const worklet = dashAt as unknown as Worklet
  expect(typeof worklet.__workletHash).toBe('number')
  const clamp = Object.values(worklet.__closure).find((value) => typeof value === 'function' && value.name === 'clamp01')
  expect(typeof (clamp as Worklet)?.__workletHash).toBe('number')
})

it('hands off keyed draws by scheduled start, not declaration order', () => {
  const view = mount('draw-stroke 100ms linear delay:200ms length:80, draw-stroke 100ms linear at:with-200ms length:100', artwork)
  const path = view.root.findByType(Path)
  view.seek(250 / 300)
  expect(painted(path)).toMatchObject({ strokeDasharray: [80, 80], strokeDashoffset: 40 })
  view.seek(50 / 300)
  expect(painted(path)).toMatchObject({ strokeDasharray: [100, 100], strokeDashoffset: 50 })
  expect(view.warn).not.toHaveBeenCalled()
})

it('paints a valid 600-segment path with an authored length or a fill', () => {
  const long = 'M0 0' + Array.from({ length: 600 }, (_, i) => ` H${i + 1}`).join('')
  const svg = { viewBox: '0 0 600 100', paths: { ink: { d: long, pathLength: 600 } } }
  const signature = mount('draw-signature 100ms linear', svg)
  signature.seek(0.5)
  expect(painted(signature.root.findByType(Path))).toMatchObject({ strokeDasharray: [600, 600], strokeDashoffset: 300 })
  expect(signature.warn).not.toHaveBeenCalled()
  const fill = mount('heart-fill 100ms linear', { ...svg, paths: { ink: { d: long + ' V100 H0 Z', fill: '#f00' } } })
  fill.seek(0.5)
  expect(painted(fill.root.findByType(Rect))).toMatchObject({ width: 600, height: 50 })
  expect(fill.warn).not.toHaveBeenCalled()
  const malformed = mount('draw-stroke length:600', { ...svg, paths: { ink: { d: 'M0 invalid', pathLength: 600 } } })
  expect(malformed.root.findAllByType(Path)).toHaveLength(0)
  expect(malformed.warn).toHaveBeenCalledWith(expect.stringMatching(/invalid or empty/))
})

it.each(['L10 10', 'M0 0 L', 'M0 0 L1', 'M0 0 H1e999', 'M0 0 H,1', 'M0 0 H1,', 'M0 0 Z2', 'M0 0 Z', 'M0 0 A1 1 0 2 1 2 2'])(
  'keeps the fallback for malformed or empty premeasured artwork (%s)', (path) => {
    const view = mount('draw-stroke length:600', { ...artwork, paths: { ink: { d: path, pathLength: 600 } } })
    expect(view.root.findAllByType(Path)).toHaveLength(0)
    expect(view.warn).toHaveBeenCalledWith(expect.stringMatching(/invalid or empty/))
  },
)

it.each(['M0 0 10 10', 'M0 0 A10 10 0 0110 10 S8 8 4 4Z', 'M0 0 H 1.2e+1 V.5'])(
  'paints valid premeasured SVG syntax without a travel table (%s)', (path) => {
    const view = mount('draw-stroke length:20', { ...artwork, paths: { ink: { d: path } } })
    view.seek(0.5)
    expect(painted(view.root.findByType(Path))).toMatchObject({ strokeDashoffset: 10 })
    expect(view.warn).not.toHaveBeenCalled()
  },
)
