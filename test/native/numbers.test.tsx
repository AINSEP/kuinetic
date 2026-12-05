import { useLayoutEffect } from 'react'
import type { ReactElement } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { act, create } from 'react-test-renderer'
import type { ReactTestInstance, ReactTestRenderer } from 'react-test-renderer'
import * as worklets from 'react-native-worklets'
import { Kui, useKui } from '../../src/native/index'
import type { Fx, KuiController, KuiTextProps } from '../../src/native/index'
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

function frame(ms: number) {
  act(() => {
    for (const callback of mockFrames) if (callback.active) callback.tick({ timeSincePreviousFrame: ms })
  })
}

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

type SceneProps = { fx: Fx; text?: KuiTextProps; locale?: string }

function controlled(initial: SceneProps) {
  let motion!: KuiController
  const done = jest.fn()
  function Scene({ fx, locale, text }: Readonly<SceneProps>) {
    const clock = useKui(fx)
    useLayoutEffect(() => {
      motion = clock
      return clock.onComplete(done)
    }, [clock])
    return <Kui.Provider locale={locale}><Kui.Text {...text} motion={clock} testID="number" /></Kui.Provider>
  }
  const tree = mount(<Scene {...initial} />)
  return {
    tree, done,
    update: (props: SceneProps) => act(() => tree.update(<Scene {...props} />)),
    seek: (at: number) => act(() => motion.seek(at)),
    play: () => act(() => motion.play()),
    clock: () => motion,
  }
}

const label = (tree: ReactTestRenderer, testID = 'number') => tree.root.findAllByType(Text).find((node) => node.props.testID === testID)!
const textOf = (tree: ReactTestRenderer) => label(tree).props.children
const runs = (tree: ReactTestRenderer) => label(tree).findAllByType(Text).filter((node) => node !== label(tree))
const columns = (tree: ReactTestRenderer) => label(tree).findAllByType(View)
  .filter((node) => StyleSheet.flatten(node.props.style)?.overflow === 'hidden')
const digits = (tree: ReactTestRenderer) => columns(tree).map((node) => node.findAllByType(Text)[0]!.props.children).join('')
const offset = (node: ReactTestInstance) => node.findAllByType(View).at(-1)!.props.style.transform[0].translateY

it.each([
  ['count-percent to:0.25', '0%', '25%'],
  ['count-currency to:12.5 decimals:2 currency:USD', '$0.00', '$12.50'],
  ['count-up', '0', '100'],
  ['count-down', '100', '0'],
  ['count-compact', '0', '128.4K'],
  ['count from:1000 to:1234.5 decimals:1', '1,000.0', '1,234.5'],
])('[preset %s] renders the independent en-US registry values for', (fx, start, end) => {
  const view = controlled({ fx, locale: 'en-US' })
  expect(textOf(view.tree)).toBe(start)
  expect(label(view.tree).props.accessibilityLabel).toBe(end)
  view.seek(1)
  expect(textOf(view.tree)).toBe(end)
})

it('uses the count ease-out ramp and reformats the same sampled value when the locale changes', () => {
  const fx = 'count-up 100ms to:1000 decimals:2'
  const view = controlled({ fx, locale: 'en-US' })
  view.seek(0.5)
  expect(textOf(view.tree)).toBe('875.00')
  view.update({ fx, locale: 'de-DE' })
  expect(textOf(view.tree)).toBe('875,00')
  view.seek(1)
  expect(textOf(view.tree)).toBe('1.000,00')
})

it('[preset odometer-roll] rolls both existing columns through 99 to 100 and keys rollover separators from the right', () => {
  const rollover = (from: number, to: number) => ({
    fx: `odometer-roll 100ms linear from:${from} to:${to}`,
    text: { allowFontScaling: false, style: { lineHeight: 24 } },
  })
  const view = controlled(rollover(99, 100))
  const [tens, ones] = columns(view.tree)
  expect(digits(view.tree)).toBe('99')
  view.seek(0.5)
  expect(columns(view.tree).map(offset)).toEqual([-12, -12, -12])
  expect(columns(view.tree).map((column) => column.findAllByType(Text)[1]!.props.children)).toEqual(['1', '0', '0'])
  view.seek(1)
  expect(digits(view.tree)).toBe('100')
  expect(columns(view.tree).slice(1)).toEqual([tens, ones])
  expect(runs(view.tree).map((run) => run.props.children)).toEqual(['1', '1', '0', '0', '0', '1'])

  const separator = controlled(rollover(999, 1000))
  separator.seek(1)
  expect(digits(separator.tree)).toBe('1000')
  expect(runs(separator.tree).filter((run) => run.props.children === ',')).toHaveLength(1)
  const reverse = controlled(rollover(1000, 999))
  for (const [roll, sample] of [[separator, 0.75], [reverse, 0.25]] as const) {
    roll.seek(sample)
    expect(runs(roll.tree).map((run) => run.props.children)).toEqual(['\u00a0', '1', ',', '9', '0', '9', '0', '9', '0'])
    expect(columns(roll.tree).map(offset)).toEqual([-18, -18, -18, -18])
  }
  reverse.seek(1)
  expect(digits(reverse.tree)).toBe('999')
  expect(runs(reverse.tree).filter((run) => run.props.children === ',')).toHaveLength(0)
  expect(label(separator.tree).props.accessibilityLabel).toBe('1,000')
})

it('keeps the sign outside the columns and exposes only the stable accessible text', () => {
  const view = controlled({ fx: 'odometer-roll 100ms linear from:-2 to:2', text: { accessibilityLabel: 'Balance', accessible: false } })
  const [ones] = columns(view.tree)
  expect(runs(view.tree)[0]!.props.children).toBe('-')
  expect(digits(view.tree)).toBe('2')
  view.seek(0.5)
  expect(digits(view.tree)).toBe('0')
  expect(runs(view.tree).map((run) => run.props.children)).toEqual(['0', '1'])
  view.seek(1)
  expect(columns(view.tree)[0]).toBe(ones)
  expect(label(view.tree).props).toMatchObject({ accessible: false, accessibilityLabel: 'Balance' })
  expect(label(view.tree).findAllByType(View).filter((node) => node.props.importantForAccessibility === 'no-hide-descendants')).toHaveLength(1)
  const negative = controlled({ fx: 'odometer-roll from:1 to:-1000' })
  expect(label(negative.tree).props.accessibilityLabel).toBe('-1,000')
})

it('interrupts a run from its painted value and completes only the replacement', async () => {
  await answerOs(false)
  const old = 'count-up 100ms linear from:0 to:100'
  const view = controlled({ fx: old })
  view.play()
  frame(40)
  expect(textOf(view.tree)).toBe('40')
  const queued: (() => void)[] = []
  jest.mocked(worklets.scheduleOnRN).mockImplementationOnce((fn, ...args) => queued.push(() => fn(...args)))
  frame(10)
  expect(textOf(view.tree)).toBe('40')
  view.update({ fx: 'count-up 100ms linear from:0 to:200' })
  act(() => queued.forEach((deliver) => deliver()))
  expect(textOf(view.tree)).toBe('40')
  view.play()
  frame(50)
  expect(textOf(view.tree)).toBe('120')
  frame(50)
  frame(50)
  expect(textOf(view.tree)).toBe('200')
  expect(view.done).toHaveBeenCalledTimes(1)
  view.update({ fx: 'count-up 100ms linear from:10 to:300' })
  expect(textOf(view.tree)).toBe('10')
})

it('uses the declaration clock for delays, siblings, reverse seeks and reduced motion', async () => {
  await answerOs(true)
  const view = controlled({
    fx: 'fade-in 100ms, count-up 100ms linear at:after rm:disable', locale: 'en-US',
  })
  view.seek(0.25)
  expect(textOf(view.tree)).toBe('0')
  view.seek(0.75)
  expect(textOf(view.tree)).toBe('50')
  view.seek(0.25)
  expect(textOf(view.tree)).toBe('0')
  view.play()
  expect(textOf(view.tree)).toBe('100')
  expect(view.done).toHaveBeenCalledTimes(1)
})

it('[preset number-formatting] reuses matching tokens from the right and fades in the new characters', () => {
  const fx = 'number-formatting 100ms linear'
  const view = controlled({ fx, text: { children: '$99' } })
  const [dollar, removedDigit, rightNine] = runs(view.tree)
  expect([dollar, removedDigit, rightNine].map((node) => node?.props.children)).toEqual(['$', '9', '9'])
  view.update({ fx, text: { children: '$199' } })
  const [symbol, added, firstNine, secondNine] = runs(view.tree)
  expect([symbol, firstNine, secondNine]).toEqual([dollar, removedDigit, rightNine])
  expect(added!.props.children).toBe('1')
  expect(dollar).toHaveAnimatedStyle({ opacity: 1 })
  expect(added).toHaveAnimatedStyle({ opacity: 0 })
  view.seek(0.5)
  expect(added).toHaveAnimatedStyle({ opacity: 0.5 })
  act(() => { view.clock().samples.value = [] })
  expect(added).toHaveAnimatedStyle({ opacity: 0 })
  view.seek(1)
  expect(added).toHaveAnimatedStyle({ opacity: 1 })
  expect(label(view.tree).props.accessibilityLabel).toBe('$199')
  expect(view.tree.root.findAll((node) => typeof node.type === 'string' && node.props.accessibilityLabel)).toHaveLength(1)
})

it('diagnoses unsupported inputs and keeps their authored text', () => {
  const reporter = { warn: jest.fn() }
  const tree = mount(
    <Kui.Provider reporter={reporter}>
      <Kui fx="count-up"><Text>View child</Text></Kui>
      <Kui.Text fx="number-formatting"><Text>Nested child</Text></Kui.Text>
      <Kui.Text fx="odometer-roll attribute:data-score">Attribute</Kui.Text>
      <Kui.Text fx="count-down timeline:scroll">Timeline</Kui.Text>
      <Kui.Text fx="odometer-roll from:9007199254740992">Unsafe</Kui.Text>
      <Kui.Text fx="count-currency currency:US" testID="number">Currency</Kui.Text>
    </Kui.Provider>,
  )
  expect(reporter.warn.mock.calls).toEqual([
    ['"count-up": no renderer for the "view" host'],
    ['"number-formatting": number-formatting requires string children'],
    ['"odometer-roll": parameter "attribute" is browser-only'],
    ['"count-down": timeline:scroll has no native driver'],
    ['"odometer-roll": odometer endpoints need safe rounded integers'],
    ['Kui.Text could not format the count with the supplied locale and currency'],
  ])
  expect(textOf(tree)).toBe('Currency')
})

it('preserves plain Kui.Text children without a declaration', () => {
  expect(textOf(mount(<Kui.Text testID="number">12.50</Kui.Text>))).toBe('12.50')
})

it('keeps the exact endpoint when interpolation would lose its precision', () => {
  const view = controlled({ fx: 'count-down 100ms linear from:100000000000000000000 to:1' })
  view.seek(1)
  act(() => { view.clock().samples.value = [] })
  expect(textOf(view.tree)).toBe('1')
})

it('leaves a paused caller and its sibling track at 40ms after a price token changes', () => {
  const fx = 'number-formatting 100ms linear on:manual, fade-in 100ms linear at:with'
  const view = controlled({ fx, text: { children: '$99' } })
  view.play()
  frame(40)
  act(() => view.clock().pause())
  view.update({ fx, text: { children: '$199' } })
  frame(30)
  expect(view.clock().state.value).toBe('paused')
  expect(view.clock().elapsed.value).toBe(40)
  expect(label(view.tree)).toHaveAnimatedStyle({ opacity: 0.4 })
  expect(runs(view.tree)[1]).toHaveAnimatedStyle({ opacity: 0.4 })
})

it.each(['', ' on:manual'])('only restarts locally mounted token effects when their activation is automatic (%s)', (on) => {
  const scene = (price: string) => <Kui.Text fx={`number-formatting 100ms linear${on}`} testID="number">{price}</Kui.Text>
  const tree = mount(scene('$99'))
  frame(100)
  act(() => tree.update(scene('$199')))
  expect(runs(tree)[1]).toHaveAnimatedStyle({ opacity: 0 })
  frame(50)
  expect(runs(tree)[1]).toHaveAnimatedStyle({ opacity: on ? 0 : 0.5 })
})
