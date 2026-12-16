import { Fragment, useContext, useEffect } from 'react'
import type { ReactElement } from 'react'
import { StyleSheet, View } from 'react-native'
import type { LayoutRectangle } from 'react-native'
import * as reanimated from 'react-native-reanimated'
import { act, create } from 'react-test-renderer'
import type { ReactTestInstance, ReactTestRenderer } from 'react-test-renderer'
import * as worklets from 'react-native-worklets'
import { normalizeFx } from '../../src/shared/fx'
import { Kui, useKui } from '../../src/native/index'
import type { KuiController, KuiParts } from '../../src/native/index'
import { KuiPlayheadContext } from '../../src/native/context'
import { prepareDeclaration } from '../../src/native/compile/index'

const mockStyles: Array<() => unknown> = []
jest.mock('react-native-reanimated', () => {
  const actual = jest.requireActual('react-native-reanimated')
  const { useRef } = jest.requireActual('react')
  return {
    __esModule: true, ...actual,
    useAnimatedStyle: (updater: () => unknown) => {
      mockStyles.push(updater)
      return actual.useAnimatedStyle(updater)
    },
    useFrameCallback: () => useRef({ setActive() {} }).current,
  }
})

const frames = new Map<number, Parameters<typeof requestAnimationFrame>[0]>()
const { getAnimatedStyle } = reanimated as unknown as { getAnimatedStyle(node: object): Record<string, unknown> }
let frameId = 0
let tree: ReactTestRenderer | undefined
let head: KuiController
const retired = jest.fn()

beforeEach(() => {
  jest.spyOn(worklets, 'scheduleOnUI').mockImplementation((fn: (...args: unknown[]) => void, ...args: unknown[]) => fn(...args))
  jest.spyOn(worklets, 'scheduleOnRN').mockImplementation((fn: (...args: unknown[]) => void, ...args: unknown[]) => fn(...args))
  jest.spyOn(globalThis, 'requestAnimationFrame').mockImplementation((callback) => {
    frames.set(++frameId, callback)
    return frameId
  })
  jest.spyOn(globalThis, 'cancelAnimationFrame').mockImplementation((id) => { if (id != null) frames.delete(id) })
})

afterEach(() => {
  act(() => tree?.unmount())
  tree = undefined
  jest.restoreAllMocks()
  mockStyles.length = 0
  frames.clear()
  retired.mockClear()
})

function Probe() {
  head = useContext(KuiPlayheadContext)!
  return null
}

function Mark({ id }: Readonly<{ id: string }>) {
  useEffect(() => () => { retired(id) }, [id])
  return <View testID={id} />
}

function flush() {
  const queued = [...frames.values()]
  frames.clear()
  act(() => queued.forEach((fn) => fn(0)))
}

const box = (x: number, width: number, height: number, y = 0): LayoutRectangle => ({ x, y, width, height })
const event = (layout: LayoutRectangle) => ({ nativeEvent: { layout } })
const seek = (progress: number) => act(() => head.seek(progress))

function mount(initial: ReactElement) {
  const reporter = { warn: jest.fn() }
  const provided = (node: ReactElement) => <Kui.Provider reporter={reporter}>{node}</Kui.Provider>
  act(() => { tree = create(provided(initial)) })
  const host = (id: string, predicate: (p: ReactTestInstance['props']) => boolean) =>
    tree!.root.findAllByType(View).find((node) => predicate(node.props) && node.findAllByProps({ testID: id }).length > 0)
  const measure = (id: string) => host(id, (p) => typeof p.onLayout === 'function' && p.collapsable === false)!.props.onLayout
  return {
    host, measure, reporter,
    layout: (id: string, layout: LayoutRectangle) => act(() => measure(id)(event(layout))),
    update: (node: ReactElement) => act(() => tree!.update(provided(node))),
    unmount: () => {
      act(() => tree!.unmount())
      tree = undefined
    },
  }
}

const accordionParts = { content: <Mark id="content" /> }
const accordion = (open?: boolean) => (
  <Kui fx="accordion-height 400ms ease:linear" inputs={{ open }} parts={accordionParts}><Probe /></Kui>
)

it('rebases a reopening accordion at the displayed 60 points and follows its new natural height', () => {
  const view = mount(accordion(true))
  const clip = () => view.host('content', (p) => StyleSheet.flatten(p.style)?.overflow === 'hidden')!
  const height = () => getAnimatedStyle(clip()).height
  expect(height()).toBeUndefined()
  view.layout('content', box(0, 220, 120))
  flush()
  expect(height()).toBe(120)

  view.update(accordion(false))
  flush()
  expect(clip().props.accessibilityElementsHidden).toBe(true)
  expect(clip().props.pointerEvents).toBe('none')
  expect(height()).toBe(120)
  seek(0.5)
  expect(height()).toBe(60)
  view.layout('content', box(0, 220, 120))
  flush()
  expect(height()).toBe(60)
  act(() => { head.samples.value = [] })
  expect(height()).toBe(120)
  seek(0.75)
  seek(0.5)
  view.update(accordion(true))
  flush()
  expect(height()).toBe(60)
  seek(0.5)
  expect(height()).toBe(90)
  seek(1)
  expect(height()).toBe(120)

  view.layout('content', box(0, 220, 180))
  flush()
  expect(height()).toBe(120)
  seek(0.5)
  expect(height()).toBe(150)
  seek(1)
  expect(height()).toBe(180)
  expect(clip().props.accessibilityElementsHidden).toBe(false)
  expect(retired).not.toHaveBeenCalled()
  expect(view.reporter.warn).not.toHaveBeenCalled()
})

it('[preset accordion-height] clips width when declared and leaves playback to an attached controller', () => {
  function Controlled({ open }: Readonly<{ open?: boolean }>) {
    const motion = useKui([{ effect: 'accordion-height', axis: 'width', duration: 400, ease: 'linear' }])
    return <Kui motion={motion} inputs={{ open }} parts={accordionParts}><Probe /></Kui>
  }
  const view = mount(<Controlled />)
  const clip = () => view.host('content', (p) => StyleSheet.flatten(p.style)?.overflow === 'hidden')!
  expect(getAnimatedStyle(clip()).width).toBe(0)
  view.layout('content', box(0, 100, 60))
  flush()
  view.update(<Controlled open />)
  flush()
  expect(StyleSheet.flatten(clip().props.style).flexDirection).toBe('row')
  expect(head.state.value).toBe('idle')
  seek(0.5)
  expect(getAnimatedStyle(clip()).width).toBe(50)
  expect(getAnimatedStyle(clip()).height).toBeUndefined()
})

const indicatorParts = { indicator: <Mark id="indicator" /> }
const onTabLayout = jest.fn()
const tabs = (activeKey?: string, includeB = true) => (
  <Kui data-kui="tab-indicator-slide 400ms ease:linear" inputs={{ activeKey }} parts={indicatorParts}>
    <Probe />
    <Fragment key="extra"><View /></Fragment>
    <View key="a" testID="a" collapsable={false} onLayout={onTabLayout} />
    {includeB && <View key="b" testID="b" collapsable={false} />}
  </Kui>
)

it('slides one indicator from x=10 to x=70 and follows a resized tab without remounting it', () => {
  const view = mount(tabs('a'))
  const indicator = () => view.host('indicator', (p) => p.pointerEvents === 'none')!
  expect(indicator()).toBeUndefined()
  view.layout('a', box(10, 40, 30))
  view.layout('b', box(70, 60, 30))
  expect(onTabLayout).toHaveBeenLastCalledWith(event(box(10, 40, 30)))
  flush()
  expect(getAnimatedStyle(indicator())).toMatchObject({ width: 40, transform: [{ translateX: 10 }] })
  view.update(tabs('b'))
  flush()
  expect(getAnimatedStyle(indicator())).toMatchObject({ width: 40, transform: [{ translateX: 10 }] })
  seek(0.5)
  expect(getAnimatedStyle(indicator())).toMatchObject({ width: 50, transform: [{ translateX: 40 }] })
  seek(1)
  expect(getAnimatedStyle(indicator())).toMatchObject({ width: 60, transform: [{ translateX: 70 }] })
  view.layout('b', box(80, 90, 30))
  flush()
  seek(1)
  expect(getAnimatedStyle(indicator())).toMatchObject({ width: 90, transform: [{ translateX: 80 }] })
  expect(retired).not.toHaveBeenCalled()
})

it('clears an absent or collapsed tab and ignores stale layout events and queued frames', () => {
  const view = mount(tabs())
  const indicator = () => view.host('indicator', (p) => p.pointerEvents === 'none')
  flush()
  expect(indicator()).toBeUndefined()
  view.update(tabs('b'))
  view.layout('b', box(70, 0, 30))
  flush()
  expect(indicator()).toBeUndefined()
  view.layout('b', box(70, 60, 30))
  flush()
  expect(indicator()).toBeDefined()

  const stale = view.measure('b')
  view.update(tabs('b', false))
  act(() => stale(event(box(700, 60, 30))))
  flush()
  expect(indicator()).toBeUndefined()
  expect(retired.mock.calls).toEqual([['indicator']])

  const afterUnmount = view.measure('a')
  act(() => afterUnmount(event(box(10, 30, 30))))
  const queued = [...frames.values()]
  expect(queued).toHaveLength(1)
  view.unmount()
  act(() => {
    queued[0]!(0)
    afterUnmount(event(box(900, 30, 30)))
  })
  expect(frames.size).toBe(0)
})

const expandParts = { anchor: <Mark id="anchor" />, destination: <Mark id="destination" /> }
const expand = (open: boolean, parts: KuiParts = expandParts, extra = '') => (
  <Kui fx={`expand-to-modal 500ms ease:linear ${extra}`} inputs={{ open }} parts={parts}><Probe /></Kui>
)
const transform = (x: number, y: number, sx: number, sy: number) =>
  [{ translateX: x }, { translateY: y }, { scaleX: sx }, { scaleY: sy }]

it('expands the live overlay from the measured anchor and reverses from the displayed box', () => {
  const view = mount(expand(false))
  const overlay = () => view.host('destination', (p) => p.accessibilityViewIsModal !== undefined)!
  const paint = () => getAnimatedStyle(overlay())
  expect(paint().opacity).toBe(0)
  view.layout('anchor', box(10, 80, 40, 40))
  view.layout('destination', box(0, 240, 160))
  flush()
  expect(paint().opacity).toBe(0)
  view.update(expand(true))
  flush()
  expect(overlay().props.accessibilityViewIsModal).toBe(true)
  expect(view.host('anchor', (p) => StyleSheet.flatten(p.style)?.minHeight === 160)).toBeDefined()
  expect(paint()).toMatchObject({ opacity: 1, transform: transform(10, 40, 1 / 3, 0.25) })
  seek(0.5)
  expect(paint().transform).toEqual(transform(5, 20, 2 / 3, 0.625))
  view.update(expand(false))
  flush()
  expect(overlay().props.pointerEvents).toBe('none')
  expect(paint().transform).toEqual(transform(5, 20, 2 / 3, 0.625))
  seek(1)
  expect(paint().opacity).toBe(0)
  expect(retired).not.toHaveBeenCalled()
})

it('[preset expand-to-modal] supports translation-only expansion and clears the overlay when its anchor disappears', () => {
  const view = mount(expand(false, expandParts, 'scale:false'))
  const overlay = () => view.host('destination', (p) => p.accessibilityViewIsModal !== undefined)
  view.layout('destination', box(0, 200, 120))
  view.layout('anchor', box(10, 20, 0, 24))
  flush()
  expect(getAnimatedStyle(overlay()!).opacity).toBe(0)
  view.layout('anchor', box(10, 20, 20, 24))
  flush()
  view.update(expand(true, expandParts, 'scale:false'))
  flush()
  expect(getAnimatedStyle(overlay()!).transform).toEqual(transform(10, 24, 1, 1))
  seek(1)

  view.layout('anchor', box(10, 0, 20, 24))
  flush()
  expect(getAnimatedStyle(overlay()!).opacity).toBe(0)
  expect(overlay()!.props.accessibilityViewIsModal).toBe(false)
  const stale = view.measure('anchor')
  view.update(expand(true, { destination: expandParts.destination }, 'scale:false'))
  act(() => stale(event(box(90, 20, 20, 80))))
  flush()
  expect(overlay()).toBeUndefined()
  expect(view.reporter.warn).toHaveBeenCalledWith('"expand-to-modal": missing required parts: "anchor"')
})

it('binds the web timings and rejects missing parts, non-view hosts and DOM selectors', () => {
  const bind = (fx: string, parts?: KuiParts, kind: 'view' | 'text' = 'view') =>
    prepareDeclaration(normalizeFx(fx)).bind({ kind, parts, styleFunction: false })
  expect(bind('accordion-height', accordionParts).steps[0]).toMatchObject({
    renderer: 'accordion', durationMs: 400, channels: ['overflow', 'height'],
  })
  expect(bind('expand-to-modal', expandParts).steps[0]).toMatchObject({
    renderer: 'expand', durationMs: 500, channels: ['translate', 'scale'],
  })
  expect(bind('tab-indicator-slide', indicatorParts).steps[0]).toMatchObject({
    renderer: 'indicator', durationMs: 300, channels: ['translate', 'width'],
  })
  expect(bind('accordion-height').diagnostics).toContain('"accordion-height": missing required parts: "content"')
  expect(bind('tab-indicator-slide').diagnostics).toContain('"tab-indicator-slide": missing required parts: "indicator"')
  expect(bind('tab-indicator-slide', indicatorParts, 'text').diagnostics).toContain('"tab-indicator-slide": no renderer for the "text" host')
  expect(bind('accordion-height timeline:scroll', accordionParts).diagnostics).toContain('"accordion-height": timeline:scroll has no native driver')
  expect(bind('accordion-height attribute:data-state', accordionParts).diagnostics).toContain('"accordion-height": use inputs.open instead of attribute:')
  for (const option of ['attribute:data-state', 'nested:true', 'leave:fade']) {
    expect(bind(`expand-to-modal ${option}`, expandParts).steps[0]?.support).toBe('unsupported')
  }
  for (const option of ['follow:#tab', 'attribute:data-active']) {
    expect(bind(`tab-indicator-slide ${option}`, indicatorParts).steps[0]?.support).toBe('unsupported')
  }
})

it('Babel workletizes each measured renderer and its interpolation closure', () => {
  mount(<>{accordion()} {tabs()} {expand(false)}</>)
  const styles = mockStyles.filter((fn) => fn.name.startsWith('sizeTsx')) as Array<
    (() => unknown) & { __closure: readonly unknown[] }
  >
  expect(new Set(styles.map((fn) => fn.name)).size).toBe(3)
  for (const worklet of styles) {
    expect(worklet).toHaveProperty('__workletHash', expect.any(Number))
    const helpers = worklet.__closure.filter((value): value is { name: string } =>
      typeof value === 'function' && !value.name.startsWith('cov_'))
    expect(helpers).toHaveLength(2)
    expect(helpers.map((fn) => fn.name)).toEqual(expect.arrayContaining(['between', 'progressAt']))
    for (const helper of helpers) expect(helper).toHaveProperty('__workletHash', expect.any(Number))
  }
})

it('[preset tab-indicator-slide] measures original keyed tabs with cols:auto and follows a selection from x=10 to x=70', () => {
  const scene = (activeKey: string, includeB = true) => (
    <Kui fx="tab-indicator-slide 400ms linear cascade:65ms cols:auto" inputs={{ activeKey }} parts={indicatorParts}>
      <Probe />
      <Kui key="a" testID="a" fx="fade-in" />
      {includeB && <View key="b" testID="b" collapsable={false} />}
    </Kui>
  )
  const view = mount(scene('a'))
  const indicator = () => view.host('indicator', (p) => p.pointerEvents === 'none')
  view.layout('a', box(10, 40, 30))
  view.layout('b', box(70, 60, 30))
  flush()
  expect(indicator()).toBeDefined()
  expect(getAnimatedStyle(indicator()!).transform).toEqual([{ translateX: 10 }])
  view.update(scene('b'))
  flush()
  seek(1)
  expect(getAnimatedStyle(indicator()!)).toMatchObject({ width: 60, transform: [{ translateX: 70 }] })
  view.update(scene('b', false))
  flush()
  expect(indicator()).toBeUndefined()
})

it('keeps measured accordion content alongside a ranked sibling group', () => {
  const view = mount(<Kui fx="accordion-height 400ms linear cascade:65ms cols:auto" inputs={{ open: true }} parts={accordionParts}>
    <Kui key="item" testID="item" fx="fade-in" />
  </Kui>)
  view.layout('item', box(0, 100, 40))
  view.layout('content', box(0, 120, 80))
  flush()
  const clip = view.host('content', (p) => StyleSheet.flatten(p.style)?.overflow === 'hidden')!
  expect(getAnimatedStyle(clip).height).toBe(80)
})
