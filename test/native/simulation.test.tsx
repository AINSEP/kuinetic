import { AppState, View } from 'react-native'
import { getByGestureTestId } from 'react-native-gesture-handler/jest-utils'
import type { PanGesture } from 'react-native-gesture-handler'
import type { SharedValue } from 'react-native-reanimated'
import { Circle } from 'react-native-svg'
import { act, create } from 'react-test-renderer'
import type { ReactTestRenderer } from 'react-test-renderer'
import * as worklets from 'react-native-worklets'
import { Kui, useKui } from '../../src/native/index'
import type { Fx, KuiController, KuiProps } from '../../src/native/index'
import { createFluidDrop, stepFluidDrop } from '../../src/shared/simulation/fluid'
import { spawnParticlesGrid, stepParticle } from '../../src/shared/simulation/particles'
import { answerOs } from './os'

interface Frame {
  read(info: { timeSincePreviousFrame: number | null }): void
  active: boolean
  setActive(active: boolean): void
}

const mockFrames = new Set<Frame>()
jest.mock('react-native-reanimated', () => {
  const { useRef } = jest.requireActual('react')
  return {
    __esModule: true, ...jest.requireActual('react-native-reanimated'),
    useFrameCallback: (read: Frame['read']) => {
      const frame: Frame = useRef({ read, active: false, setActive(active: boolean) { this.active = active } }).current
      frame.read = read
      mockFrames.add(frame)
      return frame
    },
  }
})

const trees = new Set<ReactTestRenderer>()
let changeApp: Parameters<typeof AppState.addEventListener>[1]
const hops: Array<() => void> = []
const scheduleNow = (fn: (...args: unknown[]) => void, ...args: unknown[]) => fn(...args)
beforeEach(() => {
  mockFrames.clear()
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_, listener) => {
    changeApp = listener
    return { remove() {} }
  })
  jest.spyOn(worklets, 'scheduleOnUI').mockImplementation(scheduleNow)
  jest.spyOn(worklets, 'scheduleOnRN').mockImplementation(scheduleNow)
})
afterEach(() => {
  act(() => trees.forEach((tree) => tree.unmount()))
  trees.clear()
  hops.length = 0
  jest.restoreAllMocks()
})

// Flush the native mapper dependency chain after an input and before inspecting SVG props.
function drive(work: () => void) {
  act(work)
  const runtime = globalThis as typeof globalThis & { __mapperRun?: () => void }
  act(() => {
    runtime.__mapperRun?.()
    runtime.__mapperRun?.()
  })
}

const activeFrames = () => [...mockFrames].filter((frame) => frame.active)
const tick = (ms: number | null) => drive(() => activeFrames().forEach((frame) => frame.read({ timeSincePreviousFrame: ms })))
const gesture = () => (getByGestureTestId('surface') as PanGesture).config
const touch = (event: 'onTouchesDown' | 'onTouchesMove' | 'onTouchesUp' | 'onTouchesCancel', x: number, y: number, id = 1) => {
  const point = { id, x, y, absoluteX: x + 50, absoluteY: y + 50 }
  drive(() => gesture()[event]!({ changedTouches: [point] } as Parameters<NonNullable<PanGesture['config']['onTouchesDown']>>[0]))
}

function mount(fx: Fx, auto = true) {
  let motion!: KuiController
  function Surface(props: Readonly<KuiProps>) {
    motion = useKui(fx)
    return <Kui {...props} motion={motion} testID="surface" />
  }
  const reporter = { warn: jest.fn() }
  const app = (focused = true, props: KuiProps = {}) => <Kui.Provider reporter={reporter} focused={focused}><Surface {...props} /></Kui.Provider>
  let tree!: ReactTestRenderer
  drive(() => { tree = create(app()) })
  trees.add(tree)
  if (auto) {
    drive(() => motion.play())
    tick(0)
  }
  return {
    get motion() { return motion },
    tree, reporter,
    layout: (width = 100, height = 100) => drive(() => {
      const overlay = tree.root.findAllByType(View).find(({ props }) => props.importantForAccessibility === 'no-hide-descendants')!
      overlay.props.onLayout({ nativeEvent: { layout: { width, height } } })
    }),
    dots: () => tree.root.findAllByType(Circle).map((dot) => dot.props.jestAnimatedProps.value),
    update: (focused: boolean, props?: KuiProps) => drive(() => tree.update(app(focused, props))),
    unmount: () => { drive(() => tree.unmount()); trees.delete(tree) },
  }
}

it.each([['particle-dissolve count:10 radius:20 color:#ff0000'], [{ effect: 'particle-dissolve', count: 10, radius: 20, color: '#ff0000' }]] as const)(
  '[preset particle-dissolve] uses the same measured grid and fixed particle steps with %p', (fx) => {
    const view = mount(fx as Fx) // The advanced flat-object types arrive in B48.
    view.layout()
    expect(view.dots()).toHaveLength(10)
    expect(view.dots()[0]).toMatchObject({ cx: 100 / 6, cy: 12.5, r: 1.5, opacity: 1 })
    expect(view.dots()[9]).toMatchObject({ cx: 100 / 6, cy: 87.5, r: 1.5 })
    expect(activeFrames()).toHaveLength(0)

    // Half-radius repulsion is 2.5 points before the shared 0.88 damping.
    touch('onTouchesDown', 100 / 6 + 10, 12.5)
    tick(null)
    tick(-8)
    tick(8)
    expect(view.dots()[0]).toMatchObject({ cx: 100 / 6 })
    tick(8)
    expect(view.dots()[0]).toMatchObject({ cx: expect.closeTo(14.4666666667, 8), cy: 12.5 })
    touch('onTouchesCancel', 0, 0)
    for (let index = 0; index < 160; index += 1) tick(16)
    expect(view.dots()[0]).toMatchObject({ cx: 100 / 6 })
    expect(activeFrames()).toHaveLength(0)

    view.layout(200, 100)
    expect(view.dots()[0]).toMatchObject({ cx: 25, cy: 100 / 6 })
    view.layout(200, 100)
    expect(view.reporter.warn).not.toHaveBeenCalled()
  },
)

it.each(['fluid-trail', 'cursor-fluid', 'fluid-cursor'])('[preset %s] paints and caps a 1000 ms stall at six steps', (effect) => {
  const view = mount(`${effect} size:20 viscosity:0.5 color:#0088ff`)
  expect(view.dots()[0]).toMatchObject({ r: 0, opacity: 0 })
  view.layout()
  expect(gesture().manualActivation).toBe(true)
  expect(gesture().onTouchesMove).toHaveProperty('__workletHash', expect.any(Number))
  touch('onTouchesDown', 20, 40)
  touch('onTouchesMove', 30, 40)
  expect(view.dots()[1]).toMatchObject({ cx: 30, cy: 40, r: 10, opacity: 0.8 })
  // Initial vx = 2, friction halves vx each step, and each step multiplies opacity by 0.94.
  tick(1000)
  expect(view.dots()[1]).toMatchObject({ cx: 33.9375, cy: 40, opacity: expect.closeTo(0.5518958248448, 12) })
  touch('onTouchesCancel', 0, 0)
  touch('onTouchesMove', 80, 40)
  expect(view.dots()[2]).toMatchObject({ opacity: 0 })
  for (let index = 0; index < 56; index += 1) tick(16)
  expect(view.dots().every(({ opacity }) => opacity === 0)).toBe(true)
  expect(activeFrames()).toHaveLength(0)
})

it('keeps the newest 32 drops and ignores secondary touches and an empty down event', () => {
  const view = mount('fluid-trail, drag-x')
  view.layout()
  expect(gesture().manualActivation).toBe(false)
  drive(() => gesture().onTouchesDown!({ changedTouches: [] } as unknown as Parameters<NonNullable<PanGesture['config']['onTouchesDown']>>[0]))
  touch('onTouchesDown', 10, 40)
  touch('onTouchesDown', 15, 50, 2)
  touch('onTouchesMove', 20, 50, 2)
  touch('onTouchesUp', 20, 50, 2)
  for (let x = 11; x <= 50; x++) touch('onTouchesMove', x, 40)
  expect(view.dots().map(({ cx }) => cx)).toEqual(Array.from({ length: 32 }, (_, i) => 19 + i))
  touch('onTouchesUp', 50, 40)
  touch('onTouchesMove', 90, 40)
  drive(() => gesture().onFinalize!({} as Parameters<NonNullable<PanGesture['config']['onFinalize']>>[0]))
  expect(view.dots()[31]).toMatchObject({ cx: 50 })
  drive(() => view.motion.cancel())
  expect(view.dots()[0]).toMatchObject({ opacity: 0 })
  expect(activeFrames()).toHaveLength(0)
})

it('bounds the particle pool and waits for its authored delay', () => {
  const view = mount('particle-dissolve 100ms 100ms count:300, fade-up 200ms', false)
  view.layout()
  expect(view.dots()).toHaveLength(60)
  expect(view.dots()[0]).toMatchObject({ opacity: 0 })
  drive(() => view.motion.play())
  tick(99)
  expect(view.dots()[0]).toMatchObject({ opacity: 0 })
  tick(1)
  expect(view.dots()[0]).toMatchObject({ cx: 6.25, cy: 6.25, opacity: 1 })
  expect(view.reporter.warn).not.toHaveBeenCalled()
})

it('pauses an interactive preset after its zero-length playhead finishes', () => {
  const view = mount('fluid-trail size:12')
  view.layout()
  touch('onTouchesDown', 30, 30)
  const loop = activeFrames()[0]!
  drive(() => view.motion.pause())
  expect(activeFrames()).toHaveLength(0)
  drive(() => loop.read({ timeSincePreviousFrame: 96 }))
  touch('onTouchesMove', 40, 40)
  expect(view.dots()[0]).toMatchObject({ cx: 30, r: 6, opacity: 0.8 })
  expect(view.dots()[1]).toMatchObject({ opacity: 0 })
  drive(() => view.motion.play())
  tick(16)
  expect(view.dots()[0]).toMatchObject({ opacity: 0.752 })
  expect(view.dots()[1]).toMatchObject({ opacity: 0 })
})

it('drops background and unmount work and requires a fresh touch after foreground', () => {
  const view = mount('fluid-trail')
  view.layout()
  touch('onTouchesDown', 10, 10)
  const loop = activeFrames()[0]!
  const backgroundFrame = loop.read
  const world = view.tree.root.findAll(({ props }) => props.world && props.index === 0)[0]!.props.world as SharedValue<unknown>
  const input = view.tree.root.findAll(({ props }) => props.touch && props.timed)[0]!.props.touch as SharedValue<unknown>
  const modify = jest.spyOn(world, 'modify')
  const writeWorld = jest.spyOn(world, 'value', 'set')
  const writeTouch = jest.spyOn(input, 'value', 'set')
  tick(16)
  expect(modify).toHaveBeenCalledTimes(1)
  const expectNoLateWrites = (deliver: () => void) => {
    const snapshot = JSON.stringify([world.value, input.value])
    modify.mockClear()
    writeWorld.mockClear()
    writeTouch.mockClear()
    drive(deliver)
    expect(JSON.stringify([world.value, input.value])).toBe(snapshot)
    expect(modify).not.toHaveBeenCalled()
    expect(writeWorld).not.toHaveBeenCalled()
    expect(writeTouch).not.toHaveBeenCalled()
    expect(activeFrames()).toHaveLength(0)
  }
  drive(() => changeApp('background'))
  expect(activeFrames()).toHaveLength(0)
  expectNoLateWrites(() => backgroundFrame({ timeSincePreviousFrame: 16 }))
  touch('onTouchesDown', 30, 30)
  expect(view.dots()[0]).toMatchObject({ opacity: 0 })
  drive(() => changeApp('active'))
  touch('onTouchesMove', 20, 20)
  expect(activeFrames()).toHaveLength(0)

  jest.mocked(worklets.scheduleOnRN).mockImplementation((fn: (...args: unknown[]) => void, ...args: unknown[]) => {
    hops.push(() => fn(...args))
  })
  touch('onTouchesDown', 40, 40)
  const foregroundFrame = loop.read
  drive(() => view.motion.pause())
  drive(() => view.motion.play())
  expect(hops).toHaveLength(3)
  expect(input.value).toMatchObject({ enabled: true, id: 1 })
  expect(view.motion.state.value).toBe('running')
  view.unmount()
  expectNoLateWrites(() => {
    hops.splice(0).reverse().forEach((deliver) => deliver())
    foregroundFrame({ timeSincePreviousFrame: 16 })
    backgroundFrame({ timeSincePreviousFrame: 16 })
  })
})

it('holds input on an unfocused screen and under reduced motion', () => {
  answerOs(true)
  const view = mount('particle-dissolve')
  view.layout(0, 100)
  view.layout(100, 0)
  view.layout()
  touch('onTouchesDown', 25, 25)
  expect(view.dots()[0]).toMatchObject({ opacity: 0 })
  expect(activeFrames()).toHaveLength(0)
  view.update(false)
  expect(gesture().enabled).toBe(false)
})

it('reports unavailable surfaces and keeps a separate valid renderer', () => {
  const reporter = { warn: jest.fn() }
  let tree!: ReactTestRenderer
  drive(() => {
    tree = create(<Kui.Provider reporter={reporter}>
      <Kui.Text fx="particle-dissolve, fade-up" />
      <Kui fx="fluid-trail timeline:scroll" />
    </Kui.Provider>)
  })
  trees.add(tree)
  expect(reporter.warn.mock.calls.flat()).toEqual([
    '"particle-dissolve": no renderer for the "text" host',
    '"fluid-trail": timeline:scroll has no native driver',
  ])
  expect(tree.root.findAllByType(Circle)).toHaveLength(0)
})

it('preserves every shared physics function as a Worklet with no captured runtime dependency', () => {
  for (const step of [createFluidDrop, stepFluidDrop, spawnParticlesGrid, stepParticle]) {
    const worklet = step as typeof step & { __closure?: object }
    expect(worklet).toHaveProperty('__workletHash', expect.any(Number))
    expect(worklet.__closure ?? {}).toEqual({})
  }
})
