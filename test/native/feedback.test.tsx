import type { ReactElement } from 'react'
import { RefreshControl, Text, View } from 'react-native'
import { Circle, LinearGradient } from 'react-native-svg'
import { act, create } from 'react-test-renderer'
import type { ReactTestRenderer } from 'react-test-renderer'
import * as worklets from 'react-native-worklets'
import { Kui, useKui } from '../../src/native/index'
import type { FeedbackInputs, KuiController } from '../../src/native/index'
import { answerOs } from './os'

jest.mock('react-native-reanimated', () => {
  const { useRef } = jest.requireActual('react')
  return {
    __esModule: true, ...jest.requireActual('react-native-reanimated'),
    useFrameCallback: () => useRef({ setActive() {} }).current,
  }
})

const pressTarget = (tree: ReactTestRenderer) => tree.root.findAll((node) =>
  node.type !== Kui.Pressable && typeof node.props.onPressIn === 'function')[0]!

const trees = new Set<ReactTestRenderer>()
const gesture = { nativeEvent: { locationX: 12, locationY: 24 } }

beforeEach(() => {
  jest.spyOn(worklets, 'scheduleOnUI').mockImplementation((fn: (...args: unknown[]) => void, ...args: unknown[]) => fn(...args))
})
afterEach(() => {
  act(() => trees.forEach((tree) => tree.unmount()))
  trees.clear()
  jest.restoreAllMocks()
})

function render(element: ReactElement) {
  let tree!: ReactTestRenderer
  act(() => { tree = create(element) })
  trees.add(tree)
  return tree
}

function controlled(fx: string, renderHost = (motion: KuiController) => <Kui motion={motion} testID="feedback" />) {
  let motion!: KuiController
  function Scene() {
    motion = useKui(fx)
    return renderHost(motion)
  }
  const tree = render(<Scene />)
  return { tree, seek: (n: number) => act(() => motion.seek(n)) }
}

const painted = (tree: ReactTestRenderer) => tree.root.findAllByType(View)
  .map((node) => node.props.jestAnimatedStyle?.value).filter(Boolean)

it.each([
  ['skeleton-to-content', 0.5, { opacity: 0.5 }],
  ['toast-slide-in', 0.25, { opacity: 0.25, transform: [{ translateX: 0 }, { translateY: 18 }] }],
  ['toast-slide-out', 0.25, { opacity: 0.75, transform: [{ translateX: 0 }, { translateY: 6 }] }],
  ['shake-error', 0.5, { transform: [{ translateX: -4 }, { translateY: 0 }] }],
  ['wobble y:12px', 0.15, { transform: [{ translateX: -6 }, { translateY: 12 }, { rotate: '-6deg' }] }],
  ['badge-pop', 0.6, { transform: [{ scale: 1.18 }] }],
  ['count-bump', 0.5, { transform: [{ scale: 1.3 }] }],
])('paints shared style feedback for %s', (name, time, expected) => {
  const { tree, seek } = controlled(`${name} 1000ms linear`)
  seek(time)
  expect(painted(tree)).toContainEqual(expect.objectContaining(expected))
})

it('[preset skeleton-shimmer] moves the shared gradient positions and preserves the busy state', () => {
  const { tree, seek } = controlled('skeleton-shimmer 1000ms linear repeat:1')
  expect(tree.root.findByType(LinearGradient).props.x2).toBe('100%')
  expect(tree.root.findAllByType(View).find((node) => node.props.testID === 'feedback')!.props.accessibilityState).toEqual({ busy: true })
  for (const [time, offset] of [[0, '-75%'], [0.5, '-25%'], [1, '25%']] as const) {
    seek(time)
    expect(painted(tree)).toContainEqual(expect.objectContaining({ transform: [{ translateX: offset }, { translateY: 0 }] }))
  }
})

it('[preset spinner,spinner-dots,spinner-ring,progress-indeterminate] paints distinct spinner shapes and stretches only the progress bar’s width', () => {
  const spin = controlled('spinner 1000ms linear repeat:1')
  spin.seek(0.25)
  expect(painted(spin.tree)).toContainEqual(expect.objectContaining({ transform: [{ rotate: '90deg' }] }))
  expect(spin.tree.root.findAllByType(Circle)[1]!.props.strokeDasharray).toEqual([19, 57])

  const ring = render(<Kui fx="spinner-ring" />)
  expect(ring.root.findAllByType(Circle)[1]!.props.strokeDasharray).toEqual([4, 4])
  const dots = render(<Kui fx="spinner-dots dotSize:10px" />)
  expect(dots.root.findAllByType(Circle).map(({ props }) => [props.cx, props.r])).toEqual([[5, 5], [25, 5], [45, 5]])
  expect(render(<Kui fx="spinner-dots dotSize:2em" />).root.findAllByType(Circle)[0]!.props.r).toBe(4)
  expect(render(<Kui fx="spinner-dots dotSize:10%" />).root.findAllByType(Circle)[0]!.props.r).toBe(4)

  const bar = controlled('progress-indeterminate 1000ms linear repeat:1')
  bar.seek(0.5)
  expect(painted(bar.tree)).toContainEqual(expect.objectContaining({
    transformOrigin: '0% 50%', transform: [{ translateX: '0%' }, { translateY: 0 }, { scaleX: 1 }],
  }))
})

it('keeps reduced-motion loading still and busy, composing caller accessibility and children', () => {
  answerOs(true)
  const tree = render(<Kui.Pressable fx="spinner" testID="loading" accessibilityState={{ selected: true }}>
    {({ pressed }) => <Text>{pressed ? 'Pressed' : 'Loading'}</Text>}
  </Kui.Pressable>)
  expect(pressTarget(tree).props.accessibilityState).toEqual({ busy: true, selected: true })
  expect(tree.root.findByType(Text).props.children).toBe('Loading')
  expect(tree.root.findAllByType(Circle)).toHaveLength(2)
  expect(painted(tree).filter((style) => style.transform)).toContainEqual(expect.objectContaining({ transform: [] }))
  expect(render(<Kui fx="skeleton-shimmer" />).root.findAllByType(LinearGradient)).toHaveLength(0)
})

it('validates feedback surfaces and leaves an app-owned refresh control alone', () => {
  const warn = jest.fn()
  const custom = jest.fn()
  const tree = render(<Kui.Provider reporter={{ warn }}>
    <Kui fx="copy-confirm" />
    <Kui.Text fx="spinner">Wait</Kui.Text>
    <Kui fx="pull-to-refresh" />
    <Kui.ScrollView fx="spinner" />
    <Kui fx="ripple timeline:scroll" />
    <Kui.Pressable fx="confetti-burst" style={() => ({ opacity: 1 })} />
    <Kui.ScrollView refreshControl={<RefreshControl refreshing onRefresh={custom} />} />
  </Kui.Provider>)
  expect(warn.mock.calls.map(([message]) => message)).toEqual([
    '"copy-confirm": requires Kui.Pressable',
    '"spinner": no renderer for the "text" host',
    '"pull-to-refresh": requires a Kui scroll host',
    '"spinner": no feedback overlay for a Kui scroll host',
    '"ripple": timeline:scroll has no native driver',
    '"confetti-burst": `style` is a function: Reanimated needs an object or array style to paint this effect',
  ])
  expect(tree.root.findByType(RefreshControl).props.onRefresh).toBe(custom)
})

it('[preset pull-to-refresh] holds refresh to one request until it settles and honours controlled refreshing', async () => {
  let resolve!: () => void
  const onRefresh = jest.fn()
    .mockImplementationOnce(() => new Promise<void>((done) => { resolve = done }))
    .mockImplementationOnce(() => { throw new Error('offline') })
  const scene = (refreshing: boolean, feedback: FeedbackInputs = { refreshing, onRefresh }) => (
    <Kui.ScrollView fx="pull-to-refresh" inputs={{ feedback }} />
  )
  const tree = render(scene(false))
  const control = () => tree.root.findByType(RefreshControl).props
  expect(control().refreshing).toBe(false)
  await act(async () => { control().onRefresh(); control().onRefresh() })
  expect(onRefresh).toHaveBeenCalledTimes(1)
  act(() => tree.update(scene(true)))
  expect(control().refreshing).toBe(true)
  await act(async () => { resolve(); control().onRefresh() })
  expect(onRefresh).toHaveBeenCalledTimes(1)
  act(() => tree.update(scene(false)))
  await act(async () => { control().onRefresh() })
  await act(async () => { control().onRefresh() })
  expect(onRefresh).toHaveBeenCalledTimes(3)
  act(() => tree.update(scene(false, {})))
  await act(async () => { control().onRefresh() })
  expect(onRefresh).toHaveBeenCalledTimes(3)
})

it('[preset copy-confirm] shows confirmation only after a successful app copy and clears it on cancellation', async () => {
  let resolve!: () => void
  let motion!: KuiController
  const onCopy = jest.fn()
    .mockRejectedValueOnce(new Error('permission denied'))
    .mockImplementationOnce(() => new Promise<void>((done) => { resolve = done }))
  const onPress = jest.fn()
  function Scene({ disabled = false }: Readonly<{ disabled?: boolean }>) {
    motion = useKui('copy-confirm 1000ms linear')
    return <Kui.Pressable motion={motion} inputs={{ feedback: { onCopy } }} onPress={onPress}
      parts={{ confirmation: <Text>Done</Text> }} disabled={disabled} />
  }
  const tree = render(<Scene />)
  const press = () => pressTarget(tree).props.onPress(gesture)
  const opacity = () => painted(tree).find((style) => style.opacity !== undefined)?.opacity
  expect(tree.root.findByType(Text).props.children).toBe('Done')
  await act(async () => { press(); motion.seek(0.5) })
  expect(opacity()).toBe(0)
  await act(async () => { press(); press() })
  expect(onCopy).toHaveBeenCalledTimes(2)
  expect(opacity()).toBe(0)
  await act(async () => { resolve() })
  act(() => motion.seek(0.5))
  expect(opacity()).toBe(1)
  act(() => motion.cancel())
  expect(opacity()).toBe(0)
  act(() => tree.update(<Scene disabled />))
  await act(async () => { press() })
  expect(onCopy).toHaveBeenCalledTimes(2)
  expect(onPress).toHaveBeenCalledTimes(4)
})

it('discards a late copy result after the host unmounts', async () => {
  let resolve!: () => void
  let motion!: KuiController
  const onCopy = () => new Promise<void>((done) => { resolve = done })
  function Scene({ attached }: Readonly<{ attached: boolean }>) {
    motion = useKui('copy-confirm')
    return attached ? <Kui.Pressable motion={motion} inputs={{ feedback: { onCopy } }} /> : null
  }
  const tree = render(<Scene attached />)
  expect(tree.root.findByType(Text).props.children).toBe('Copied')
  await act(async () => { pressTarget(tree).props.onPress(gesture) })
  act(() => tree.update(<Scene attached={false} />))
  await act(async () => { resolve() })
  expect(motion.state.value).toBe('idle')
})

it('does not restart copy confirmation after cancellation before settlement', async () => {
  let resolve!: () => void
  let motion!: KuiController
  const onCopy = jest.fn()
    .mockImplementationOnce(() => new Promise<void>((done) => { resolve = done }))
    .mockResolvedValueOnce(undefined)
  function Scene() {
    motion = useKui('copy-confirm 1000ms linear')
    return <Kui.Pressable motion={motion} inputs={{ feedback: { onCopy } }} />
  }
  const tree = render(<Scene />)
  const press = () => pressTarget(tree).props.onPress(gesture)
  act(() => press())
  act(() => { motion.cancel(); motion.seek(0.25) })
  await act(async () => { resolve() })
  expect(motion.state.value).toBe('paused')
  expect(motion.elapsed.value).toBe(250)
  expect(painted(tree)).toContainEqual(expect.objectContaining({ opacity: 0 }))
  await act(async () => { press() })
  expect(motion.state.value).toBe('running')
  expect(onCopy).toHaveBeenCalledTimes(2)
})
