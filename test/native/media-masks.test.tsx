import { Image as NativeImage, Platform, StyleSheet, Text, View } from 'react-native'
import { ClipPath, Filter, G, Image, Rect, RNSVGFeColorMatrix, RNSVGFeGaussianBlur, RNSVGGroup, RNSVGPath } from 'react-native-svg'
import { act, create } from 'react-test-renderer'
import type { ReactTestInstance, ReactTestRenderer } from 'react-test-renderer'
import * as worklets from 'react-native-worklets'
import { Kui, useKui } from '../../src/native/index'
import type { Fx, KuiController, KuiProps, MediaInputs } from '../../src/native/index'
import { paintSample } from '../../src/native/media/sample'
import { answerOs } from './os'

jest.mock('react-native-reanimated', () => {
  const frame = { setActive() {} }
  return { __esModule: true, ...jest.requireActual('react-native-reanimated'), useFrameCallback: () => frame }
})

const trees: ReactTestRenderer[] = []
const media = { viewBox: '10 20 200 200' }
const parts = { media: <Rect x={10} y={20} width={200} height={200} fill="#e33620" /> }
const style = { width: 200, height: 200 }
beforeEach(() => {
  jest.spyOn(worklets, 'scheduleOnUI').mockImplementation((fn: (...args: unknown[]) => void, ...args: unknown[]) => fn(...args))
})
afterEach(() => {
  act(() => trees.splice(0).forEach((tree) => tree.unmount()))
  jest.restoreAllMocks()
})

function mount(fx: Fx, props: KuiProps = {}) {
  let motion!: KuiController
  const warn = jest.fn()
  function Scene({ host }: Readonly<{ host: KuiProps }>) {
    motion = useKui(fx)
    return <Kui motion={motion} style={style} testID="paint" {...host}><Text>Readable fallback</Text></Kui>
  }
  let tree!: ReactTestRenderer
  const scene = (host: KuiProps) => <Kui.Provider reporter={{ warn }}><Scene host={host} /></Kui.Provider>
  act(() => { tree = create(scene(props)) })
  trees.push(tree)
  return {
    root: tree.root, warn,
    seek: (at: number) => act(() => motion.seek(at)),
    update: (host: KuiProps) => act(() => tree.update(scene(host))),
  }
}

const animatedProps = ({ props }: ReactTestInstance) => props.jestAnimatedProps.value
const offsets = (root: ReactTestInstance) => root.findAllByType(View)
  .map(({ props }) => props.jestAnimatedStyle?.value.transform)
  .filter(Boolean)

it('[preset wipe-left] exposes exactly 100 points of a 200-point left wipe while retaining the host layout and paint origin', () => {
  const onLayout = jest.fn()
  const view = mount('wipe-left 1000ms linear', { onLayout })
  const outer = view.root.findAllByType(View).find((node) => node.props.onLayout === onLayout)!
  expect(StyleSheet.flatten(outer.props.style)).toMatchObject({ width: 200, height: 200 })
  view.seek(0.5)
  expect(offsets(view.root)).toEqual([
    [{ translateX: '0%' }, { translateY: '0%' }],
    [{ translateX: '50%' }, { translateY: '0%' }],
    [{ translateX: '-50%' }, { translateY: '0%' }],
  ])
  expect(StyleSheet.flatten(outer.props.style)).toMatchObject({ width: 200, height: 200 })
  expect(view.root.findByType(Text).props.children).toBe('Readable fallback')
  expect(view.warn).not.toHaveBeenCalled()
})

it.each([
  ['wipe-right', ['-50%', '50%', '0%'], ['0%', '0%', '0%']],
  ['wipe-up', ['0%', '0%', '0%'], ['0%', '50%', '-50%']],
  ['wipe-down', ['0%', '0%', '0%'], ['-50%', '50%', '0%']],
  ['curtain-reveal start-inset:40%', ['-20%', '40%', '-20%'], ['0%', '0%', '0%']],
  ['mask-reveal', ['-50%', '50%', '0%'], ['0%', '0%', '0%']],
  ['mask-reveal direction:left', ['0%', '50%', '-50%'], ['0%', '0%', '0%']],
] as const)('[preset %s] paints the correct edges for', (effect, xs, ys) => {
  const view = mount(`${effect} 1000ms linear`)
  view.seek(0.5)
  const transforms = offsets(view.root)
  expect(transforms.map(([x]) => x.translateX)).toEqual(xs)
  expect(transforms.map(([, y]) => y.translateY)).toEqual(ys)
  expect(view.warn).not.toHaveBeenCalled()
})

it.each([
  ['wipe-circle', 'M35,120 a75,75 0 1 0 150,0 a75,75 0 1 0 -150,0 Z'],
  ['wipe-diagonal', 'M10,20 H210 L10,220 Z'],
  ['wipe-left', 'M110,20 H210 V220 H110 Z'],
])('[preset %s] clips explicit SVG artwork for in viewBox units', (effect, d) => {
  const view = mount(`${effect} 1000ms linear`, { parts, inputs: { media } })
  view.seek(0.5)
  expect(animatedProps(view.root.findByType(RNSVGPath))).toEqual({ d })
  expect(view.root.findAllByType(RNSVGGroup).map(({ props }) => props.clipPath)).toContain(view.root.findByType(ClipPath).props.id)
  expect(view.root.findByType(Rect).props.fill).toBe('#e33620')
})

it.each([
  ['blur-in blur:20px', 10, 0], ['blur-out blur:20px', 10, 20], ['blur-up', 8, 0],
  ['fade-blur-up', 6, 0], ['fade-blur-in', 6, 0],
] as const)('[preset %s] delivers the shared blur stops for', (effect, midpoint, end) => {
  const view = mount(`${effect} 1000ms linear`, { parts, inputs: { media } })
  const blur = view.root.findByType(RNSVGFeGaussianBlur)
  expect(view.root.findAllByType(RNSVGGroup).map(({ props }) => props.filter)).toContain(view.root.findByType(Filter).props.id)
  view.seek(0.5)
  expect(animatedProps(blur)).toEqual({ stdDeviationX: midpoint, stdDeviationY: midpoint })
  view.seek(1)
  expect(animatedProps(blur)).toEqual({ stdDeviationX: end, stdDeviationY: end })
  expect(view.warn).not.toHaveBeenCalled()
})

it.each([
  ['grayscale-hover', 0.5], ['scroll-desaturate from:80% to:20%', 0.5], ['saturate-hover', 0.9],
] as const)('[preset %s] delivers an SVG saturation amount for', (effect, saturation) => {
  const view = mount(`${effect} 1000ms linear`, { parts, inputs: { media } })
  view.seek(0.5)
  const color = view.root.findByType(RNSVGFeColorMatrix)
  expect(color.props.type).toBe('saturate')
  expect(animatedProps(color).values[0]).toBeCloseTo(saturation)
})

it('[preset duotone-hover] applies the duotone functions in shared order before handing off to a later blur', () => {
  const view = mount('duotone-hover 1000ms linear, blur-out 1000ms linear at:after', { parts, inputs: { media } })
  const colors = view.root.findAllByType(RNSVGFeColorMatrix)
  view.seek(0.25)
  expect(colors.map(({ props }) => props.type)).toEqual(['saturate', 'matrix', 'hueRotate', 'saturate'])
  expect(animatedProps(colors[0]!).values).toEqual([0.5])
  expect(animatedProps(colors[1]!).values[0]).toBeCloseTo(0.78755)
  expect(animatedProps(colors[2]!).values).toEqual([165])
  expect(animatedProps(colors[3]!).values).toEqual([1.5])
  expect(animatedProps(view.root.findByType(RNSVGFeGaussianBlur)).stdDeviationX).toBe(0)
  view.seek(0.75)
  expect(animatedProps(colors[0]!).values).toEqual([1])
  expect(animatedProps(view.root.findByType(RNSVGFeGaussianBlur)).stdDeviationX).toBe(6)
})

it('uses shared tween order, per-group easing, waypoints and identity endpoints', () => {
  const surface = { parts, inputs: { media } }
  const view = mount("tween 1000ms linear invert:1 contrast:2 brightness:2 blur:'0,20,4' filter-ease:step-end x:40", surface)
  const blur = view.root.findByType(RNSVGFeGaussianBlur)
  const colors = view.root.findAllByType(RNSVGFeColorMatrix)
  view.seek(0.25)
  expect(animatedProps(blur).stdDeviationX).toBe(0)
  view.seek(0.5)
  expect(animatedProps(blur).stdDeviationX).toBe(20)
  expect(animatedProps(colors[0]!).values.slice(0, 5)).toEqual([2, 0, 0, 0, 0])
  expect(animatedProps(colors[1]!).values.slice(0, 5)).toEqual([2, 0, 0, 0, -0.5])
  expect(animatedProps(colors[2]!).values.slice(0, 5)).toEqual([-1, 0, 0, 0, 1])
  const scalar = mount('tween-from 900ms 100ms linear blur:20', surface)
  scalar.seek(0)
  expect(animatedProps(scalar.root.findByType(RNSVGFeGaussianBlur)).stdDeviationX).toBe(20)
  scalar.seek(0.55)
  expect(animatedProps(scalar.root.findByType(RNSVGFeGaussianBlur)).stdDeviationX).toBe(10)
  const partial = mount("tween 1000ms linear blur:'bad,20,bad'", surface)
  partial.seek(0.5)
  expect(animatedProps(partial.root.findByType(RNSVGFeGaussianBlur)).stdDeviationX).toBe(20)
})

it.each([
  ['blur-in', {}, /filter channels require a supported SVG surface/],
  ['wipe-circle', { inputs: { media: { viewBox: '0 0 0 100' } } }, /valid inputs.media viewBox/],
  ['wipe-diagonal', { inputs: { media } }, /an image or parts.media/],
  ['curtain-reveal start-size:20px', {}, /native media masks support/],
  ['mask-reveal edges:20px', {}, /native media masks support/],
  ['blur-in blur:2rem', { inputs: { media }, parts }, /is not a native filter value/],
  ['tween blur:invalid', { inputs: { media }, parts }, /no tween properties to animate/],
])('leaves the fallback readable when %s cannot bind', (effect, props, diagnostic) => {
  const view = mount(effect, props)
  view.seek(1)
  expect(view.root.findByType(Text).props.children).toBe('Readable fallback')
  expect(view.root.findAllByType(G)).toHaveLength(0)
  expect(view.warn).toHaveBeenCalledWith(expect.stringMatching(diagnostic))
})

it('leaves inline text readable and reports that the text host cannot paint a wipe', () => {
  const warn = jest.fn()
  act(() => { trees.push(create(<Kui.Provider reporter={{ warn }}><Kui.Text fx="wipe-left">Readable text</Kui.Text></Kui.Provider>)) })
  expect(trees.at(-1)!.root.findByType(Text).props.children).toBe('Readable text')
  expect(warn).toHaveBeenCalledWith('"wipe-left": no media renderer for the "text" host')
})

it('uses the initial pose before a new binding has its first UI-thread sample', () => {
  expect(paintSample([], 1)).toEqual({ state: 'before', progress: 0 })
})

it('shows the whole surface when reduced motion disables the wipe or filter', () => {
  answerOs(true)
  const view = mount('wipe-left rm:disable', { parts, inputs: { media } })
  expect(animatedProps(view.root.findByType(RNSVGPath))).toEqual({ d: 'M10,20 H210 V220 H10 Z' })
  const filter = mount('scroll-desaturate', { parts, inputs: { media } })
  expect(animatedProps(filter.root.findByType(RNSVGFeColorMatrix)).values).toEqual([1])
  const native = mount('wipe-left rm:disable')
  expect(offsets(native.root)[0]).toEqual([{ translateX: '0%' }, { translateY: '0%' }])
})

it('keeps the fallback visible when an SVG image does not decode and resets readiness on source changes', () => {
  const image = { uri: 'file:///missing.jpg' }
  const input = (source: MediaInputs['image']) => ({ inputs: { media: { ...media, image: source } } })
  const view = mount('wipe-circle 1000ms linear', input(image))
  const fallback = () => view.root.findAllByType(View).find(({ props }) => props.importantForAccessibility !== undefined)!
  view.seek(0)
  expect(animatedProps(view.root.findByType(RNSVGPath)).d).toBe('M110,120 a0,0 0 1 0 0,0 a0,0 0 1 0 0,0 Z')
  expect(fallback().props.pointerEvents).toBe('auto')
  expect(fallback().findByType(Text).props.children).toBe('Readable fallback')
  view.update(input(3))
  act(() => view.root.findByType(Image).props.onLoad())
  expect(StyleSheet.flatten(fallback().props.style)).toEqual({ opacity: 0 })
  view.update(input(image))
  expect(fallback().props.pointerEvents).toBe('auto')
})

it('crossfades a prepared image only after both layers decode', () => {
  const image = { uri: 'file:///sharp.jpg' }
  const prepared = { uri: 'file:///blurred.jpg' }
  const view = mount('tween-from 1000ms linear blur:16 grayscale:1', { inputs: { media: { ...media, image, prepared } } })
  const layers = view.root.findAllByType(Image)
  const overlay = view.root.findAllByType(RNSVGGroup).find(({ props }) => props.jestAnimatedProps)!
  expect(view.root.findAllByType(RNSVGFeGaussianBlur)).toHaveLength(0)
  view.seek(0.5)
  expect(animatedProps(overlay).opacity).toBe(0)
  expect(animatedProps(view.root.findByType(RNSVGFeColorMatrix)).values).toEqual([0.5])
  act(() => layers[0]!.props.onLoad())
  expect(animatedProps(overlay).opacity).toBe(0)
  act(() => layers[1]!.props.onLoad())
  expect(animatedProps(overlay).opacity).toBe(0.5)
  view.seek(1)
  expect(animatedProps(overlay).opacity).toBe(0)
})

it('handles Android SVG memory-cache hits and ignores a stale cache answer after a source swap', async () => {
  jest.replaceProperty(Platform, 'OS', 'android')
  const uri = 'file:///cached.jpg'
  const query = jest.spyOn(NativeImage, 'queryCache').mockResolvedValue({ [uri]: 'memory' })
  const input = (image: MediaInputs['image']) => ({ inputs: { media: { ...media, image } } })
  const view = mount('wipe-circle 1000ms linear', input({ uri }))
  const fallback = () => view.root.findAllByType(View).find(({ props }) => props.importantForAccessibility !== undefined)!
  await act(async () => {})
  expect(query).toHaveBeenCalledWith([uri])
  expect(fallback().props.pointerEvents).toBe('none')
  let resolve!: (cache: Record<string, 'memory'>) => void
  query.mockImplementationOnce(() => new Promise((done) => { resolve = done })).mockRejectedValueOnce(new Error('cache unavailable'))
  const stale = 'file:///old.jpg'
  view.update(input({ uri: stale }))
  view.update(input({ uri: 'file:///missing.jpg' }))
  await act(async () => { resolve({ [stale]: 'memory' }) })
  expect(fallback().props.pointerEvents).toBe('auto')
  query.mockResolvedValueOnce({ [uri]: 'disk' })
  view.update(input({ uri }))
  await act(async () => {})
  expect(fallback().props.pointerEvents).toBe('auto')
  view.update(input({}))
  expect(fallback().props.pointerEvents).toBe('auto')
})
