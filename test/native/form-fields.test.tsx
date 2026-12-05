import { useContext, useState } from 'react'
import type { ReactElement } from 'react'
import { I18nManager, Switch, Text, TextInput, View } from 'react-native'
import { Path } from 'react-native-svg'
import { act, create } from 'react-test-renderer'
import type { ReactTestRenderer } from 'react-test-renderer'
import * as worklets from 'react-native-worklets'
import { Kui, useKui } from '../../src/native/index'
import type { FormInputs, KuiController, KuiProps } from '../../src/native/index'
import { KuiPlayheadContext } from '../../src/native/context'
import { fieldAmount } from '../../src/native/forms/fields'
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

const trees: ReactTestRenderer[] = []
beforeEach(() => {
  mockFrames.clear()
  jest.spyOn(worklets, 'scheduleOnUI').mockImplementation((fn: (...args: unknown[]) => void, ...args: unknown[]) => fn(...args))
  jest.spyOn(worklets, 'scheduleOnRN').mockImplementation((fn: (...args: unknown[]) => void, ...args: unknown[]) => fn(...args))
})
afterEach(() => {
  act(() => trees.splice(0).forEach((tree) => tree.unmount()))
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
  trees.push(tree)
  const views = () => tree.root.findAllByType(View)
  const part = (id: string) => views().find(({ props }) => props.children?.props?.testID === id)!
  return {
    tree, views, part, reporter,
    update: (child: ReactElement) => act(() => tree.update(scene(child))),
    style: (id: string) => part(id).props.jestAnimatedStyle.value,
    stroke: () => tree.root.findByType(Path).props.jestAnimatedProps.value.strokeDashoffset,
  }
}

const marker = (id: string) => <Text testID={id}>{id}</Text>
const label = marker('label')
const fieldParts = { label, underline: marker('underline'), ring: marker('ring') }

it('[preset label-float,input-underline-grow,focus-ring-grow] floats an empty focused input and keeps a filled label floating after blur', () => {
  const fx = 'label-float, input-underline-grow ease:linear at:with, focus-ring-grow 220ms linear at:with'
  function Field() {
    const [value, setValue] = useState('')
    const [focused, setFocused] = useState(false)
    return (
      <Kui fx={fx} inputs={{ form: { value, focused } }} parts={fieldParts}>
        <TextInput value={value} onChangeText={setValue} accessibilityLabel="Email"
          onFocus={() => setFocused(true)} onBlur={() => setFocused(false)} />
      </Kui>
    )
  }
  const view = mount(<Field />)
  const input = view.tree.root.findByType(TextInput)
  expect(view.style('label').transform).toEqual([{ translateY: -0 }, { scale: 1 }])
  act(() => input.props.onFocus())
  advance(110)
  expect(view.style('underline').transform).toEqual([{ scaleX: 0.5 }])
  expect(view.style('ring').borderWidth).toBe(2.5)
  advance(110)
  const floated = [{ translateY: -21.6 }, { scale: expect.closeTo(0.82) }]
  expect(view.style('label').transform).toEqual(floated)
  expect(view.style('ring').borderWidth).toBe(5)
  act(() => input.props.onChangeText('hello'))
  act(() => input.props.onBlur())
  advance(220)
  expect(view.style('label').transform).toEqual(floated)
  expect(view.style('underline').transform).toEqual([{ scaleX: 0 }])
  expect(view.style('ring').borderWidth).toBe(0)
  act(() => input.props.onChangeText(''))
  advance(220)
  expect(view.style('label').transform).toEqual([{ translateY: -0 }, { scale: 1 }])
  expect(view.part('label').props).toMatchObject({
    pointerEvents: 'none', accessible: false, accessibilityElementsHidden: true, importantForAccessibility: 'no-hide-descendants',
  })
  expect(view.tree.root.findByType(TextInput)).toBe(input)
  expect(view.reporter.warn).not.toHaveBeenCalled()
})

it('reverses a half-floated label smoothly when focus is lost before the animation completes', () => {
  const field = (focused: boolean) => <Kui testID="field" fx="fade-in 1000ms linear, label-float 200ms linear at:with"
    inputs={{ form: { focused, invalid: true } }} parts={{ label }} />
  const view = mount(field(false))
  const opacity = () => view.views().find(({ props }) => props.testID === 'field')?.props.jestAnimatedStyle.value.opacity
  advance(1000)
  expect(opacity()).toBe(1)
  view.update(field(true))
  expect(opacity()).toBe(1)
  advance(100)
  expect(view.style('label').transform[0].translateY).toBeCloseTo(-10.8)
  view.update(field(false))
  expect(view.style('label').transform[0].translateY).toBeCloseTo(-10.8)
  advance(100)
  expect(view.style('label').transform[0].translateY).toBeCloseTo(-5.4)
  expect(opacity()).toBe(1)
  advance(100)
  expect(view.style('label').transform[0].translateY).toBe(-0)
})

it('[preset range-fill] uses the shared range bounds, clamps ends and reuses the attached control', () => {
  const field = (range?: FormInputs['range']) => (
    <Kui fx="range-fill 100ms linear" testID="range" accessible accessibilityRole="adjustable"
      accessibilityValue={range && { min: range.min, max: range.max, now: range.value }}
      inputs={{ form: { range } }} parts={{ fill: marker('fill') }} />
  )
  const view = mount(field({ value: 75, min: 50, max: 100 }))
  expect(view.style('fill').width).toBe('50%')
  expect(view.views().find(({ props }) => props.testID === 'range')?.props.accessibilityValue).toEqual({ min: 50, max: 100, now: 75 })
  view.update(field({ value: 200, min: 50, max: 100 }))
  advance(50)
  expect(view.style('fill').width).toBe('75%')
  advance(50)
  expect(view.style('fill').width).toBe('100%')
  for (const range of [{ value: 75, min: 100, max: 100 }, { value: Infinity, min: 50, max: 100 }, undefined]) {
    view.update(field(range))
    advance(100)
    expect(view.style('fill').width).toBe('0%')
  }
})

it('[preset toggle-morph] animates the toggle geometry and keeps the Switch as the only checked control', () => {
  const onValueChange = jest.fn()
  const field = (checked: boolean) => (
    <Kui fx="toggle-morph scale:2 200ms linear" inputs={{ form: { checked } }} parts={{ thumb: marker('thumb') }}>
      <Switch accessibilityLabel="Notifications" accessibilityState={{ checked }} value={checked} onValueChange={onValueChange} />
    </Kui>
  )
  const view = mount(field(false))
  const control = view.tree.root.findByType(Switch)
  act(() => control.props.onValueChange(true))
  expect(onValueChange).toHaveBeenCalledWith(true)
  expect(control.props.value).toBe(false)
  view.update(field(true))
  advance(100)
  expect(view.style('thumb').transform).toEqual([{ translateX: 18 }])
  expect(view.views().filter(({ props }) => props.accessibilityState?.checked !== undefined)).toHaveLength(0)
  expect(view.tree.root.findAllByType(Switch)).toHaveLength(1)
  expect(control.props.accessibilityState).toEqual({ checked: true })
  advance(100)
  expect(view.style('thumb').transform).toEqual([{ translateX: 36 }])
  const track = view.views().find(({ props }) => props.accessibilityElementsHidden)!
  expect(track.props.jestAnimatedStyle.value.backgroundColor).toBe('rgba(210, 105, 30, 1)')
})

it('[preset checkbox-draw,radio-fill] calls the radio app handler without changing its checked value and draws an app-controlled checkbox', () => {
  const onPress = jest.fn()
  const controls = (checked: boolean) => (
    <>
      <Kui.Pressable fx="radio-fill scale:2" accessibilityRole="radio" accessibilityState={{ checked }} onPress={onPress}
        inputs={{ form: { checked } }} parts={{ dot: marker('dot') }}>
        {({ pressed }) => <Text>{pressed ? 'Selecting' : 'Express'}</Text>}
      </Kui.Pressable>
      <Kui.Pressable fx="checkbox-draw 200ms linear" accessibilityRole="checkbox" accessibilityState={{ checked }} inputs={{ form: { checked } }}>
        <Text>Order updates</Text>
      </Kui.Pressable>
    </>
  )
  const view = mount(controls(false))
  const radio = view.tree.root.findAll(({ props, type }) =>
    type !== Kui.Pressable && props.accessibilityRole === 'radio' && typeof props.onPressIn === 'function')[0]!
  expect(view.stroke()).toBe(24)
  act(() => radio.props.onPress({}))
  expect(onPress).toHaveBeenCalledTimes(1)
  expect(radio.props.accessibilityState).toEqual({ checked: false })
  expect(view.style('dot').transform).toEqual([{ scale: 0 }])
  view.update(controls(true))
  advance(100)
  expect(view.stroke()).toBe(12)
  advance(120)
  expect(view.style('dot').transform).toEqual([{ scale: 1 }])
  expect(view.stroke()).toBe(0)
  expect(view.views().filter(({ props }) => props.accessibilityRole === 'checkbox').map(({ props }) => props.accessibilityState))
    .toEqual([{ checked: true }])
})

it('[preset validate-shake,validate-check] shakes the input on invalid and draws the shared check track on valid', () => {
  const field = (invalid?: boolean) => (
    <Kui fx="validate-shake 100ms linear, validate-check 100ms linear at:with" testID="validation"
      inputs={{ form: { invalid } }}><TextInput /></Kui>
  )
  const view = mount(field())
  const host = () => view.views().find(({ props }) => props.testID === 'validation')!
  expect(view.stroke()).toBe(24)
  view.update(field(true))
  advance(40)
  expect(host().props.jestAnimatedStyle.value.transform[0].translateX).toBeCloseTo(4)
  expect(view.stroke()).toBe(24)
  view.update(field(false))
  advance(50)
  expect(host().props.jestAnimatedStyle.value.transform).toEqual([{ translateX: 0 }, { translateY: 0 }])
  expect(view.stroke()).toBe(12)
  advance(50)
  expect(view.stroke()).toBe(0)
})

it('uses the same controller timeline for named parts, honours delay, and accepts a flat declaration', () => {
  let controller!: KuiController
  function Fixture({ focused }: Readonly<{ focused: boolean }>) {
    controller = useKui([{ effect: 'label-float', duration: 200, delay: 100, ease: 'linear' }])
    return <Kui motion={controller} inputs={{ form: { focused } }} parts={{ label }} />
  }
  const view = mount(<Fixture focused />)
  act(() => controller.seek(1 / 3))
  expect(view.style('label').transform[0].translateY).toBe(-0)
  act(() => controller.seek(2 / 3))
  expect(view.style('label').transform[0].translateY).toBeCloseTo(-10.8)
  view.update(<Fixture focused={false} />)
  expect(view.style('label').transform[0].translateY).toBe(-0)
  expect(controller.elapsed.value).toBe(200)
  expect(view.reporter.warn).not.toHaveBeenCalled()
})

it('settles state updates with reduced motion and follows the inline direction', () => {
  answerOs(true)
  jest.spyOn(I18nManager, 'getConstants').mockReturnValue({ isRTL: true, doLeftAndRightSwapInRTL: true })
  const field = (checked: boolean) => (
    <Kui fx="toggle-morph" inputs={{ form: { checked } }} parts={{ thumb: marker('thumb') }} />
  )
  const view = mount(field(false))
  view.update(field(true))
  expect(view.style('thumb').transform).toEqual([{ translateX: -18 }])
  view.update(field(false))
  expect(view.style('thumb').transform).toEqual([{ translateX: -0 }])
  expect([...mockFrames].some((frame) => frame.active)).toBe(false)
  expect(typeof (fieldAmount as unknown as { __workletHash: unknown }).__workletHash).toBe('number')
})

it('anchors the focused label and underline to the right in RTL and rests with omitted inputs', () => {
  jest.spyOn(I18nManager, 'getConstants').mockReturnValue({ isRTL: true, doLeftAndRightSwapInRTL: true })
  const fx = 'label-float, input-underline-grow at:with'
  const view = mount(<Kui fx={fx} parts={fieldParts} />)
  expect(view.style('label')).toMatchObject({ transformOrigin: 'right center', transform: [{ translateY: -0 }, { scale: 1 }] })
  expect(view.style('underline')).toMatchObject({ transformOrigin: 'right center', transform: [{ scaleX: 0 }] })
  view.update(<Kui fx={fx} parts={fieldParts} inputs={{ form: { focused: true } }} />)
  advance(220)
  expect(view.style('underline')).toMatchObject({ transformOrigin: 'right center', transform: [{ scaleX: 1 }] })
})

it('keeps a held part at its starting position until the playhead supplies a sample', () => {
  expect(fieldAmount({ index: 1, from: 25, to: 75 }, [{ state: 'active', progress: 0.5 }])).toBe(25)
})

it('preserves the input when a required part is added or removed and reports unsupported attachments', () => {
  let clock!: KuiController
  function Probe() {
    clock = useContext(KuiPlayheadContext)!
    return <TextInput />
  }
  const field = (show: boolean) => (
    <Kui fx="input-underline-grow, label-float at:with" inputs={{ form: { focused: true } }}
      parts={show ? { ...fieldParts } : { underline: fieldParts.underline }}><Probe /></Kui>
  )
  const view = mount(field(false))
  const input = view.tree.root.findByType(TextInput)
  expect(view.reporter.warn).toHaveBeenCalledWith('"label-float": missing required parts: "label"')
  view.update(field(true))
  expect(view.style('label').transform[0].translateY).toBeCloseTo(-21.6)
  expect(view.tree.root.findByType(TextInput)).toBe(input)
  view.update(field(false))
  expect(view.tree.root.findByType(TextInput)).toBe(input)
  expect(clock.declaration?.compiled.steps.map((step) => step.durationMs)).toEqual([220, 180])
  view.update(<><Kui.Text fx="radio-fill" /><Kui fx="range-fill timeline:scroll" /></>)
  expect(view.reporter.warn).toHaveBeenCalledWith('"radio-fill": no renderer for the "text" host')
  expect(view.reporter.warn).toHaveBeenCalledWith('"range-fill": timeline:scroll has no native driver')
})

it('uses data-kui when both declarations are supplied', () => {
  const props: KuiProps = { fx: 'range-fill', 'data-kui': 'label-float', inputs: { form: { value: 'Email' } }, parts: { label } }
  const view = mount(<Kui {...props} />)
  expect(view.style('label').transform[0].translateY).toBeCloseTo(-21.6)
  expect(view.reporter.warn).toHaveBeenCalledWith('both `fx` and `data-kui` are set: `data-kui` wins')
})

it('keeps a repeating invalid shake isolated and uses the default ease when a field easing is unsupported', () => {
  const scene = (focused: boolean) => <Kui testID="field"
    fx="fade-in 1000ms linear, validate-shake 100ms linear repeat:infinite at:with, label-float 200ms ease:bounce at:with"
    inputs={{ form: { focused, invalid: focused } }} parts={{ label }} />
  const view = mount(scene(false))
  const host = () => view.views().find(({ props }) => props.testID === 'field')?.props.jestAnimatedStyle.value
  advance(1000)
  view.update(scene(true))
  advance(100)
  // Unrecognized easing falls back to ease-out cubic, so 1 − (1 − 0.5)^3 = 0.875.
  expect(view.style('label').transform[0].translateY).toBeCloseTo(-18.9)
  expect(host().opacity).toBe(1)
  expect(view.reporter.warn).toHaveBeenCalledWith(expect.stringContaining('easing "bounce"'))
  advance(40)
  expect(host().transform[0].translateX).toBeCloseTo(4)
})
