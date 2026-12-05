import type { ReactElement } from 'react'
import { AccessibilityInfo, StyleSheet, Text, View } from 'react-native'
import { GestureStateManager } from 'react-native-gesture-handler'
import type { ManualGesture } from 'react-native-gesture-handler'
import { getByGestureTestId } from 'react-native-gesture-handler/jest-utils'
import Animated, { measure, useSharedValue } from 'react-native-reanimated'
import { act, create } from 'react-test-renderer'
import type { ReactTestRenderer } from 'react-test-renderer'
import * as worklets from 'react-native-worklets'
import { Kui, useKui } from '../../src/native/index'
import type { KuiAudioFrame, KuiAudioSource, KuiController } from '../../src/native/index'
import { SceneScope } from '../../src/native/scene'
import type { StepSample } from '../../src/native/playhead/sample'
import { useTouch } from '../../src/native/interaction/touch'
import type { Measurable } from '../../src/native/visibility'
import { cameraLayerDepth, cameraTravel, pointerTarget, stageTiltFor, stepTilt } from '../../src/shared/scene/camera'
import { lerp, stepLocalProgress } from '../../src/shared/scene/scenes'
import { answerOs } from './os'

type Frame = { read(info: { timeSincePreviousFrame: number }): void; active: boolean }
const mockFrames = new Set<Frame>()
jest.mock('react-native-reanimated', () => {
  const { useRef } = jest.requireActual('react')
  return {
    ...jest.requireActual('react-native-reanimated'), __esModule: true, measure: jest.fn(),
    useFrameCallback(read: Frame['read']) {
      const frame = useRef({ read, active: false, setActive(active: boolean) { this.active = active } }).current
      frame.read = read
      mockFrames.add(frame)
      return frame
    },
  }
})

const trees: ReactTestRenderer[] = []
const warn = jest.fn()
const root = (node: ReactElement) => <Kui.Provider reporter={{ warn }}>{node}</Kui.Provider>

beforeEach(() => {
  jest.useFakeTimers()
  warn.mockClear()
  mockFrames.clear()
  jest.mocked(measure).mockReset()
  const view = (View as unknown as { prototype: Measurable }).prototype
  jest.spyOn(view, 'measureInWindow').mockImplementation((read) => read(100, 80, 100, 100))
  jest.spyOn(GestureStateManager, 'fail').mockImplementation(() => undefined)
  jest.spyOn(worklets, 'scheduleOnUI').mockImplementation((fn: (...args: unknown[]) => void, ...args: unknown[]) => fn(...args))
  jest.spyOn(worklets, 'scheduleOnRN').mockImplementation((fn: (...args: unknown[]) => void, ...args: unknown[]) => fn(...args))
  answerOs(false)
})
afterEach(() => {
  act(() => trees.splice(0).forEach((tree) => tree.unmount()))
  jest.restoreAllMocks()
  jest.useRealTimers()
})

const tick = (ms = 16) => act(() => {
  for (const frame of mockFrames) if (frame.active) frame.read({ timeSincePreviousFrame: ms })
})
const flush = () => act(() => { jest.advanceTimersByTime(32) })
const layout = (width = 100, height = 100) => ({ nativeEvent: { layout: { x: 0, y: 0, width, height } } })

function mount(node: ReactElement) {
  let tree!: ReactTestRenderer
  act(() => { tree = create(root(node)) })
  trees.push(tree)
  return {
    tree,
    update: (element: ReactElement) => act(() => tree.update(root(element))),
    box: (tag: number) => tree.root.findAllByType(View).find(({ props }) => StyleSheet.flatten(props.style)?.marginTop === tag)!,
  }
}

type Scene = ReturnType<typeof mount>
const paint = (scene: Scene, tag: number) => scene.box(tag).props.jestAnimatedStyle.value
const matrix = (scene: Scene, tag: number) => paint(scene, tag).transform[0].matrix as number[]
const z = (scene: Scene, tag: number) => matrix(scene, tag)[14]

it('[preset scene,scene-step] paints the literal clock midpoint inside a window and leaves degenerate windows unchanged', () => {
  let motion!: KuiController
  function Run() {
    motion = useKui('scene progress:time duration:1000 on:manual')
    return (
      <Kui motion={motion} parts={{ cover: (
        <Kui fx={{ effect: 'scene-step', from: 0.25, to: 0.75, x: '0->100px', y: '0->50%', scale: '1->3', opacity: '0->1' }}
          style={{ marginTop: 1 }}><Text>Cover</Text></Kui>
      ) }}>
        <Kui fx="scene-step from:.5 to:.5 x:0->100px" style={{ marginTop: 2 }} />
        <Kui fx="scene-step from:.75 to:.25 x:0->100px" style={{ marginTop: 3 }} />
        <Kui fx="scene-step x:0->1em" style={{ marginTop: 4 }} />
        <Kui fx="scene-step opacity:.2->.8" style={{ marginTop: 5 }} />
      </Kui>
    )
  }
  const scene = mount(<Run />)
  flush()
  expect(paint(scene, 1)).toEqual({ opacity: 0, transform: [{ translateX: 0 }, { translateY: '0%' }, { scale: 1 }] })
  act(() => motion.seek(0.5))
  expect(paint(scene, 1)).toEqual({ opacity: 0.5, transform: [{ translateX: 50 }, { translateY: '25%' }, { scale: 2 }] })
  expect(paint(scene, 2)).toEqual({})
  expect(paint(scene, 3)).toEqual({})
  expect(paint(scene, 4)).toEqual({})
  expect(paint(scene, 5)).toEqual({ opacity: 0.5 })
  expect(warn).toHaveBeenCalledWith(expect.stringContaining('finite transition in native units'))
  act(() => motion.seek(1))
  expect(paint(scene, 1)).toEqual({ opacity: 1, transform: [{ translateX: 100 }, { translateY: '50%' }, { scale: 3 }] })
})

it('keeps a new scene at its first pose before the playhead publishes its samples', () => {
  function WaitingScene() {
    const samples = useSharedValue<StepSample[]>([])
    const scroll = useSharedValue(0)
    const { tracking } = useTouch(undefined, true, undefined, false)
    return <SceneScope stage={{ kind: 'scene', scroll: false }} step={0} samples={samples} scroll={scroll}
      scrollDriven={false} reduced={false} live={true} tracking={tracking} touching={false}>
      <Kui fx="scene-step x:0->100px" style={{ marginTop: 1 }} />
    </SceneScope>
  }
  expect(paint(mount(<WaitingScene />), 1)).toEqual({ transform: [{ translateX: 0 }] })
})

function scrollEvent(offset: number) {
  return { contentOffset: { x: 0, y: offset }, contentSize: { width: 100, height: 500 },
    layoutMeasurement: { width: 100, height: 100 }, contentInset: { top: 0, right: 0, bottom: 0, left: 0 }, eventName: 'onScroll' }
}

it('reads default view travel and an explicit scroll clock from the nearest Kui scroller', () => {
  const scene = mount(<Kui.ScrollView>
    <Kui fx="scene" style={{ marginTop: 20 }}>
      <Kui fx="scene-step from:.25 to:.75 x:0->100px" style={{ marginTop: 1 }} />
    </Kui>
    <Kui fx="camera-scene mouse-tilt:off timeline:scroll">
      <Kui fx="camera-layer z:10" style={{ marginTop: 2 }} />
    </Kui>
  </Kui.ScrollView>)
  const stage = scene.box(20)
  const position = { pageX: 0, pageY: 0, width: 100, height: 100 }
  jest.mocked(measure).mockImplementation((ref) => ref.current === stage.instance
    ? position as ReturnType<typeof measure> : { ...position, pageY: 0 } as ReturnType<typeof measure>)
  const scroll = scene.tree.root.findByType(Animated.ScrollView).props.onScrollWorklet.workletEventHandler.worklet
  act(() => { stage.props.onLayout(layout()); scroll(scrollEvent(200)) })
  flush()
  expect(paint(scene, 1)).toEqual({ transform: [{ translateX: 50 }] })
  expect(z(scene, 2)).toBe(260)
  position.pageY = -100
  act(() => scroll(scrollEvent(400)))
  flush()
  expect(paint(scene, 1)).toEqual({ transform: [{ translateX: 100 }] })
})

it('reads only the chosen band from the nearest scope and holds the static camera under reduced motion', () => {
  let send!: (frame: KuiAudioFrame) => void
  const source: KuiAudioSource = { subscribe(read) { send = read; return () => {} } }
  const scene = mount(<Kui fx="audio-source smoothing:0" inputs={{ audio: source }}>
    <Kui fx="camera-scene mouse-tilt:off"><Kui fx="camera-layer z:100" style={{ marginTop: 1 }} /></Kui>
    <Kui fx="camera-scene mouse-tilt:off audio:bass"><Kui fx="camera-layer z:100" style={{ marginTop: 2 }} /></Kui>
    <Kui fx="audio-source">
      <Kui fx="camera-scene mouse-tilt:off audio:bass"><Kui fx="camera-layer z:100" style={{ marginTop: 3 }} /></Kui>
    </Kui>
  </Kui>)
  act(() => send({ kind: 'spectrum', sampleRate: 8192, data: new Uint8Array(128).fill(255, 80) }))
  expect([z(scene, 1), z(scene, 2), z(scene, 3)]).toEqual([100, 100, 100])
  act(() => send({ kind: 'spectrum', sampleRate: 8192, data: new Uint8Array(128).fill(255, 0, 8) }))
  expect([z(scene, 1), z(scene, 2), z(scene, 3)]).toEqual([100, 150, 100])
  const onReduced = jest.mocked(AccessibilityInfo.addEventListener).mock.calls[0]![1]
  act(() => onReduced(true))
  flush()
  expect(z(scene, 2)).toBe(100)
})

it('[preset camera-scene,camera-layer] keeps mounted equal-depth siblings in the same paint order, with nearer planes above them', () => {
  const camera = (reverse: boolean) => <Kui fx="camera-scene 1000ms mouse-tilt:off">
    {(reverse ? [2, 1, 3] : [1, 2, 3]).map((tag) => <Kui key={tag} fx={{ effect: 'camera-layer', z: tag === 3 ? 1000 : 10 }}
      style={{ marginTop: tag }} />)}
  </Kui>
  const scene = mount(camera(false))
  const a = scene.box(1)
  const b = scene.box(2)
  const rank = (tag: number) => StyleSheet.flatten(scene.box(tag).props.style).zIndex
  const initial = [rank(1), rank(2)]
  expect(initial.slice().sort((left, right) => left - right)).toEqual([1, 2])
  expect(rank(3)).toBe(3)
  expect(paint(scene, 3)).toMatchObject({ opacity: 0, transform: [], pointerEvents: 'none' })
  tick(500)
  expect(z(scene, 1)).toBe(260)
  scene.update(camera(true))
  expect(scene.box(1)).toBe(a)
  expect(scene.box(2)).toBe(b)
  expect([rank(1), rank(2)]).toEqual(initial)
})

it('tilts a projected plane from an observed touch and clears the tilt on cancel', () => {
  const scene = mount(<Kui testID="stage" fx="camera-scene">
    <Kui style={{ marginTop: 1 }} fx="camera-layer z:100" />
  </Kui>)
  flush()
  act(() => scene.box(1).props.onLayout(layout(40, 20)))
  const layer = (getByGestureTestId('stage-touch') as ManualGesture).config
  const touch = { handlerTag: 42, changedTouches: [{ id: 1, absoluteX: 175, absoluteY: 130 }] } as
    Parameters<NonNullable<typeof layer.onTouchesDown>>[0]
  act(() => {
    layer.onTouchesDown!(touch)
    jest.runAllTicks()
  })
  tick()
  expect(matrix(scene, 1)[2]).toBeCloseTo(-0.005585, 6)
  expect(z(scene, 1)).toBe(100)
  const move = (absoluteX: number, absoluteY: number) => {
    act(() => layer.onTouchesMove!({ ...touch, changedTouches: [{ ...touch.changedTouches[0]!, absoluteX, absoluteY }] }))
    tick()
  }
  move(152, 155)
  expect(matrix(scene, 1)[6]).toBeCloseTo(-0.005585, 6)
  move(152, 132)
  expect(matrix(scene, 1)[6]).toBeCloseTo(-0.005585, 6)
  move(205, 130)
  expect(matrix(scene, 1)[2]).toBeCloseTo(-0.0051385, 6)
  act(() => {
    layer.onTouchesCancel!(touch)
    jest.runAllTicks()
  })
  expect(matrix(scene, 1)[2]).toBeCloseTo(0, 8)
  expect(GestureStateManager.fail).toHaveBeenCalledWith(42)
})

it('settles a reduced scene at its end and reports misplaced layers or unsupported drivers', () => {
  answerOs(true)
  const scene = mount(<>
    <Kui fx="scene progress:time"><Kui fx="scene-step x:0->100px" style={{ marginTop: 1 }} /></Kui>
    <Kui fx="scene-step x:0->100px" />
    <Kui fx="camera-layer" />
    <Kui fx="scene timeline:pointer" />
    <Kui fx="scene" />
  </>)
  flush()
  expect(paint(scene, 1)).toEqual({ transform: [{ translateX: 100 }] })
  expect(warn.mock.calls.flat()).toEqual(expect.arrayContaining([
    '"scene-step": requires a scene ancestor', '"camera-layer": requires a camera-scene ancestor',
    '"scene": timeline:pointer has no native scene driver',
    'scroll effects require a Kui.ScrollView or Kui.FlatList ancestor',
  ]))
})

it('workletizes numeric scene, tilt and camera dependencies through the consuming Babel plugin', () => {
  for (const fn of [stepLocalProgress, lerp, cameraLayerDepth, cameraTravel, pointerTarget, stageTiltFor, stepTilt]) {
    expect(fn).toHaveProperty('__workletHash', expect.any(Number))
  }
  expect(stepLocalProgress).toHaveProperty('__closure.0', expect.any(Function))
})

it('uses horizontal entry, midpoint and exit for an implicit scene and camera without overriding an authored y axis', () => {
  const scene = mount(<Kui.ScrollView horizontal>
    <Kui fx="scene progress:scroll" style={{ marginTop: 20 }}>
      <Kui fx="scene-step x:0->100px" style={{ marginTop: 1 }} />
    </Kui>
    <Kui fx="camera-scene mouse-tilt:off" style={{ marginTop: 21 }}>
      <Kui fx="camera-layer z:10" style={{ marginTop: 2 }} />
    </Kui>
    <Kui fx={'scene progress:scroll timeline:"view y" range:"0% 100%"'} style={{ marginTop: 22 }}>
      <Kui fx="scene-step x:0->100px" style={{ marginTop: 3 }} />
    </Kui>
  </Kui.ScrollView>)
  const stages = [scene.box(20), scene.box(21), scene.box(22)]
  const position = { pageX: 100, pageY: 0, width: 100, height: 100 }
  jest.mocked(measure).mockImplementation((ref) => (stages.some(stage => ref.current === stage.instance)
    ? position : { ...position, pageX: 0 }) as ReturnType<typeof measure>)
  const scroll = scene.tree.root.findByType(Animated.ScrollView).props.onScrollWorklet.workletEventHandler.worklet
  act(() => stages.forEach(stage => stage.props.onLayout(layout())))
  for (const [offset, x, depth] of [[0, 0, 10], [100, 50, 260], [200, 100, 510]] as const) {
    position.pageX = 100 - offset
    act(() => scroll({ ...scrollEvent(0), contentOffset: { x: offset, y: 0 }, contentSize: { width: 500, height: 100 } }))
    flush()
    expect(paint(scene, 1)).toEqual({ transform: [{ translateX: x }] })
    expect(z(scene, 2)).toBe(depth)
    expect(paint(scene, 3)).toEqual({ transform: [{ translateX: 50 }] })
  }
})
