import { useSharedValue } from 'react-native-reanimated'
import { Line, Path, TextPath } from 'react-native-svg'
import { act, create } from 'react-test-renderer'
import type { ReactTestInstance, ReactTestRenderer } from 'react-test-renderer'
import * as worklets from 'react-native-worklets'
import { Kui, useKui } from '../../src/native/index'
import type { KuiController, StepSample, SvgInputs } from '../../src/native/index'
import { ToggleIcon } from '../../src/native/svg/morph'
import { sampleMorph } from '../../src/shared/path/morph'
import { loopPosition } from '../../src/shared/svg/morph'
import { startOffsetAt } from '../../src/shared/svg/text-path'
import { answerOs } from './os'

const mockFrameCallbacks = new Map<object, (frame: { timeSincePreviousFrame: number }) => void>()
jest.mock('react-native-reanimated', () => {
  const { useRef } = jest.requireActual('react')
  return {
    __esModule: true, ...jest.requireActual('react-native-reanimated'),
    useFrameCallback: (cb: (frame: { timeSincePreviousFrame: number }) => void) => {
      const current = useRef(cb)
      current.current = cb
      return useRef({ setActive(on: boolean) {
        mockFrameCallbacks.delete(this)
        if (on) mockFrameCallbacks.set(this, (frame) => current.current(frame))
      } }).current
    },
  }
})

const box = { viewBox: '0 0 100 80' }
const source = 'M10 10 C20 10 30 10 40 10 C50 10 60 10 70 10'
const target = 'M10 30 C20 30 30 30 40 30 C50 30 60 30 70 30'
const third = 'M10 50 C20 50 30 50 40 50 C50 50 60 50 70 50'
const artwork = { ...box, paths: { mark: { d: source, stroke: '#000' } } }
const start = 'M10,10 C20,10 30,10 40,10 C50,10 60,10 70,10'
const mid = 'M10,20 C20,20 30,20 40,20 C50,20 60,20 70,20'
const end = 'M10,30 C20,30 30,30 40,30 C50,30 60,30 70,30'
const trees: ReactTestRenderer[] = []
const buttons = (root: ReactTestInstance) => root.findAll((node) => node.type !== Kui.Pressable && typeof node.props.onPressIn === 'function')
const paintedButton = (root: ReactTestInstance) => buttons(root)[0]!
const paint = (node: ReactTestInstance) => node.props.jestAnimatedProps.value
const advance = (ms: number) => act(() => [...mockFrameCallbacks.values()].forEach((frame) => frame({ timeSincePreviousFrame: ms })))

beforeEach(() => {
  jest.spyOn(worklets, 'scheduleOnUI').mockImplementation((fn: (...args: unknown[]) => void, ...args: unknown[]) => fn(...args))
})
afterEach(() => {
  act(() => trees.splice(0).forEach((tree) => tree.unmount()))
  mockFrameCallbacks.clear()
  jest.restoreAllMocks()
})

function mount(fx: string, svg: SvgInputs = artwork, { pressable = false, disabled = false } = {}) {
  const reporter = { warn: jest.fn() }
  const onPress = jest.fn()
  let controller!: KuiController
  let tree!: ReactTestRenderer
  function Scene() {
    controller = useKui(fx)
    return pressable
      ? <Kui.Pressable motion={controller} inputs={{ svg }} accessibilityLabel="Menu" disabled={disabled} onPress={onPress} />
      : <Kui motion={controller} inputs={{ svg }} />
  }
  act(() => { tree = create(<Kui.Provider reporter={reporter}><Scene /></Kui.Provider>) })
  trees.push(tree)
  return { root: tree.root, controller, warn: reporter.warn, onPress }
}

it('[preset icon-morph] interpolates every curve and retraces the identical midpoint with the attached controller', () => {
  const { root, controller, warn } = mount(`icon-morph 1000ms linear to:"${target}"`)
  const path = root.findByType(Path)
  expect(paint(path).d).toBe(start)
  act(() => controller.play())
  advance(500)
  expect(paint(path).d).toBe(mid)
  expect(paint(path).d.match(/C/g)).toHaveLength(2)
  advance(250)
  expect(paint(path).d).toBe('M10,25 C20,25 30,25 40,25 C50,25 60,25 70,25')
  act(() => controller.reverse())
  advance(250)
  expect(paint(path).d).toBe(mid)
  advance(500)
  expect(paint(path).d).toBe(start)
  expect(warn).not.toHaveBeenCalled()
})

it('holds the authored start pose while an attached sample is unavailable', () => {
  const { root, controller } = mount(`icon-morph 100ms linear to:"${target}"`)
  const path = root.findByType(Path)
  act(() => controller.seek(0.5))
  expect(paint(path).d).toBe(mid)
  act(() => { controller.samples.value = [] })
  expect(paint(path).d).toBe(start)
})

it('reports a loop easing the native sampler cannot evaluate', () => {
  const { warn } = mount(`blob-morph loop:true ease:linear(0,1) to:"${target}"`)
  expect(warn).toHaveBeenCalledTimes(1)
  expect(warn).toHaveBeenCalledWith(expect.stringContaining('using the default ease-out'))
})

it('[preset blob-morph] cycles bounded blob shapes and colors, with one authored duration per leg', () => {
  const { root, controller, warn } = mount(`blob-morph 100ms linear loop:true to:"${target}|${third}" colors:"red|blue|lime"`)
  const path = root.findByType(Path)
  act(() => controller.play())
  advance(50)
  expect(paint(path)).toMatchObject({ d: mid, fill: { type: 0, payload: 0xff7f007f } })
  advance(50)
  expect(paint(path)).toMatchObject({ d: end, fill: { type: 0, payload: 0xff0000ff } })
  advance(150)
  expect(paint(path).d).toBe(end)
  advance(50)
  expect(paint(path).d).toBe(start)
  expect(warn).not.toHaveBeenCalled()
})

it('allows a loop without colors and balances different curve counts within a contour', () => {
  const { root, controller } = mount(`blob-morph 100ms linear loop:true from:"M0 0 H60" to:"M0 20 H30 H60"`)
  act(() => controller.play())
  advance(50)
  expect(paint(root.findByType(Path)).d).toBe('M0,10 C10,10 20,10 30,10 C40,10 50,10 60,10')
})

it.each([
  ['to:"M0 0 Q5 5 10 0"', /invalid, incompatible/],
  ['to:"M0 0 L10 10 Z"', /invalid, incompatible/],
  ['to:"M0 0 L10 10 M20 20 L30 30"', /invalid, incompatible/],
  ["", /invalid, incompatible/],
  [`to:"${target}|${third}"`, /invalid, incompatible/],
  ['to:"M0 0L1 1|M0 0L1 1|M0 0L1 1|M0 0L1 1|M0 0L1 1|M0 0L1 1|M0 0L1 1|M0 0L1 1" loop:true', /oversized/],
  [`to:"${target}" loop:true colors:red`, /one color per shape/],
  [`to:"${target}" loop:true colors:"red|badcolor"`, /valid native colors/],
] as const)('keeps original artwork on invalid morph input (%s)', (options, warning) => {
  const { root, warn } = mount(`icon-morph ${options}`)
  expect(paint(root.findByType(Path)).d).toBe(source)
  expect(warn).toHaveBeenCalledTimes(1)
  expect(warn).toHaveBeenCalledWith(expect.stringMatching(warning))
})

it('bounds source geometry and rejects a malformed original without sending it to SVG', () => {
  const large = `M0 0${' L1 1'.repeat(257)}`
  const tooMany = mount(`icon-morph to:"${target}"`, { ...box, paths: { mark: { d: large } } })
  expect(paint(tooMany.root.findByType(Path)).d).toBe(large)
  const huge = mount(`icon-morph to:"${target}"`, { ...box, paths: { mark: { d: `${source}${' '.repeat(16_385)}` } } })
  expect(huge.warn).toHaveBeenCalledTimes(1)
  expect(huge.warn).toHaveBeenCalledWith(expect.stringContaining('oversized'))
  const malformed = mount(`icon-morph to:"${target}"`, { ...box, paths: { mark: { d: 'M0 bad' } } })
  expect(malformed.root.findAllByType(Path)).toHaveLength(0)
  const noPaths = mount(`icon-morph to:"${target}"`, box)
  expect(noPaths.warn).toHaveBeenCalledTimes(1)
  expect(noPaths.warn).toHaveBeenCalledWith(expect.stringContaining('requires SVG path artwork'))
})

it('[preset text-path] seeks on a unique text path and interpolates the authored offsets in percent', () => {
  const fx = 'text-path 1000ms linear from:10% to:90% curve:"M0 30 Q40 0 100 30"'
  const { root, controller, warn } = mount(fx, { ...box, text: 'Curved label' })
  const text = root.findByType(TextPath)
  expect(text.props.href).toBe(`#${root.findByType(Path).props.id}`)
  expect(text.props.children).toBe('Curved label')
  for (const [position, offset] of [[0, '10%'], [0.5, '50%'], [1, '90%']] as const) {
    act(() => controller.seek(position))
    expect(paint(text).startOffset).toBe(offset)
  }
  expect(warn).not.toHaveBeenCalled()
  const second = mount(fx, { ...box, text: 'Another label' })
  expect(second.root.findByType(TextPath).props.href).not.toBe(text.props.href)
})

it('can use the artwork curve and loop a text path in SVG units', () => {
  const { root, controller, warn } = mount('text-path 100ms linear loop:true from:10px to:50px', { ...artwork, text: 'Curve' })
  const text = root.findByType(TextPath)
  act(() => controller.play())
  advance(50)
  expect(paint(text).startOffset).toBe('30px')
  advance(50)
  expect(paint(text).startOffset).toBe('10px')
  expect(warn).not.toHaveBeenCalled()
})

it.each([
  ['text-path', { ...box, text: 'Curve' }, /requires a valid SVG curve/],
  ['text-path', { ...box, paths: { bad: { d: 'M0 bad' } }, text: 'Curve' }, /requires a valid SVG curve/],
  ['text-path', artwork, /requires a valid SVG curve/],
  ['text-path', { ...artwork, text: 'x'.repeat(16_385) }, /bounded inputs/],
  ['text-path from:10px to:90%', { ...artwork, text: 'Curve' }, /matching SVG offset units/],
  ['text-path from:1em to:3em', { ...artwork, text: 'Curve' }, /matching SVG offset units/],
] as const)('refuses unsupported text geometry or offsets (%s)', (fx, svg, warning) => {
  const { root, warn } = mount(fx, svg)
  expect(root.findAllByType(TextPath)).toHaveLength(0)
  expect(warn).toHaveBeenCalledTimes(1)
  expect(warn).toHaveBeenCalledWith(expect.stringMatching(warning))
})

it('[preset play-to-pause] labels one Play/Pause button as its polygon pose toggles, while delivering each app press once', () => {
  const { root, onPress, warn } = mount('play-to-pause toggle:click 100ms linear', box, { pressable: true })
  const button = paintedButton(root)
  const [left, right] = root.findAllByType(Path)
  expect(button.props.accessibilityLabel).toBe('Play')
  expect(button.props.accessibilityState).toMatchObject({ selected: false })
  expect(paint(left!).d).toBe('M8,4 L14,8 L14,16 L8,20 Z')
  act(() => button.props.onPressIn({}))
  expect(button.props.accessibilityLabel).toBe('Play')
  act(() => button.props.onPress({}))
  expect(button.props.accessibilityLabel).toBe('Pause')
  expect(button.props.accessibilityState).toMatchObject({ selected: true })
  expect(root.findAllByType(Kui.Pressable)).toHaveLength(1)
  expect(onPress).toHaveBeenCalledTimes(1)
  advance(100)
  expect(paint(right!).d).toBe('M15,4 L19,4 L19,20 L15,20 Z')
  act(() => button.props.onPress({}))
  advance(50)
  expect(button.props.accessibilityLabel).toBe('Play')
  expect(paint(left!).d).toBe('M6.5,4 L11.5,6 L11.5,18 L6.5,20 Z')
  expect(onPress).toHaveBeenCalledTimes(2)
  expect(warn).not.toHaveBeenCalled()
})

it('[preset hamburger-to-x] preserves the hamburger label and settles reduced motion to the toggled pose', () => {
  answerOs(true)
  const { root } = mount('hamburger-to-x toggle:click', box, { pressable: true })
  const button = paintedButton(root)
  const [first, middle] = root.findAllByType(Line)
  expect(paint(first!)).toMatchObject({ x1: 3, y1: 6, x2: 21, y2: 6, opacity: 1, strokeWidth: 2 })
  act(() => button.props.onPress({}))
  expect(button.props.accessibilityLabel).toBe('Menu')
  expect(button.props.accessibilityState).toMatchObject({ expanded: true })
  expect(paint(middle!).opacity).toBe(0)
  expect(paint(first!).x1).toBeCloseTo(5.636, 3)
})

it('[preset plus-to-minus] adapts menu dots and plus/minus geometry and exposes the expanded state', () => {
  const menu = mount('hamburger-to-x toggle:click parts:dots 100ms linear', box, { pressable: true })
  const [dot] = menu.root.findAllByType(Line)
  expect(menu.root.findAllByType(Line)).toHaveLength(4)
  expect(paint(dot!).strokeWidth).toBe(6)
  act(() => paintedButton(menu.root).props.onPress({}))
  advance(100)
  expect(paint(dot!).strokeWidth).toBe(3)
  const plus = mount('plus-to-minus toggle:click 100ms linear', box, { pressable: true })
  const button = paintedButton(plus.root)
  const [first, second] = plus.root.findAllByType(Line)
  expect(button.props.accessibilityLabel).toBe('Expand')
  act(() => button.props.onPress({}))
  advance(100)
  expect(button.props.accessibilityLabel).toBe('Collapse')
  expect(button.props.accessibilityState).toMatchObject({ expanded: true })
  expect(paint(first!)).toMatchObject({ x1: 12, y1: 12, x2: 12, y2: 12 })
  expect(paint(second!).x1).toBeCloseTo(20)
})

it('supports decorative playback and refuses click on a view without turning it into a button', () => {
  const { root, controller } = mount('plus-to-minus 100ms linear', box)
  act(() => controller.seek(1))
  expect(paint(root.findAllByType(Line)[1]!).x1).toBeCloseTo(20)
  const view = mount('play-to-pause toggle:click', box)
  expect(view.warn).toHaveBeenCalledTimes(1)
  expect(view.warn).toHaveBeenCalledWith(expect.stringContaining('requires Kui.Pressable'))
  const disabled = mount('play-to-pause toggle:click', box, { pressable: true, disabled: true })
  const button = paintedButton(disabled.root)
  act(() => button.props.onPress({}))
  expect(button.props.accessibilityLabel).toBe('Play')
})

it('workletizes the shared data samplers and all of the morph sampler’s callable dependencies', () => {
  type Worklet = { __workletHash: number; __closure?: Record<string, unknown> }
  const check = (fn: unknown) => {
    const worklet = fn as Worklet
    expect(typeof worklet.__workletHash).toBe('number')
    for (const value of Object.values(worklet.__closure ?? {})) if (typeof value === 'function') check(value)
  }
  for (const fn of [sampleMorph, loopPosition, startOffsetAt]) check(fn)
})

it('hands off text-path paint and sample at 100ms and retraces on reverse', () => {
  const { root, controller, warn } = mount(
    'text-path 100ms linear from:0% to:50%, text-path 100ms linear at:after from:50% to:100% curve:"M0 30 H100"',
    { ...artwork, text: 'Curve' },
  )
  const text = root.findByType(TextPath)
  act(() => controller.play())
  advance(150)
  expect(paint(text).startOffset).toBe('75%')
  expect(paint(root.findByType(Path)).d).toBe('M0 30 H100')
  act(() => controller.reverse())
  advance(50)
  expect(paint(text).startOffset).toBe('50%')
  advance(50)
  expect(paint(text).startOffset).toBe('25%')
  expect(paint(root.findByType(Path)).d).toBe(source)
  expect(warn).not.toHaveBeenCalled()
})

it('hands off path-morph topology and sample together and retraces the prior pose', () => {
  const { root, controller, warn } = mount(
    `icon-morph 100ms linear to:"${target}", icon-morph 100ms linear at:after from:"${target}" to:"${third}"`,
  )
  const path = root.findByType(Path)
  act(() => controller.play())
  advance(150)
  expect(paint(path).d).toBe('M10,40 C20,40 30,40 40,40 C50,40 60,40 70,40')
  act(() => controller.reverse())
  advance(100)
  expect(paint(path).d).toBe(mid)
  expect(warn).not.toHaveBeenCalled()
})


it('keeps a time-driven plus icon in its initial pose before its sample arrives', () => {
  function PendingIcon() {
    const samples = useSharedValue<StepSample[]>([])
    return <ToggleIcon mark={{ kind: 'icon', icon: 'plus', key: 'icon', click: false, dots: false }}
      box={{ left: 0, top: 0, width: 24, height: 24 }} samples={samples} step={0} rest={undefined} />
  }
  let tree!: ReactTestRenderer
  act(() => { tree = create(<PendingIcon />) })
  trees.push(tree)
  expect(tree.root.findAllByType(Line).map(paint)).toEqual([
    expect.objectContaining({ x1: 4, y1: 12, x2: 20, y2: 12 }),
    expect.objectContaining({ x1: 12, y1: 4, x2: 12, y2: 20 }),
  ])
})
