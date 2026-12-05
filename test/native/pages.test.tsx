import type { ReactElement } from 'react'
import { View } from 'react-native'
import type { LayoutRectangle } from 'react-native'
import { Path } from 'react-native-svg'
import { act, create } from 'react-test-renderer'
import type { ReactTestRenderer } from 'react-test-renderer'
import * as worklets from 'react-native-worklets'
import { compileDeclaration } from '../../src/native/compile/index'
import { Kui, useKui } from '../../src/native/index'
import type { Fx, KuiController, KuiProps } from '../../src/native/index'
import { buildPlan, sampleDeclaration } from '../../src/native/playhead/sample'
import { baseOf, styleAt, styleSet } from '../../src/native/style'
import { normalizeFx } from '../../src/shared/fx'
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
const runNow = (fn: (...args: unknown[]) => void, ...args: unknown[]) => fn(...args)
const flush = () => act(() => { jest.advanceTimersByTime(32) })
const reactToClock = () => {
  act(() => mockReactions.forEach((reaction) => reaction()))
  flush()
}
function advance(ms: number) {
  act(() => {
    for (const frame of mockFrames) if (frame.active) frame.read({ timeSincePreviousFrame: ms })
  })
  flush()
  reactToClock()
}

beforeEach(() => {
  jest.useFakeTimers()
  mockFrames.clear()
  mockReactions.clear()
  jest.spyOn(worklets, 'scheduleOnUI').mockImplementation(runNow)
  jest.spyOn(worklets, 'scheduleOnRN').mockImplementation(runNow)
})
afterEach(() => {
  act(() => trees.splice(0).forEach((tree) => tree.unmount()))
  jest.restoreAllMocks()
  jest.useRealTimers()
})

function render(scene: ReactElement) {
  let tree!: ReactTestRenderer
  act(() => { tree = create(scene) })
  trees.push(tree)
  reactToClock()
  return tree
}

const parts = { source: <View accessible testID="source" />, destination: <View accessible testID="destination" /> }
const box = (x: number, width: number, height: number, y = 0): LayoutRectangle => ({ x, y, width, height })
const event = (layout: LayoutRectangle) => ({ nativeEvent: { layout } })
function mount(fx: Fx, props: KuiProps = {}) {
  let motion!: KuiController
  function Scene() {
    motion = useKui(fx)
    return <Kui motion={motion} parts={parts} {...props} />
  }
  const tree = render(<Scene />)
  const views = () => tree.root.findAllByType(View)
  const inside = (id: string, prop: string) => views().reverse().find((view) =>
    Object.hasOwn(view.props, prop) && view.findAllByProps({ testID: id }).length > 0)!
  return {
    tree, views, motion,
    item: (id: string) => views().find((view) => view.props.testID === id),
    painted: (id: string) => inside(id, 'onLayout'),
    blocked: (id: string) => inside(id, 'accessibilityElementsHidden')?.props.pointerEvents === 'none',
    layout: (id: string, frame: LayoutRectangle) => act(() => inside(id, 'onLayout').props.onLayout(event(frame))),
    play: () => { act(() => motion.play()); reactToClock() },
    cancel: () => { act(() => motion.cancel()); reactToClock() },
  }
}

it.each([
  ['page-fade', 'page-fade 400ms linear', { opacity: 0.5 }],
  ['page-slide', 'page-slide 400ms linear distance:40px', { opacity: 0.5, transform: [{ translateX: 0 }, { translateY: 20 }] }],
  ['loading-bar', 'loading-bar 400ms linear from:0.25', { transformOrigin: '0% 50%', transform: [{ scaleX: 0.625 }, { scaleY: 1 }] }],
])('paints %s from the shared track', (_name, fx, expected) => {
  const bound = compileDeclaration(normalizeFx(fx as string))
  expect(bound.spanMs).toBe(400)
  expect(bound.steps[0]?.renderer).toBe('style')
  const samples = sampleDeclaration(buildPlan(bound, jest.fn()), 200)
  expect(styleAt({ steps: styleSet(bound), base: baseOf(undefined), dir: 1 }, samples, false)).toEqual(expected)
})

it('[preset page-morph] moves both live cards to the same interpolated box and commits once across repeated crossings', () => {
  const onSwap = jest.fn()
  const page = mount('page-morph 400ms ease:linear', { inputs: { onSwap } })
  const source = page.item('source')
  const destination = page.item('destination')
  expect(page.blocked('source')).toBe(false)
  expect(page.blocked('destination')).toBe(true)
  page.layout('source', box(10, 100, 40, 20))
  page.layout('destination', box(110, 200, 80, 60))
  page.layout('destination', box(110, 200, 80, 60))
  flush()
  page.play()
  advance(100)
  expect(page.painted('source')).toHaveAnimatedStyle({
    opacity: 0.75, transform: [{ translateX: 25 }, { translateY: 10 }, { scaleX: 1.25 }, { scaleY: 1.25 }],
  })
  expect(page.painted('destination')).toHaveAnimatedStyle({
    opacity: 0.25, transform: [{ translateX: -75 }, { translateY: -30 }, { scaleX: 0.625 }, { scaleY: 0.625 }],
  })
  expect(page.item('source')).toBe(source)
  expect(page.item('destination')).toBe(destination)
  expect(page.blocked('source')).toBe(true)
  expect(onSwap).not.toHaveBeenCalled()
  advance(100)
  expect(onSwap).toHaveBeenCalledTimes(1)
  act(() => page.motion.reverse())
  advance(100)
  act(() => page.motion.reverse())
  advance(100)
  expect(onSwap).toHaveBeenCalledTimes(1)
  expect(page.item('source')).toBeUndefined()
  expect(page.item('destination')).toBe(destination)
  expect(page.blocked('destination')).toBe(false)
})

it('[preset view-swap] restores the source on cancel before commit and releases to the destination on cancel after commit', () => {
  const onSwap = jest.fn()
  const page = mount([{ effect: 'view-swap', duration: 400, ease: 'linear' }], { inputs: { onSwap } })
  const source = page.item('source')
  const destination = page.item('destination')
  page.layout('source', box(0, 0, 0))
  flush()
  page.play()
  advance(199)
  expect(page.painted('source').props.jestAnimatedStyle.value.transform).toEqual([])
  page.cancel()
  expect(page.item('source')).toBe(source)
  expect(page.blocked('source')).toBe(false)
  expect(page.blocked('destination')).toBe(true)
  expect(onSwap).not.toHaveBeenCalled()

  page.play()
  advance(200)
  expect(onSwap).toHaveBeenCalledTimes(1)
  expect(page.blocked('destination')).toBe(true)
  page.cancel()
  expect(page.item('source')).toBeUndefined()
  expect(page.item('destination')).toBe(destination)
  expect(page.blocked('destination')).toBe(false)
  expect(page.painted('destination')).toHaveAnimatedStyle({ opacity: 1, transform: [] })
})

it('retargets a pre-commit resize and settles a post-commit resize on the live destination', () => {
  const onSwap = jest.fn()
  const page = mount('view-swap 400ms linear', { inputs: { onSwap } })
  page.layout('source', box(0, 100, 50))
  page.layout('destination', box(100, 200, 100))
  flush()
  page.play()
  advance(100)
  page.layout('destination', box(200, 300, 150))
  flush()
  expect(page.painted('source')).toHaveAnimatedStyle({
    opacity: 0.75, transform: [{ translateX: 50 }, { translateY: 0 }, { scaleX: 1.5 }, { scaleY: 1.5 }],
  })
  expect(onSwap).not.toHaveBeenCalled()
  const destination = page.item('destination')
  advance(100)
  page.layout('destination', box(0, 500, 150))
  flush()
  expect(page.item('destination')).toBe(destination)
  expect(page.blocked('destination')).toBe(false)
  expect(onSwap).toHaveBeenCalledTimes(1)
})

it('reverses to the source before committing and settles directly on a skipped midpoint', () => {
  const onSwap = jest.fn()
  const page = mount('view-swap 400ms linear delay:50ms', { inputs: { onSwap } })
  page.play()
  advance(25)
  expect(page.blocked('source')).toBe(false)
  advance(100)
  act(() => page.motion.reverse())
  advance(125)
  expect(page.blocked('source')).toBe(false)
  expect(onSwap).not.toHaveBeenCalled()

  act(() => page.motion.restart())
  advance(450)
  expect(onSwap).toHaveBeenCalledTimes(1)
  expect(page.blocked('destination')).toBe(false)
})

it('discards queued commits after cancel, a newer run and unmount', () => {
  const onSwap = jest.fn()
  const page = mount('view-swap 400ms linear', { inputs: { onSwap } })
  const queue: (() => void)[] = []
  jest.mocked(worklets.scheduleOnRN).mockImplementation((fn, ...args) => { queue.push(() => fn(...args)) })
  const deliver = () => act(() => queue.splice(0).forEach((fn) => fn()))
  page.play()
  advance(200)
  page.cancel()
  deliver()
  expect(onSwap).not.toHaveBeenCalled()

  page.play()
  advance(200)
  act(() => page.motion.restart())
  deliver()
  expect(onSwap).not.toHaveBeenCalled()
  advance(200)
  trees.splice(trees.indexOf(page.tree), 1)
  act(() => page.tree.unmount())
  deliver()
  expect(onSwap).not.toHaveBeenCalled()
})

it('covers with the shared wipe and reveals through a measured iris', () => {
  const onSwap = jest.fn()
  const page = mount('curtain 400ms linear reveal:iris color:#6955ba', { inputs: { onSwap }, children: <View testID="screen" /> })
  const layer = page.views().find((view) => view.props.accessibilityElementsHidden)!
  expect(layer.props.pointerEvents).toBe('none')
  act(() => layer.props.onLayout(event(box(0, 100, 80))))
  const path = page.tree.root.findByType(Path)
  expect(path.props.fill).toBe('#6955ba')
  expect(path.props.jestAnimatedProps.value).toMatchObject({ d: '', fillOpacity: 0 })
  page.play()
  advance(100)
  expect(path.props.jestAnimatedProps.value).toMatchObject({ d: 'M0 0L40 0L60 80L0 80Z', fillOpacity: 1 })
  advance(100)
  expect(onSwap).toHaveBeenCalledTimes(1)
  advance(100)
  expect(path.props.jestAnimatedProps.value.d).toMatch(/^M17\.52\d+ 40a32\.47\d+ /)
  page.cancel()
  expect(page.tree.root.findAllByType(Path)).toHaveLength(0)
  expect(page.item('screen')).toBeDefined()
})

it('[preset curtain] fades a curtain in and sweeps the reveal to the right with the default paint', () => {
  const page = mount('curtain 400ms linear cover:fade')
  const layer = page.views().find((view) => view.props.accessibilityElementsHidden)!
  act(() => layer.props.onLayout(event(box(0, 100, 80))))
  const path = page.tree.root.findByType(Path)
  expect(path.props.fill).toBe('#24233b')
  page.play()
  advance(100)
  expect(path.props.jestAnimatedProps.value).toMatchObject({ d: 'M0 0H100V80H0Z', fillOpacity: 0.5 })
  advance(200)
  expect(path.props.jestAnimatedProps.value).toMatchObject({ d: 'M40 0L100 0L100 80L60 80Z', fillOpacity: 1 })
})

it('[preset curtain-wipe] reveals curtain-wipe top down without moving the live child', () => {
  const page = mount('curtain-wipe 400ms linear', { children: <View testID="masked" /> })
  const layers = () => page.views().filter((view) => view.props.jestAnimatedStyle?.value.transform?.[0]?.translateY?.endsWith('%'))
  act(() => page.motion.seek(0.25))
  flush()
  expect(layers().map((layer) => layer.props.jestAnimatedStyle.value.transform)).toEqual([
    [{ translateY: '-75%' }], [{ translateY: '75%' }],
  ])
  expect(page.item('masked')).toBeDefined()
})

it('uses the reduced-motion playhead and preserves interactive content when it cuts', () => {
  answerOs(true)
  const onSwap = jest.fn()
  const page = mount('page-morph', { inputs: { onSwap } })
  page.play()
  expect(onSwap).toHaveBeenCalledTimes(1)
  expect(page.blocked('destination')).toBe(false)
  const curtain = mount('curtain 400ms linear rm:crossfade')
  curtain.play()
  advance(50)
  expect(curtain.tree.root.findByType(Path).props.jestAnimatedProps.value).toMatchObject({ d: '', fillOpacity: 0 })
  const wipe = mount('curtain-wipe 400ms linear', { children: <View testID="masked" /> })
  const layers = wipe.views().filter((view) => view.props.jestAnimatedStyle?.value.transform?.[0]?.translateY === '0%')
  expect(layers).toHaveLength(2)
})

it('diagnoses unsupported DOM options, missing pairs, wrong hosts and timelines', () => {
  const reporter = { warn: jest.fn() }
  render(<Kui.Provider reporter={reporter}>
    <Kui />
    <Kui fx="curtain ease:linear(0,1) cover:pixels scope:true origin:click" />
    <Kui fx="view-swap type:kui-page-slide" />
    <Kui.Text fx="page-morph" parts={parts}>Title</Kui.Text>
    <Kui fx="page-morph timeline:scroll" parts={parts} />
  </Kui.Provider>)
  expect(reporter.warn.mock.calls.flat()).toEqual(expect.arrayContaining([
    expect.stringContaining('"cover:pixels" falls back to wipe'),
    expect.stringContaining('"scope:" belongs to the web transition'),
    expect.stringContaining('"origin:" belongs to the web transition'),
    expect.stringContaining('"type:" belongs to the web transition'),
    expect.stringContaining('missing required parts: "source", "destination"'),
    expect.stringContaining('no renderer for the "text" host'),
    expect.stringContaining('timeline:scroll has no native driver'),
  ]))
  expect(reporter.warn.mock.calls.flat().filter((message) => message.includes('no JS equivalent'))).toHaveLength(1)
  expect(compileDeclaration(normalizeFx('curtain')).spanMs).toBe(450)
  expect(compileDeclaration(normalizeFx('view-morph')).spanMs).toBe(400)
})

it('ignores a midpoint queued by the controller previously attached to a live host', () => {
  const fx = 'view-swap 400ms linear'
  const a = jest.fn()
  const b = jest.fn()
  let first!: KuiController
  let second!: KuiController
  function Scene({ replace }: Readonly<{ replace: boolean }>) {
    first = useKui(fx)
    second = useKui(fx)
    return <Kui motion={replace ? second : first} inputs={{ onSwap: replace ? b : a }} parts={parts} />
  }
  const tree = render(<Scene replace={false} />)
  const source = tree.root.findByProps({ testID: 'source' })
  const queue: (() => void)[] = []
  jest.mocked(worklets.scheduleOnRN).mockImplementation((fn, ...args) => { queue.push(() => fn(...args)) })
  act(() => first.play())
  advance(200)
  act(() => tree.update(<Scene replace />))
  expect(tree.root.findByProps({ testID: 'source' })).toBe(source)
  expect(second.state.value).toBe('idle')
  act(() => queue.splice(0).forEach((fn) => fn()))
  expect(a).not.toHaveBeenCalled()
  expect(b).not.toHaveBeenCalled()
  act(() => second.play())
  advance(200)
  act(() => queue.splice(0).forEach((fn) => fn()))
  expect(b).toHaveBeenCalledTimes(1)
})
