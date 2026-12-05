import { useState } from 'react'
import type { ReactElement } from 'react'
import { Button, Text, TextInput, View } from 'react-native'
import { Path } from 'react-native-svg'
import { act, create } from 'react-test-renderer'
import type { ReactTestRenderer } from 'react-test-renderer'
import * as worklets from 'react-native-worklets'
import { Kui, useKui } from '../../src/native/index'
import type { FormInputs, KuiController } from '../../src/native/index'
import { answerOs } from './os'

interface Frame {
  read(info: { timeSincePreviousFrame: number }): void
  active: boolean
  setActive(active: boolean): void
}
const mockFrames = new Set<Frame>()

jest.mock('react-native-reanimated', () => {
  const actual = jest.requireActual('react-native-reanimated')
  const { useRef } = jest.requireActual('react')
  return Object.assign({ __esModule: true }, actual, {
    useFrameCallback: (read: Frame['read']) => {
      const frame: Frame = useRef({ read, active: false, setActive(active: boolean) { this.active = active } }).current
      frame.read = read
      mockFrames.add(frame)
      return frame
    },
  })
})

const trees = new Set<ReactTestRenderer>()
beforeEach(() => {
  mockFrames.clear()
  jest.useFakeTimers()
  jest.spyOn(worklets, 'scheduleOnUI').mockImplementation((fn: (...args: unknown[]) => void, ...args: unknown[]) => fn(...args))
  jest.spyOn(worklets, 'scheduleOnRN').mockImplementation((fn: (...args: unknown[]) => void, ...args: unknown[]) => fn(...args))
})
afterEach(() => {
  act(() => trees.forEach((tree) => tree.unmount()))
  trees.clear()
  jest.useRealTimers()
  jest.restoreAllMocks()
})

function advance(ms: number) {
  act(() => {
    for (const frame of mockFrames) if (frame.active) frame.read({ timeSincePreviousFrame: ms })
  })
}

function mount(node: ReactElement) {
  const reporter = { warn: jest.fn() }
  const scene = (child: ReactElement) => <Kui.Provider reporter={reporter}>{child}</Kui.Provider>
  let tree!: ReactTestRenderer
  act(() => { tree = create(scene(node)) })
  trees.add(tree)
  const meter = (label: string) => tree.root.findAllByType(View).find(({ props }) => props.accessibilityLabel === label)
  return {
    tree, reporter, meter,
    update: (child: ReactElement) => act(() => tree.update(scene(child))),
    unmount: () => { act(() => tree.unmount()); trees.delete(tree) },
    opacities: (label: string) => meter(label)?.findAllByType(View).slice(1).map(({ props }) => props.jestAnimatedStyle.value.opacity),
    press: () => tree.root.findAll(({ props, type }) => type !== Kui.Pressable &&
      typeof props.onPressIn === 'function' && typeof props.onPress === 'function')[0]!,
    spinner: () => tree.root.findAllByType(View).find(({ props }) => props.jestAnimatedStyle?.value?.transform?.[0]?.rotate !== undefined),
    check: () => tree.root.findAllByType(Path),
    button: (title: string) => tree.root.findAllByType(Button).find(({ props }) => props.title === title),
  }
}

function deferred() {
  let resolve!: () => void
  let reject!: (reason: Error) => void
  const promise = new Promise<void>((yes, no) => { resolve = yes; reject = no })
  return { promise, resolve, reject }
}

it('[preset strength-meter] paints zero for an empty password and animates to four lit segments on the shared 0–4 scale', () => {
  function Fixture() {
    const [value, setValue] = useState('')
    return <Kui fx="strength-meter 200ms linear" inputs={{ form: { value } }}>
      <TextInput value={value} onChangeText={setValue} secureTextEntry />
    </Kui>
  }
  const view = mount(<Fixture />)
  const input = view.tree.root.findByType(TextInput)
  expect(view.meter('Password strength')?.props.accessibilityValue).toEqual({ min: 0, max: 4, now: 0 })
  expect(view.opacities('Password strength')).toEqual([0.35, 0.35, 0.35, 0.35])
  act(() => input.props.onChangeText('BetterPass42!'))
  advance(100)
  expect(view.opacities('Password strength')).toEqual([1, 1, 0.35, 0.35])
  advance(100)
  expect(view.opacities('Password strength')).toEqual([1, 1, 1, 1])
  expect(view.meter('Password strength')?.props.accessibilityValue.now).toBe(4)
  act(() => input.props.onChangeText('123456'))
  advance(200)
  expect(view.opacities('Password strength')).toEqual([1, 1, 0.35, 0.35])
  expect(view.tree.root.findByType(TextInput)).toBe(input)
  view.update(<Kui fx="strength-meter" />)
  expect(view.meter('Password strength')?.props.accessibilityValue.now).toBe(0)
  expect(view.reporter.warn).not.toHaveBeenCalled()
})

it('[preset carousel] uses a controller for plain carousel and honors the authored count without step inputs', () => {
  let controller!: KuiController
  function Fixture() {
    controller = useKui([{ effect: 'carousel', steps: 4, duration: 400, ease: 'linear' }])
    return <Kui motion={controller} />
  }
  const view = mount(<Fixture />)
  expect(view.meter('Step progress')?.props.accessibilityValue).toEqual({ min: 0, max: 4, now: 1 })
  expect(view.opacities('Step progress')).toEqual([0.35, 0.35, 0.35, 0.35])
  act(() => controller.seek(1))
  expect(view.opacities('Step progress')).toEqual([1, 0.35, 0.35, 0.35])
  expect(view.button('Next step')).toBeUndefined()
  expect(view.reporter.warn).not.toHaveBeenCalled()
})

it.each(['step-progress', 'carousel'])('[preset step-progress] keeps the active key after a reorder with %s and requests wrapped navigation', (effect) => {
  const change = jest.fn()
  const steps = (keys: string[], activeKey: string) => (
    <Kui fx={`${effect} 100ms linear`} inputs={{ form: { steps: { keys, activeKey, onActiveKeyChange: change } } }} />
  )
  const view = mount(steps(['a', 'b', 'c'], 'b'))
  expect(view.meter('Step progress')?.props.accessibilityValue).toEqual({ min: 0, max: 3, now: 2 })
  expect(view.opacities('Step progress')).toEqual([1, 1, 0.35])
  view.update(steps(['a', 'c', 'b'], 'b'))
  advance(100)
  expect(view.meter('Step progress')?.props.accessibilityValue.now).toBe(3)
  expect(view.opacities('Step progress')).toEqual([1, 1, 1])
  expect(change).not.toHaveBeenCalled()
  act(() => view.button('Next step')!.props.onPress())
  act(() => view.button('Previous step')!.props.onPress())
  expect(change.mock.calls).toEqual([['a'], ['c']])
  expect(view.meter('Step progress')?.props.accessibilityValue.now).toBe(3)
  view.update(steps(['a', 'c'], 'b'))
  advance(100)
  expect(view.meter('Step progress')?.props.accessibilityValue).toEqual({ min: 0, max: 2, now: 2 })
  view.update(steps(['a'], 'a'))
  expect(view.button('Previous step')).toBeUndefined()
  view.update(steps([], 'a'))
  expect(view.meter('Step progress')).toBeUndefined()
  expect(view.reporter.warn).not.toHaveBeenCalled()
})

function submit(onSubmit?: FormInputs['onSubmit'], disabled = false) {
  return <Kui.Pressable fx="submit-to-spinner-to-check hold:150ms" accessibilityLabel="Send" disabled={disabled}
    accessibilityState={{ selected: true }} inputs={{ form: { onSubmit } }}>
    <Text>Send</Text>
  </Kui.Pressable>
}

it('[preset submit-to-spinner-to-check] runs one submission through loading and a single done state, preserving the accessible pressable', async () => {
  const run = deferred()
  const onSubmit = jest.fn(() => run.promise)
  const view = mount(submit(onSubmit))
  const button = view.press()
  expect(button.props.accessibilityState).toEqual({ selected: true, busy: false })
  act(() => { button.props.onPress({}); button.props.onPress({}) })
  expect(onSubmit).toHaveBeenCalledTimes(1)
  expect(button.props.accessibilityState.busy).toBe(true)
  expect(view.check()).toHaveLength(0)
  expect(view.spinner()?.props.accessible).toBe(false)
  advance(175)
  expect(view.spinner()?.props.jestAnimatedStyle.value.transform).toEqual([{ rotate: '90deg' }])
  advance(700)
  expect(view.spinner()?.props.jestAnimatedStyle.value.transform).toEqual([{ rotate: '90deg' }])
  await act(async () => { run.resolve() })
  expect(view.press()).toBe(button)
  expect(button.props.accessibilityState.busy).toBe(false)
  expect(view.spinner()).toBeUndefined()
  expect(view.check()).toHaveLength(1)
  expect(view.check()[0]!.props.jestAnimatedProps.value.strokeDashoffset).toBe(0)
  act(() => { button.props.onPress({}); jest.advanceTimersByTime(149) })
  expect(onSubmit).toHaveBeenCalledTimes(1)
  expect(view.check()).toHaveLength(1)
  act(() => jest.advanceTimersByTime(1))
  expect(view.check()).toHaveLength(0)
})

it('leaves a rejected app error visible and allows an immediate retry, including under reduced motion', async () => {
  answerOs(true)
  const first = deferred()
  const retry = deferred()
  const requests = jest.fn().mockReturnValueOnce(first.promise).mockReturnValueOnce(retry.promise)
  function Fixture() {
    const [error, setError] = useState('')
    return <>
      {submit(async () => {
        try { await requests() }
        catch (failure) { setError((failure as Error).message); throw failure }
      })}
      {error.length > 0 && <Text accessibilityLiveRegion="polite" testID="submit-error">{error}</Text>}
    </>
  }
  const view = mount(<Fixture />)
  act(() => view.press().props.onPress({}))
  expect(view.spinner()?.props.jestAnimatedStyle.value.transform).toEqual([{ rotate: '0deg' }])
  await act(async () => { first.reject(new Error('Please try again')) })
  expect(view.press().props.accessibilityState.busy).toBe(false)
  expect(view.spinner()).toBeUndefined()
  expect(view.check()).toHaveLength(0)
  expect(view.tree.root.findByProps({ testID: 'submit-error' }).props.children).toBe('Please try again')
  act(() => view.press().props.onPress({}))
  expect(requests).toHaveBeenCalledTimes(2)
  await act(async () => { retry.resolve() })
  expect(view.check()).toHaveLength(1)
})

it.each(['resolve', 'reject'] as const)('ignores a stale %s after unmount and avoids scheduling an idle reset', async (settle) => {
  const run = deferred()
  const view = mount(submit(() => run.promise))
  const press = view.press().props.onPress
  act(() => press({}))
  view.unmount()
  const timers = jest.spyOn(globalThis, 'setTimeout')
  await act(async () => { run[settle](new Error('Stale')) })
  expect(timers).not.toHaveBeenCalledWith(expect.any(Function), 150)
  act(() => press({}))
  expect(timers).not.toHaveBeenCalledWith(expect.any(Function), 150)
})

it('composes onPress and respects absent or disabled submission inputs', () => {
  const original = jest.fn()
  const onSubmit = jest.fn()
  const view = mount(<Kui.Pressable fx="submit-to-spinner-to-check" onPress={original} />)
  const event = { nativeEvent: {} }
  act(() => view.press().props.onPress(event))
  expect(original).toHaveBeenCalledWith(event)
  expect(view.press().props.accessibilityState.busy).toBe(false)
  view.update(submit(onSubmit, true))
  act(() => view.press().props.onPress(event))
  expect(onSubmit).not.toHaveBeenCalled()
  view.update(<Kui fx="submit-to-spinner-to-check" inputs={{ form: { onSubmit } }} />)
  expect(view.reporter.warn).toHaveBeenCalledWith('"submit-to-spinner-to-check": no renderer for the "view" host')
})

it('diagnoses web submit triggers and simulated loading without replacing the promise lifecycle', async () => {
  const run = deferred()
  const onSubmit = jest.fn(() => run.promise)
  const view = mount(<Kui.Pressable fx="submit-to-spinner-to-check start:submit load:10ms"
    inputs={{ form: { onSubmit } }} />)
  expect(view.reporter.warn).toHaveBeenCalledWith(expect.stringContaining('start:submit'))
  expect(view.reporter.warn).toHaveBeenCalledWith(expect.stringContaining('load:'))
  act(() => view.press().props.onPress({}))
  act(() => { jest.advanceTimersByTime(1000) })
  expect(onSubmit).toHaveBeenCalledTimes(1)
  expect(view.press().props.accessibilityState.busy).toBe(true)
  await act(async () => { run.resolve() })
  expect(view.check()).toHaveLength(1)
})
