import { Fragment, useContext, useEffect } from 'react'
import type { ReactElement } from 'react'
import { StyleSheet, View } from 'react-native'
import type { LayoutRectangle } from 'react-native'
import * as reanimated from 'react-native-reanimated'
import type { LayoutAnimationFunction } from 'react-native-reanimated'
import { act, create } from 'react-test-renderer'
import type { ReactTestRenderer } from 'react-test-renderer'
import * as worklets from 'react-native-worklets'
import { normalizeFx } from '../../src/shared/fx'
import { Kui, useKui } from '../../src/native/index'
import type { KuiController, KuiProps } from '../../src/native/index'
import { prepareDeclaration } from '../../src/native/compile/index'
import { KuiPlayheadContext } from '../../src/native/context'

const mockFrames: Array<(frame: { timeSincePreviousFrame: number }) => void> = []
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
    useFrameCallback: (frame: typeof mockFrames[number]) => {
      const slot = useRef(mockFrames.length).current
      mockFrames[slot] = frame
      return useRef({ setActive() {} }).current
    },
  }
})

const trees: ReactTestRenderer[] = []
const frames = new Map<number, Parameters<typeof requestAnimationFrame>[0]>()
const heads = new Map<string, KuiController>()
const unmounted = jest.fn()
let frameId = 0
const { getAnimatedStyle } = reanimated as unknown as { getAnimatedStyle(node: object): Record<string, unknown> }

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
  act(() => trees.splice(0).forEach((tree) => tree.unmount()))
  jest.restoreAllMocks()
  frames.clear()
  heads.clear()
  mockFrames.length = 0
  mockStyles.length = 0
  unmounted.mockClear()
})

function Probe({ id }: Readonly<{ id: string }>) {
  heads.set(id, useContext(KuiPlayheadContext)!)
  useEffect(() => () => { unmounted(id) }, [id])
  return null
}

const box = (x: number, y = 0, width = 100, height = 40): LayoutRectangle => ({ x, y, width, height })
const tile = (id: string) => <View key={id} testID={id} style={{ width: 100, height: 40 }}><Probe id={id} /></View>
const gridTile = (id: string) => <Kui key={id} testID={id} fx="fade-in 200ms"><Probe id={id} /></Kui>
const row = (ids: string[], fx: KuiProps['fx'] = 'flip-reorder 400ms ease:linear') => <Kui fx={fx}>{ids.map(tile)}</Kui>
const inverse = (x: number, y = 0, sx = 1, sy = 1) => [{ translateX: x }, { translateY: y }, { scaleX: sx }, { scaleY: sy }]

function flush() {
  const queued = [...frames.values()]
  frames.clear()
  act(() => queued.forEach((callback) => callback(0)))
}

function mount(node: ReactElement) {
  let tree!: ReactTestRenderer
  const reporter = { warn: jest.fn() }
  const provided = (child: ReactElement) => <Kui.Provider reporter={reporter}>{child}</Kui.Provider>
  act(() => { tree = create(provided(node)) })
  trees.push(tree)
  const cell = (id: string) => tree.root.findAllByType(View).find((view) =>
    view.props.accessibilityElementsHidden !== undefined && view.findAllByProps({ testID: id }).length > 0)!
  const layout = (id: string, layout: LayoutRectangle) => act(() => cell(id).props.onLayout({ nativeEvent: { layout } }))
  const update = (child: ReactElement) => act(() => tree.update(provided(child)))
  return { tree, cell, layout, update, reporter, paint: (id: string) => getAnimatedStyle(cell(id)) }
}

it.each(['flip-reorder', 'flip-sort', 'flip-shuffle'])('[preset %s] inverts keyed layout and rebases a reorder from x=60', (name) => {
  const tiles = (ids: string[]) => row(ids, `${name} 400ms ease:linear`)
  const view = mount(tiles(['a', 'b']))
  view.layout('a', box(10))
  view.layout('b', box(110))
  flush()
  expect(view.paint('a').transform).toBeUndefined()
  act(() => mockFrames[0]!({ timeSincePreviousFrame: 400 }))
  expect(StyleSheet.flatten(view.cell('a').props.style)).toMatchObject({ width: 100, height: 40 })

  view.update(tiles(['b', 'a', 'new']))
  view.layout('new', box(220))
  view.layout('b', box(10))
  view.layout('a', box(110))
  flush()
  expect(view.paint('a').transform).toEqual(inverse(-100))
  expect(view.paint('b').transform).toEqual(inverse(100))
  expect(view.paint('new').transform).toBeUndefined()
  act(() => heads.get('a')!.seek(0.5))
  expect(view.paint('a').transform).toEqual(inverse(-50))

  view.update(tiles(['a', 'b', 'new']))
  view.layout('a', box(10))
  view.layout('b', box(110))
  flush()
  expect(view.paint('a').transform).toEqual(inverse(50))
  expect(view.paint('b').transform).toEqual(inverse(-50))
  expect(unmounted).not.toHaveBeenCalled()
  const worklet = mockStyles.find((fn) => fn.name.startsWith('flipTsx'))
  expect(worklet).toHaveProperty('__workletHash', expect.any(Number))
  act(() => mockFrames[0]!({ timeSincePreviousFrame: 400 }))
  expect(view.paint('a').transform).toBeUndefined()
})

function nativePose(view: ReturnType<typeof mount>, id: string, from: LayoutRectangle, to: LayoutRectangle) {
  const nativeLayout = view.cell(id).parent?.props.layout as LayoutAnimationFunction
  expect(nativeLayout).toEqual(expect.any(Function))
  let pose!: ReturnType<LayoutAnimationFunction>
  act(() => {
    pose = nativeLayout({
      currentOriginX: from.x, currentOriginY: from.y, currentWidth: from.width, currentHeight: from.height,
      currentGlobalOriginX: from.x, currentGlobalOriginY: from.y, currentBorderRadius: 0,
      targetOriginX: to.x, targetOriginY: to.y, targetWidth: to.width, targetHeight: to.height,
      targetGlobalOriginX: to.x, targetGlobalOriginY: to.y, targetBorderRadius: 0, windowWidth: 400, windowHeight: 800,
    })
  })
  return pose
}

it('installs the inverse in the x=10 to x=110 Fabric transaction before JS layout delivery', () => {
  const view = mount(row(['a', 'b']))
  view.layout('a', box(10))
  view.layout('b', box(110))
  flush()
  act(() => mockFrames[0]!({ timeSincePreviousFrame: 400 }))
  view.update(row(['b', 'a']))
  const first = nativePose(view, 'a', box(10), box(110))
  expect(first.initialValues).toMatchObject({ originX: 110, transform: inverse(-100) })
  expect(first.animations.transform).toEqual(inverse(-100))
  expect(view.paint('a').transform).toEqual(inverse(-100))
  view.layout('a', box(110))
  expect(view.paint('a').transform).toEqual(inverse(-100))
  view.layout('b', box(10))
  flush()
  expect(view.paint('a').transform).toEqual(inverse(-100))
  act(() => heads.get('a')!.seek(0.5))
  expect(view.paint('a').transform).toEqual(inverse(-50))

  view.update(row(['a', 'b']))
  expect(nativePose(view, 'a', box(110), box(10)).initialValues.transform).toEqual(inverse(50))
  view.layout('a', box(10))
  view.layout('b', box(110))
  flush()
  act(() => mockFrames[0]!({ timeSincePreviousFrame: 400 }))
  expect(view.paint('a').transform).toBeUndefined()

  view.update(row(['b', 'a']))
  expect(nativePose(view, 'a', box(10), box(80)).initialValues.transform).toEqual(inverse(-70))
  // Another native commit before any JS reports must use the same held x=10.
  expect(nativePose(view, 'a', box(80), box(110)).initialValues.transform).toEqual(inverse(-100))
  expect(view.paint('a').transform).toEqual(inverse(-100))
})

it('captures a scaled resize before JS measurement and skips subpixel motion', () => {
  const view = mount(row(['a'], 'grid-to-list 400ms ease:linear'))
  const end = box(10, 20, 200, 80)
  const first = nativePose(view, 'a', box(10), end)
  expect(first.initialValues).toMatchObject({ originY: 20, width: 200, height: 80, transform: inverse(0, -20, 0.5, 0.5) })
  expect(view.paint('a').transform).toEqual(inverse(0, -20, 0.5, 0.5))
  view.layout('a', end)
  flush()
  expect(view.paint('a').transform).toBeUndefined()

  // Yoga can reposition this wrapper under a new parent without a matching prior transaction.
  const rest = box(40, 20, 200, 80)
  expect(nativePose(view, 'a', rest, { ...rest, x: 40.25 }).initialValues.transform).toEqual(inverse(0))
  expect(view.paint('a').transform).toBeUndefined()
})

it('[preset flip-filter] pins a live filter departure to its displayed box and fades it while siblings move', () => {
  const fx = 'flip-filter 400ms ease:linear leave:fade'
  const view = mount(row(['a', 'b', 'c'], fx))
  view.layout('a', box(10))
  view.layout('b', box(110))
  view.layout('c', box(210))
  flush()
  view.update(row(['b', 'a', 'c'], fx))
  view.layout('b', box(10))
  view.layout('a', box(110))
  flush()
  act(() => heads.get('a')!.seek(0.5))

  view.update(row(['c', 'a'], fx))
  view.layout('c', box(10))
  flush()
  expect(view.cell('b').props.pointerEvents).toBe('none')
  expect(view.cell('b').props.importantForAccessibility).toBe('no-hide-descendants')
  expect(StyleSheet.flatten(view.cell('b').props.style)).toMatchObject({ position: 'absolute', left: 10, top: 0, width: 100, height: 40 })
  expect(view.paint('b')).toMatchObject({ opacity: 1, transform: inverse(50) })
  expect(view.paint('c').transform).toEqual(inverse(200))
  expect(unmounted).not.toHaveBeenCalled()
  act(() => heads.get('a')!.seek(0.25))
  expect(view.paint('b')).toMatchObject({ opacity: 0.75, transform: inverse(50) })

  view.layout('c', box(210))
  flush()
  expect(view.paint('b')).toMatchObject({ opacity: 0.75, transform: inverse(50) })
  act(() => mockFrames[0]!({ timeSincePreviousFrame: 400 }))
  expect(view.cell('b')).toBeUndefined()
  expect(unmounted.mock.calls).toEqual([['b']])
})

it('keeps a newly removed key when the preceding move completes before its measurement batch', () => {
  const fx = 'flip-filter 400ms ease:linear leave:fade'
  const view = mount(row(['a', 'b'], fx))
  view.layout('a', box(10))
  view.layout('b', box(110))
  flush()
  view.layout('b', box(210))
  flush()
  view.update(row(['b'], fx))
  act(() => mockFrames[0]!({ timeSincePreviousFrame: 400 }))
  expect(view.cell('a').props.pointerEvents).toBe('none')
  flush()
  expect(view.paint('a').opacity).toBe(1)
  act(() => mockFrames[0]!({ timeSincePreviousFrame: 400 }))
  expect(view.cell('a')).toBeUndefined()
})

it('reuses the live key when a departing child returns, ignoring stale layout for a removed key', () => {
  const fx = 'flip-filter 400ms ease:linear leave:fade'
  const view = mount(row(['a', 'b'], fx))
  view.layout('a', box(10))
  view.layout('b', box(110))
  flush()
  const stale = view.cell('a').props.onLayout
  view.update(row(['b'], fx))
  act(() => stale({ nativeEvent: { layout: box(500) } }))
  flush()
  expect(StyleSheet.flatten(view.cell('a').props.style).left).toBe(10)
  view.update(row(['b', 'a'], fx))
  view.layout('a', box(110))
  flush()
  expect(view.paint('a').transform).toEqual(inverse(-100))
  expect(view.paint('a').opacity).toBeUndefined()
  expect(unmounted).not.toHaveBeenCalled()
})

it('[preset grid-to-list] scales a grid/list resize from the top left and lets a controller seek the layout step', () => {
  function Controlled({ ids }: Readonly<{ ids: string[] }>) {
    const motion = useKui([{ effect: 'grid-to-list', duration: 400, ease: 'linear' }])
    return <Kui motion={motion}>{ids.map(tile)}</Kui>
  }
  const view = mount(<Controlled ids={['a']} />)
  view.layout('a', box(10, 0, 100, 40))
  flush()
  view.layout('a', box(10, 20, 200, 80))
  flush()
  expect(heads.get('a')!.state.value).toBe('idle')
  expect(view.paint('a').transform).toEqual(inverse(0, -20, 0.5, 0.5))
  expect(StyleSheet.flatten(view.cell('a').props.style).transformOrigin).toBe('0px 0px')
  act(() => heads.get('a')!.seek(0.5))
  expect(view.paint('a').transform).toEqual(inverse(0, -10, 0.75, 0.75))
})

it('[preset masonry-reflow] uses an authored manual trigger and leaves unmeasurable content alone', () => {
  const onLayout = jest.fn()
  const view = mount(
    <Kui fx="masonry-reflow 400ms ease:linear on:manual">
      <View key="a" testID="a" onLayout={onLayout}><Probe id="a" /></View>
      <Fragment key="fragment"><View testID="fragment" /></Fragment>
      <Kui.Pressable key="pressable" testID="pressable" style={() => ({ opacity: 0.5 })} />
    </Kui>,
  )
  expect(view.cell('fragment')).toBeUndefined()
  expect(view.cell('pressable')).toBeUndefined()
  view.layout('a', box(10))
  flush()
  view.layout('a', box(10, 80))
  flush()
  expect(heads.get('a')!.state.value).toBe('idle')
  expect(view.paint('a').transform).toEqual(inverse(0, -80))
  expect(onLayout.mock.calls).toEqual([[{ nativeEvent: { layout: box(10) } }], [{ nativeEvent: { layout: box(10, 80) } }]])
})

it('takes new measured cascade ranks on the next play after a two-column grid becomes one', () => {
  const grid = (ids: string[]) => (
    <Kui fx="cascade:100ms cols:auto along:y">{ids.map(gridTile)}{tile('unranked')}</Kui>
  )
  const view = mount(grid(['a', 'b', 'c', 'd']))
  const delays = () => ['a', 'b', 'c', 'd'].map((id) => 0 - heads.get(id)!.elapsed.value)
  const restart = () => act(() => ['a', 'b', 'c', 'd'].forEach((id) => heads.get(id)!.restart()))
  expect(heads.get('b')!.state.value).toBe('idle')
  view.layout('d', box(110, 50))
  view.layout('b', box(110))
  view.layout('a', box(0))
  view.layout('c', box(0, 50))
  flush()
  expect(delays()).toEqual([0, 0, 100, 100])
  expect(view.cell('unranked')).toBeUndefined()

  act(() => heads.get('c')!.seek(0.5))
  view.layout('b', box(0, 50))
  view.layout('c', box(0, 100))
  view.layout('d', box(0, 150))
  flush()
  expect(heads.get('c')!.elapsed.value).toBe(100)
  restart()
  expect(delays()).toEqual([0, 100, 200, 300])
  expect(view.reporter.warn).not.toHaveBeenCalled()
})

it('infers an incomplete RTL row and falls back for irregular, collapsed or unmeasured children', () => {
  const view = mount(<Kui fx="cascade:100ms cols:auto along:y">{['a', 'b', 'c'].map(gridTile)}</Kui>)
  const ranks = () => {
    act(() => ['a', 'b', 'c'].forEach((key) => heads.get(key)!.restart()))
    return ['a', 'b', 'c'].map((key) => 0 - heads.get(key)!.elapsed.value)
  }
  view.layout('a', box(110))
  flush()
  expect(ranks()).toEqual([0, 100, 200])
  expect(view.reporter.warn).toHaveBeenCalledWith(expect.stringContaining('"cols:auto" could not infer columns'))
  view.layout('b', box(0))
  view.layout('c', box(-110))
  flush()
  expect(ranks()).toEqual([0, 0, 0])
  view.layout('c', box(110, 50))
  flush()
  expect(ranks()).toEqual([0, 0, 100])
  for (const unresolved of [box(120, 50), box(110, 50, 0), box(110, 50, 100, 0)]) {
    view.layout('c', unresolved)
    flush()
    expect(ranks()).toEqual([0, 100, 200])
  }
})

it('cancels pending measurements on unmount', () => {
  const view = mount(row(['a']))
  view.layout('a', box(10))
  trees.pop()
  act(() => view.tree.unmount())
  expect(frames.size).toBe(0)
})

it('binds the six keyed FLIP presets from the web registry', () => {
  const bind = (fx: string, kind: 'view' | 'text' = 'view') => prepareDeclaration(normalizeFx(fx)).bind({ kind, styleFunction: false, parts: undefined })
  for (const name of ['flip-reorder', 'flip-filter', 'flip-sort', 'flip-shuffle', 'grid-to-list', 'masonry-reflow']) {
    expect(bind(name).steps[0]).toMatchObject({ renderer: 'flip', channels: ['translate', 'scale'], durationMs: 400, support: 'supported' })
  }
  const expansionWithoutParts = bind('expand-to-modal')
  expect(expansionWithoutParts.steps[0]?.support).toBe('unsupported')
  expect(expansionWithoutParts.diagnostics).toContain('"expand-to-modal": missing required parts: "anchor", "destination"')
  expect(bind('flip-reorder', 'text').diagnostics).toContain('"flip-reorder": no renderer for the "text" host')
  expect(bind('flip-reorder timeline:scroll').diagnostics).toContain('"flip-reorder": timeline:scroll has no native driver')
  expect(bind('flip-filter attribute:class').diagnostics).toContain('"flip-filter": parameter "attribute" watches the DOM; update keyed children on native')
  expect(bind('flip-filter nested:true').diagnostics).toContain('"flip-filter": native FLIP measures direct children')
  expect(bind('flip-filter nested:true leave:fade').diagnostics).toContain('"flip-filter": leave:fade requires direct children; remove nested:true to enable departures.')
})
