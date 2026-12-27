import { useLayoutEffect } from 'react'
import type { ReactElement } from 'react'
import { Text, View } from 'react-native'
import type { TextLayoutEvent } from 'react-native'
import { act, create } from 'react-test-renderer'
import type { ReactTestRenderer } from 'react-test-renderer'
import * as worklets from 'react-native-worklets'
import { Kui, useKui } from '../../src/native/index'
import type { KuiController, KuiTextProps } from '../../src/native/index'
import { runProgress, splitRuns } from '../../src/native/text/split'
import { answerOs } from './os'

const mockFrames = new Set<{ tick(info: { timeSincePreviousFrame: number }): void; active: boolean }>()
jest.mock('react-native-reanimated', () => {
  const actual = jest.requireActual('react-native-reanimated')
  const { useRef } = jest.requireActual('react')
  return Object.assign({ __esModule: true }, actual, {
    useFrameCallback: (tick: (info: object) => void) => {
      const frame = useRef({ tick, active: false, setActive(active: boolean) { this.active = active } }).current
      frame.tick = tick
      mockFrames.add(frame)
      return frame
    },
  })
})

let mockFontScale = 1
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true, default: () => ({ fontScale: mockFontScale, width: 320, height: 640, scale: 2 }),
}))

function frame(ms: number) {
  act(() => {
    for (const callback of mockFrames) if (callback.active) callback.tick({ timeSincePreviousFrame: ms })
  })
}

const trees: ReactTestRenderer[] = []
beforeEach(() => {
  mockFrames.clear()
  mockFontScale = 1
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

function controlled(fx: string, props: KuiTextProps) {
  let motion!: KuiController
  function Scene(props: KuiTextProps) {
    const controller = useKui(fx)
    useLayoutEffect(() => { motion = controller }, [controller])
    return <Kui.Text {...props} motion={controller} testID="title" />
  }
  const tree = mount(<Scene {...props} />)
  return {
    tree,
    update: (next: KuiTextProps) => act(() => tree.update(<Scene {...next} />)),
    motion: () => motion,
    seek: (at: number) => act(() => motion.seek(at)),
  }
}

const title = (tree: ReactTestRenderer) => tree.root.findAllByType(Text).find((node) => node.props.testID === 'title')!
const glyphs = (tree: ReactTestRenderer) => tree.root.findAllByType(Text).filter((node) => !node.props.testID)
const contents = (tree: ReactTestRenderer) => glyphs(tree).map((node) => node.props.children)
const layout = (width: number) => ({ nativeEvent: { layout: { width, height: 48, x: 0, y: 0 } } })
const measured = (...items: [text: string, y: number][]) => ({
  nativeEvent: { lines: items.map(([text, y]) => ({ text, y, height: 24, x: 0, width: 100 })) },
}) as TextLayoutEvent

it('[preset split-chars] paints three grapheme runs with the authored stagger and exposes one stable label', () => {
  const view = controlled('split-chars 100ms linear stagger:50ms', { children: 'A👩🏽‍💻é' })
  expect(contents(view.tree)).toEqual(['A', '👩🏽‍💻', 'é'])
  expect(title(view.tree).props).toMatchObject({ accessible: true, accessibilityLabel: 'A👩🏽‍💻é' })
  expect(view.tree.root.findAllByType(View).filter((node) => node.props.importantForAccessibility === 'no-hide-descendants')).toHaveLength(3)
  expect(view.tree.root.findAll((node) => typeof node.type === 'string' && node.props.accessibilityLabel)).toHaveLength(1)
  view.seek(0.5)
  expect(view.motion().elapsed.value).toBe(100)
  glyphs(view.tree).forEach((node, i) => expect(node).toHaveAnimatedStyle({ opacity: [1, 0.5, 0][i] }))
  view.seek(1)
  glyphs(view.tree).forEach((node) => expect(node).toHaveAnimatedStyle({ opacity: 1 }))
  expect(title(view.tree).props.accessibilityLabel).toBe('A👩🏽‍💻é')
})

it.each([
  ['“Hello,” she said.', ['“Hello,”', 'she', 'said.']],
  ['(Hello) [world]', ['(Hello)', '[world]']],
  ['¿Qué? ¡Sí!', ['¿Qué?', '¡Sí!']],
  ['one — two', ['one', '—', 'two']],
])('attaches opening punctuation to the next word, as the web does: %s', (source, expected) => {
  const runs = splitRuns(source, 'words')
  expect(runs.filter((run) => run.animated).map((run) => run.text)).toEqual(expected)
  expect(runs.map((run) => run.text).join('')).toBe(source)
})

it('[preset split-words] uses logical RTL order, animates punctuation with its word, and preserves author accessibility props', () => {
  const view = controlled('split-words 100ms linear', {
    children: 'مرحبًا،  עולם! 123', style: { writingDirection: 'rtl', fontSize: 20 },
    accessible: false, accessibilityLabel: 'Custom label', allowFontScaling: false,
  })
  expect(contents(view.tree)).toEqual(['مرحبًا،', 'עולם!', '123'])
  expect(title(view.tree).props).toMatchObject({ accessible: false, accessibilityLabel: 'Custom label' })
  expect(glyphs(view.tree)[0]!.props.allowFontScaling).toBe(false)
  view.seek(0.5)
  expect(view.motion().elapsed.value).toBe(140)
  expect(glyphs(view.tree)[1]).toHaveAnimatedStyle({ opacity: 0.5 })
})

it('[preset text-reveal-mask] repacks measured lines after resize and ignores late layout events from the replaced paragraph', () => {
  const onTextLayout = jest.fn()
  const view = controlled('text-reveal-mask 100ms linear stagger:100ms', { children: 'First second', onTextLayout })
  expect(title(view.tree).props.children).toBe('First second')
  act(() => title(view.tree).props.onLayout(layout(100)))
  const old = title(view.tree).props.onTextLayout
  const oldLayout = title(view.tree).props.onLayout
  act(() => old(measured(['First ', 0], ['second', 24])))
  expect(contents(view.tree)).toEqual(['First ', 'second'])
  view.seek(0.25)
  expect(glyphs(view.tree)[0]).toHaveAnimatedStyle({ opacity: 0.5, transform: [{ translateY: '50%' }, { rotate: '0deg' }] })
  const clip = view.tree.root.findAllByType(View).find((node) => node.props.jestAnimatedStyle)
  expect(clip).toHaveAnimatedStyle({ transform: [{ translateY: '-50%' }] })
  act(() => title(view.tree).props.onLayout(layout(250)))
  expect(title(view.tree).props.children).toBe('First second')
  act(() => old(measured(['stale', 0], ['lines', 24])))
  act(() => oldLayout(layout(100)))
  const fresh = title(view.tree).props.onTextLayout
  act(() => fresh(measured(['First second\n', 0])))
  act(() => fresh(measured(['stale', 0])))
  expect(contents(view.tree)).toEqual(['First second'])
  expect(onTextLayout).toHaveBeenCalledTimes(2)
  view.seek(1)
  expect(view.motion().elapsed.value).toBe(100)
  expect(glyphs(view.tree)[0]).toHaveAnimatedStyle({ opacity: 1 })
})

it('[preset split-lines] remeasures for font scaling and keeps a settled forward reveal settled on relayout', () => {
  const props = { children: 'First second', style: { fontSize: 20 }, maxFontSizeMultiplier: 2 }
  const view = controlled('split-lines 100ms linear stagger:100ms', props)
  const before = title(view.tree).props.onTextLayout
  act(() => before(measured(['First second', 0])))
  act(() => view.motion().play())
  frame(100)
  expect(view.motion().state.value).toBe('finished')
  mockFontScale = 1.5
  view.update(props)
  expect(contents(view.tree)).toEqual([])
  act(() => before(measured(['stale', 0])))
  act(() => title(view.tree).props.onTextLayout(measured(['First ', 0], ['second', 24])))
  expect(contents(view.tree)).toEqual(['First ', 'second'])
  glyphs(view.tree).forEach((node) => expect(node).toHaveAnimatedStyle({ opacity: 1 }))
  view.update({ ...props, children: 'Replacement' })
  act(() => title(view.tree).props.onTextLayout(measured(['Replacement', 0])))
  expect(title(view.tree).props.accessibilityLabel).toBe('Replacement')
  expect(contents(view.tree)).toEqual(['Replacement'])
})

it('keeps line measurements when scaling is off and non-metric paint changes', () => {
  const props = { children: 'One line', allowFontScaling: false, style: { color: 'red' } }
  const view = controlled('split-lines', props)
  act(() => title(view.tree).props.onTextLayout(measured(['One line', 0])))
  mockFontScale = 2
  view.update({ ...props, style: { color: 'blue' } })
  expect(contents(view.tree)).toEqual(['One line'])
  expect(glyphs(view.tree)[0]).toHaveAnimatedStyle({ color: 'blue' })
})

it.each([
  ['text-reveal-up', 6],
  ['text-reveal-down', -6],
  ['split-chars direction:rise-mask', '60%'],
])('[preset %s] paints from the shared track at half progress', (fx, midpoint) => {
  const view = controlled(`${fx} 100ms linear`, { children: 'A', style: { fontSize: 20 } })
  view.seek(0.5)
  expect(glyphs(view.tree)[0]).toHaveAnimatedStyle({ transform: [{ translateY: midpoint }, { rotate: '0deg' }] })
})

it.each([
  ['text-wave', 700, -7, '0deg'],
  ['text-jitter', 220, 1.6, '3deg'],
])('[preset %s] loops at the web registry timing and settles under reduced motion', (fx, ms, y, rotation) => {
  const tree = mount(<Kui.Text fx={fx} testID="title" style={{ fontSize: 20 }}>A</Kui.Text>)
  frame(ms)
  expect(glyphs(tree)[0]).toHaveAnimatedStyle({ transform: [{ translateY: y }, { rotate: rotation }] })
  frame(ms)
  expect(glyphs(tree)[0]).toHaveAnimatedStyle({ transform: [{ translateY: 0 }, { rotate: '0deg' }] })
  answerOs(true)
  const reduced = mount(<Kui.Text fx={fx} testID="title" style={{ fontSize: 20 }}>A</Kui.Text>)
  expect(glyphs(reduced)[0]).toHaveAnimatedStyle({ transform: [{ translateY: 0 }, { rotate: '0deg' }] })
})

it('plays a finite split to its last beat and reverses to the start without a separate timer', () => {
  const view = controlled('split-chars 100ms linear stagger:50ms delay:20ms', { children: 'A B' })
  const complete = jest.fn()
  view.motion().onComplete(complete)
  act(() => view.motion().play())
  frame(119)
  expect(glyphs(view.tree)[1]).toHaveAnimatedStyle({ opacity: 0.49 })
  frame(51)
  expect(complete).toHaveBeenCalledTimes(1)
  act(() => { view.motion().reverse(); view.motion().play() })
  frame(170)
  expect(complete).toHaveBeenCalledTimes(2)
  expect(glyphs(view.tree)[0]).toHaveAnimatedStyle({ opacity: 0 })
})

it('starts the next step after the last text beat and retains sequencing diagnostics', () => {
  const view = controlled('split-words 100ms linear stagger:50ms, rotate-in 100ms linear angle:90deg at:after',
    { children: 'One two' })
  view.seek(0.8)
  expect(view.motion().elapsed.value).toBe(200)
  expect(title(view.tree)).toHaveAnimatedStyle({ transform: [{ rotate: '45deg' }] })
  const reporter = { warn: jest.fn() }
  mount(<Kui.Provider reporter={reporter}>
    <Kui.Text fx="rotate-in 100ms repeat:infinite, split-words 100ms at:after">One two</Kui.Text>
  </Kui.Provider>)
  expect(reporter.warn.mock.calls).toEqual([[expect.stringContaining('has repeat:infinite, so it never ends')]])
})

it('starts negative stagger beats early without shortening the first run', () => {
  const negative = controlled('split-chars 100ms linear stagger:-25ms', { children: 'ABC' })
  negative.seek(0.5)
  expect(negative.motion().elapsed.value).toBe(50)
  glyphs(negative.tree).forEach((node, i) => expect(node).toHaveAnimatedStyle({ opacity: [0.5, 0.75, 1][i] }))
})

it('supports held reveals and reduced-motion crossfade and disable', () => {
  const held = controlled('split-chars 100ms stagger:0ms hold:true direction:mask', { children: 'AB' })
  held.seek(0.75)
  expect(glyphs(held.tree)[0]).toHaveAnimatedStyle({ opacity: 1 })
  expect(glyphs(held.tree)[1]).toHaveAnimatedStyle({ opacity: 0.5 })
  answerOs(true)
  // Release the existing OS subscription before mounting with the new preference.
  act(() => trees.splice(0).forEach((tree) => tree.unmount()))
  const crossfade = controlled('text-reveal-up 100ms rm:crossfade', { children: 'One' })
  crossfade.seek(0.25)
  expect(glyphs(crossfade.tree)[0]).toHaveAnimatedStyle({ opacity: 0.25 })
  const disabled = controlled('text-reveal-up 100ms rm:disable', { children: 'One' })
  expect(glyphs(disabled.tree)[0]).toHaveAnimatedStyle({ opacity: 1, transform: [{ translateY: 0 }, { rotate: '0deg' }] })
})

it('warns once for unsupported surfaces or content and preserves the authored children', () => {
  const reporter = { warn: jest.fn() }
  const tree = mount(
    <Kui.Provider reporter={reporter}>
      <Kui fx="split-chars"><Text>View child</Text></Kui>
      <Kui.Text fx="split-words"><Text>Nested child</Text></Kui.Text>
      <Kui.Text fx="split-lines timeline:scroll">Scroll text</Kui.Text>
    </Kui.Provider>,
  )
  expect(reporter.warn.mock.calls).toEqual([
    ['"split-chars": no renderer for the "view" host'],
    ['"split-words": split text requires string children'],
    ['"split-lines": timeline:scroll has no native driver'],
  ])
  expect(contents(tree)).toEqual(expect.arrayContaining(['View child', 'Nested child', 'Scroll text']))
})

it('keeps readable text if the engine cannot segment graphemes and ends empty splits immediately', () => {
  const empty = controlled('split-chars 100ms', { children: '' })
  empty.seek(1)
  expect(empty.motion().elapsed.value).toBe(0)
  const descriptor = Object.getOwnPropertyDescriptor(Intl, 'Segmenter')!
  Object.defineProperty(Intl, 'Segmenter', { ...descriptor, value: undefined })
  try {
    const reporter = { warn: jest.fn() }
    const tree = mount(<Kui.Provider reporter={reporter}><Kui.Text fx="split-chars" testID="title">Emoji 👩🏽‍💻</Kui.Text></Kui.Provider>)
    expect(title(tree).props.children).toBe('Emoji 👩🏽‍💻')
    expect(reporter.warn.mock.calls).toEqual([['"split-chars": split text requires Intl.Segmenter']])
  } finally {
    Object.defineProperty(Intl, 'Segmenter', descriptor)
  }
})

it('workletizes all functions reachable from the split run sampler', () => {
  type Worklet = { __closure?: Record<string, unknown>; __workletHash?: number }
  const visited = new Set<Worklet>()
  const check = (worklet: Worklet) => {
    if (visited.has(worklet)) return
    visited.add(worklet)
    expect(typeof worklet.__workletHash).toBe('number')
    Object.values(worklet.__closure ?? {}).forEach((entry) => {
      if (typeof entry === 'function' && !entry.name.startsWith('cov_')) check(entry as Worklet)
    })
  }
  check(runProgress as Worklet)
  expect(visited.size).toBeGreaterThan(1)
})

it('keeps a usable pose with no normalized progress and reports unsupported easing once', () => {
  const plan = { live: true, startMs: 0, endMs: null, path: false, shape: { durationMs: 220, count: Infinity },
    curve: { table: [0, 1], steps: 0, start: false } }
  const pose = { elapsed: 0, progress: undefined, settled: false }
  const run = { offset: 0, index: 0, count: 1, hold: true }
  expect(runProgress(plan, pose, { ...run, policy: 'crossfade' })).toBe(1)
  expect(runProgress(plan, pose, { ...run, policy: undefined })).toBe(0.2)
  const reporter = { warn: jest.fn() }
  mount(<Kui.Provider reporter={reporter}><Kui.Text fx="split-chars ease:linear(0,1)">A</Kui.Text></Kui.Provider>)
  expect(reporter.warn.mock.calls).toEqual([[expect.stringContaining('has no JS equivalent')]])
})

it('keeps the first play intent pending until two measured lines set the 210ms span', () => {
  const view = controlled('split-lines 10ms linear stagger:200ms', { children: 'First second' })
  const complete = jest.fn()
  view.motion().onComplete(complete)
  act(() => view.motion().play())
  frame(40)
  expect(complete).not.toHaveBeenCalled()
  expect(view.motion().elapsed.value).toBe(0)
  act(() => title(view.tree).props.onTextLayout(measured(['First ', 0], ['second', 24])))
  frame(200)
  expect(glyphs(view.tree)[1]).toHaveAnimatedStyle({ opacity: 0 })
  frame(5)
  expect(glyphs(view.tree)[1]).toHaveAnimatedStyle({ opacity: 0.5 })
  expect(complete).not.toHaveBeenCalled()
  frame(5)
  expect(glyphs(view.tree)[1]).toHaveAnimatedStyle({ opacity: 1 })
  expect(view.motion().elapsed.value).toBe(210)
  expect(complete).toHaveBeenCalledTimes(1)
})

it('holds autoplay before layout and can cancel or restart a pending controlled reveal', () => {
  const automatic = mount(<Kui.Text fx="split-lines 10ms linear stagger:200ms" testID="title">First second</Kui.Text>)
  frame(40)
  act(() => title(automatic).props.onTextLayout(measured(['First ', 0], ['second', 24])))
  frame(205)
  expect(glyphs(automatic)[1]).toHaveAnimatedStyle({ opacity: 0.5 })

  const pending = controlled('split-lines 10ms linear stagger:200ms', { children: 'First second' })
  const motion = pending.motion()
  act(() => { motion.restart(); motion.cancel() })
  act(() => title(pending.tree).props.onTextLayout(measured(['First ', 0], ['second', 24])))
  frame(210)
  expect(motion.state.value).toBe('idle')
  pending.update({ children: 'Third fourth' })
  act(() => { motion.reverse(); motion.restart() })
  act(() => title(pending.tree).props.onTextLayout(measured(['Third ', 0], ['fourth', 24])))
  frame(205)
  expect(glyphs(pending.tree)[1]).toHaveAnimatedStyle({ opacity: 0.5 })
})

it('completes an empty line reveal without needing a native text layout event', () => {
  const view = controlled('split-lines 10ms linear stagger:200ms', { children: '' })
  const complete = jest.fn()
  act(() => { view.motion().onComplete(complete); view.motion().play() })
  frame(40)
  expect(view.motion().elapsed.value).toBe(0)
  expect(complete).toHaveBeenCalledTimes(1)
})
