import { useContext, useLayoutEffect } from 'react'
import type { ReactElement } from 'react'
import { ScrollView, View } from 'react-native'
import { act, create } from 'react-test-renderer'
import type { ReactTestRenderer } from 'react-test-renderer'
import * as worklets from 'react-native-worklets'
import { Kui, useKui } from '../../src/native/index'
import type { Fx, KuiController } from '../../src/native/index'
import { KuiCompiledContext, KuiPlayheadContext } from '../../src/native/context'
import type { CompiledDeclaration } from '../../src/native/compile/index'
import { attachmentProblem } from '../../src/native/renderers'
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

function mount(element: ReactElement) {
  let tree!: ReactTestRenderer
  act(() => { tree = create(element) })
  trees.push(tree)
  return tree
}

function controlled(fx: Fx, attached = true) {
  let controller!: KuiController
  const reporter = { warn: jest.fn() }
  const Fixture = ({ show }: { show: boolean }) => {
    const motion = useKui(fx)
    useLayoutEffect(() => { controller = motion }, [motion])
    return show ? <Kui testID="paint" motion={motion} parts={{}} /> : null
  }
  const scene = (show: boolean) => <Kui.Provider reporter={reporter}><Fixture show={show} /></Kui.Provider>
  const tree = mount(scene(attached))
  return {
    reporter,
    controller: () => controller,
    show: () => act(() => tree.update(scene(true))),
    seek: (progress: number) => act(() => controller.seek(progress)),
    painted: () => tree.root.findAllByType(View).find((node) => node.props.testID === 'paint')!,
  }
}

const midpoint = { opacity: 0.5, transform: [{ translateX: 0 }, { translateY: 12 }] }

it('paints the same literal midpoint for string, object and array declarations', () => {
  const step = { effect: 'fade-up', duration: 400, ease: 'linear' } as const
  const spellings: Fx[] = ['fade-up 400ms ease:linear', step, [step]]
  for (const fx of spellings) {
    const view = controlled(fx)
    view.seek(0.5)
    expect(view.painted()).toHaveAnimatedStyle(midpoint)
    expect(view.reporter.warn).not.toHaveBeenCalled()
  }
})

it('warns once for a malformed value and paints with the schema fallback', () => {
  const view = controlled({ effect: 'fade-up', duration: 400, ease: 'linear', distance: 'invalid' })
  view.show()
  view.seek(0.5)
  expect(view.painted()).toHaveAnimatedStyle(midpoint)
  expect(view.reporter.warn.mock.calls).toEqual([
    ['"fade-up": parameter "distance": not a valid length — got "invalid", using default "24px"'],
  ])
})

it('reports a trackless step on attachment and paints the next step at its authored time', () => {
  const view = controlled('reveal 100ms, fade-up 400ms ease:linear at:after', false)
  expect(view.reporter.warn).not.toHaveBeenCalled()
  view.show()
  view.show()
  view.seek(0.6)
  expect(view.controller().elapsed.value).toBe(300)
  expect(view.painted()).toHaveAnimatedStyle(midpoint)
  expect(view.controller().declaration?.compiled.steps[1]?.target).toBeNull()
  expect(view.reporter.warn.mock.calls).toEqual([['"reveal": unsupported on native (no renderer)']])
})

it('reports only the composition refusal for a dropped step and paints the surviving step', () => {
  const view = controlled('fade-up 400ms ease:linear, slide-up 800ms distance:invalid ease:bounce at:with')
  view.seek(0.5)
  expect(view.painted()).toHaveAnimatedStyle(midpoint)
  expect(view.reporter.warn.mock.calls).toEqual([[
    'cannot compose: "fade-up" and "slide-up" both animate opacity; "fade-up" and "slide-up" both animate translate. ' +
      'Dropped "slide-up" — only "fade-up" will run. Apply them to nested elements, or register a combined effect.',
  ]])
})

it('checks the host and each named node a renderer requires', () => {
  const requirements = { hosts: ['view'] as const, parts: ['face', 'back'] }
  const host = { kind: 'view' as const, styleFunction: false }
  expect(attachmentProblem(requirements, { ...host, kind: 'text', parts: {} })).toBe('no renderer for the "text" host')
  expect(attachmentProblem(requirements, { ...host, parts: undefined })).toBe('missing required parts: "face", "back"')
  expect(attachmentProblem(requirements, { ...host, parts: { face: <View />, back: null } })).toBe('missing required parts: "back"')
  expect(attachmentProblem(requirements, { ...host, parts: { face: <View />, back: <View /> } })).toBeUndefined()
})

it('keeps the authored opacity when the only step cannot paint, even with reduced-motion crossfade', () => {
  answerOs(true)
  const reporter = { warn: jest.fn() }
  const tree = mount(
    <Kui.Provider reporter={reporter}>
      <Kui testID="paint" fx="reveal 400ms rm:crossfade" style={{ opacity: 0.7 }} />
    </Kui.Provider>,
  )
  const host = tree.root.findAllByType(View).find((node) => node.props.testID === 'paint')!
  expect(host).toHaveAnimatedStyle({ opacity: 0.7 })
  expect(reporter.warn.mock.calls).toEqual([['"reveal": unsupported on native (no renderer)']])
})

it.each([false, true])('plays the 400 ms tween on a ScrollView after refusing drag-x (controlled: %s)', (controlled) => {
  const reporter = { warn: jest.fn() }
  let plan: CompiledDeclaration | undefined
  let controller: KuiController
  function Probe() {
    plan = useContext(KuiCompiledContext)
    controller = useContext(KuiPlayheadContext)!
    return null
  }
  const fx = 'drag-x, tween x:60px 400ms linear'
  function Scene() {
    const motion = useKui(fx)
    return (
      <Kui.ScrollView testID="scroll" {...(controlled ? { motion } : { fx })}>
        <Probe />
      </Kui.ScrollView>
    )
  }
  const tree = mount(<Kui.Provider reporter={reporter}><Scene /></Kui.Provider>)
  act(() => controller.seek(0.5))
  expect(plan!.steps.map(({ index, startMs, support }) => [index, startMs, support])).toEqual([
    [0, 0, 'unsupported'], [1, 0, 'supported'],
  ])
  expect(plan).toMatchObject({ spanMs: 400, reducedMotion: 'shorten' })
  expect(controller!.elapsed.value).toBe(200)
  expect(tree.root.findByType(ScrollView)).toHaveAnimatedStyle({ transform: [{ translateX: 30 }] })
  expect(reporter.warn.mock.calls).toEqual([['"drag-x": no renderer for the "scroll" host']])
})

it('seeks and completes a 200 ms fade while keeping the 650 ms hold threshold', () => {
  const view = controlled('fade-up 200ms linear, long-press 650ms')
  view.seek(0.5)
  expect(view.controller().elapsed.value).toBe(100)
  expect(view.painted()).toHaveAnimatedStyle(midpoint)
  const controller = view.controller()
  expect(controller.declaration!.compiled.steps[1]!.durationMs).toBe(650)
  const complete = jest.fn()
  controller.onComplete(complete)
  act(() => controller.play())
  act(() => {
    for (const frame of mockFrames) if (frame.active) frame.read({ timeSincePreviousFrame: 100 })
  })
  expect([controller.state.value, controller.elapsed.value]).toEqual(['finished', 200])
  expect(complete).toHaveBeenCalledTimes(1)
})
