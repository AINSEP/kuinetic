import type { ReactElement } from 'react'
import { Platform, StyleSheet, Text, View } from 'react-native'
import * as reanimated from 'react-native-reanimated'
import { act, create } from 'react-test-renderer'
import type { ReactTestRenderer } from 'react-test-renderer'
import * as worklets from 'react-native-worklets'
import { Kui, useKui } from '../../src/native/index'
import type { KuiController } from '../../src/native/index'
import { planeBasis, projectBasis, projectPlane } from '../../src/native/projection'
import { cubePoses } from '../../src/native/spatial/cube'
import { answerOs } from './os'

jest.mock('react-native-reanimated', () => ({
  __esModule: true, ...jest.requireActual('react-native-reanimated'),
  useFrameCallback: () => jest.requireActual('react').useRef({ setActive() {} }).current,
}))

const order = ['front', 'back', 'right', 'left', 'top', 'bottom']
const parts = Object.fromEntries([...order].reverse().map((key) => [key, <Text>{key}</Text>]))
const warn = jest.fn()
const reporter = { warn }
const trees: ReactTestRenderer[] = []
const { getAnimatedStyle } = reanimated as unknown as {
  getAnimatedStyle(face: object): { opacity: number; zIndex: number; transform: [{ matrix: number[] }] }
}

beforeEach(() => {
  warn.mockClear()
  jest.spyOn(worklets, 'scheduleOnUI').mockImplementation((fn: (...args: unknown[]) => void, ...args: unknown[]) => fn(...args))
  jest.spyOn(worklets, 'scheduleOnRN').mockImplementation((fn: (...args: unknown[]) => void, ...args: unknown[]) => fn(...args))
})
afterEach(() => {
  act(() => trees.splice(0).forEach((tree) => tree.unmount()))
  jest.restoreAllMocks()
})

function mount(element: ReactElement) {
  let tree!: ReactTestRenderer
  act(() => { tree = create(<Kui.Provider reporter={reporter}>{element}</Kui.Provider>) })
  trees.push(tree)
  return tree
}

const labels = (tree: ReactTestRenderer) => tree.root.findAllByType(Text).map(({ props }) => props.children)
const faces = (tree: ReactTestRenderer) => tree.root.findAllByType(View).filter(({ props }) =>
  props.jestAnimatedProps && order.includes(props.children?.props.children))
const paint = (tree: ReactTestRenderer, at: number) => getAnimatedStyle(faces(tree)[at]!)
const matrix = (tree: ReactTestRenderer, at: number) => paint(tree, at).transform[0]!.matrix

function expectVisible(tree: ReactTestRenderer, keys: string[], active = true) {
  const siblings = faces(tree)
  expect(siblings).toHaveLength(6)
  siblings.forEach((node, at) => {
    const visible = keys.includes(order[at]!)
    const eligible = active && visible
    expect(node).toHaveAnimatedStyle({ opacity: Number(visible) })
    expect(node.props.jestAnimatedProps.value).toMatchObject({
      pointerEvents: eligible ? 'auto' : 'none',
      importantForAccessibility: eligible ? 'auto' : 'no-hide-descendants',
      accessibilityElementsHidden: !eligible,
    })
  })
}

function scene(fx: string) {
  let run!: KuiController
  function Probe({ present }: Readonly<{ present: boolean }>) {
    run = useKui(fx)
    return <Kui motion={run} parts={parts} present={present}><Text>Caption</Text></Kui>
  }
  const tree = mount(<Probe present />)
  const measure = (width = 120, height = width) => {
    const view = tree.root.findAllByType(View).find(({ props }) => props.onLayout && StyleSheet.flatten(props.style)?.aspectRatio === 1)!
    act(() => view.props.onLayout({ nativeEvent: { layout: { x: 0, y: 0, width, height } } }))
  }
  return { tree, run, measure, seek: (at: number) => act(() => run.seek(at)),
    exit: () => act(() => tree.update(<Kui.Provider reporter={reporter}><Probe present={false} /></Kui.Provider>)) }
}

it('[preset cube-rotate] binds reversed input keys in shared order and a positive quarter turn puts the left face in front', () => {
  const { tree, measure, seek, run, exit } = scene('cube-rotate parts:cube 1000ms linear')
  expect(labels(tree)).toEqual(['front', 'back', 'right', 'left', 'top', 'bottom', 'Caption'])
  expectVisible(tree, [])
  measure()
  expectVisible(tree, ['front'])
  expect(matrix(tree, 0).map((value) => value + 0)).toEqual([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, -1 / 1200, 0, 0, 60, 0.95])
  seek(0.5)
  expectVisible(tree, ['front', 'left'])
  expect(matrix(tree, 0)[12]).toBeCloseTo(42.42640687)
  expect(matrix(tree, 3)[12]).toBeCloseTo(-42.42640687)
  // At 45° both inner edges are at x=0, z=60 sqrt(2) before perspective.
  for (const [face, x] of [[0, -60], [3, 60]] as const) {
    const m = matrix(tree, face)
    const w = m[3]! * x + m[15]!
    expect((m[0]! * x + m[12]!) / w).toBeCloseTo(0, 8)
    expect(60 / w).toBeCloseTo(60 / (1 - 60 * Math.SQRT2 / 1200), 8)
  }
  expect(paint(tree, 3).zIndex).toBeGreaterThan(paint(tree, 0).zIndex)
  seek(1)
  expectVisible(tree, ['left'])
  expect(matrix(tree, 3)[14]).toBe(60)
  act(() => { run.samples.value = [] })
  expectVisible(tree, ['front'])
  seek(0.5)
  exit()
  expectVisible(tree, ['front', 'left'], false)
  expect(warn).not.toHaveBeenCalled()
})

it('uses one flat touch target at the Android cube seam', () => {
  jest.replaceProperty(Platform, 'OS', 'android')
  const { tree, measure, seek } = scene('cube-rotate parts:cube 1000ms linear')
  measure(120)
  for (const [at, key] of [[44 / 90, 'front'], [0.5, 'left'], [46 / 90, 'left']] as const) {
    seek(at)
    expectVisible(tree, [key])
    expect(faces(tree).map((node) => getAnimatedStyle(node).transform)).toEqual([[], [], [], [], [], []])
  }
})

it('reads the web tumble endpoints and combines all three rotations into finite ordered planes', () => {
  const { tree, measure, seek } = scene('cube-rotate parts:cube tumble:true angle:30deg 1000ms linear')
  measure()
  expectVisible(tree, ['front', 'top'])
  // The web starts tipped back 20°. The front is 60 cos(20°) deep.
  expect(matrix(tree, 0)[6]).toBeCloseTo(-0.3420201433)
  expect(matrix(tree, 0)[14]).toBeCloseTo(56.38155725)
  seek(0.125)
  // At one eighth the authored track is X=25°, Y=45°, Z=45°. Bottom is nearest,
  // then front, then left. A 45° roll tips the front's horizontal basis down.
  expectVisible(tree, ['front', 'left', 'bottom'])
  expect(matrix(tree, 0)[0]).toBeCloseTo(0.5)
  expect(matrix(tree, 0)[1]).toBeCloseTo(0.8521651344)
  expect(matrix(tree, 0)[14]).toBeCloseTo(38.45138292)
  expect([5, 0, 3].map((at) => paint(tree, at).zIndex)).toEqual([6, 5, 4])
  for (const at of [0, 3, 5]) expect(matrix(tree, at).every(Number.isFinite)).toBe(true)
  seek(1)
  expectVisible(tree, ['front', 'top'])
  expect(matrix(tree, 0)[6]).toBeCloseTo(-0.3420201433)
})

it('culls faces whose corners cross the near plane and reprojects at a smaller measured size', () => {
  const { tree, measure, seek } = scene('cube-rotate parts:cube tumble:false perspective:80px 1000ms linear')
  measure()
  expectVisible(tree, ['front'])
  seek(0.5)
  expectVisible(tree, [])
  measure(60, 120)
  expectVisible(tree, ['front', 'left'])
  expect(matrix(tree, 0)[14]).toBeCloseTo(21.21320344)
})

it('leaves five supplied faces and ordinary children in usable flat content with one diagnostic', () => {
  const tree = mount(<Kui fx="cube-rotate parts:cube tumble:true" parts={{ ...parts, bottom: null }}><Text>Caption</Text></Kui>)
  expect(warn.mock.calls).toEqual([['cube-rotate parts:cube needs exactly six authored faces']])
  expect(faces(tree)).toHaveLength(0)
  expect(labels(tree)).toEqual(['front', 'back', 'right', 'left', 'top', 'Caption'])
})

it('leaves ordinary children usable when no face slots are supplied', () => {
  const tree = mount(<Kui fx="cube-rotate parts:cube"><Text>Caption</Text></Kui>)
  expect(warn.mock.calls).toEqual([['cube-rotate parts:cube needs exactly six authored faces']])
  expect(labels(tree)).toEqual(['Caption'])
})

it('ignores tumble without cube parts, giving the shared warning and still turning a single surface', () => {
  let run!: KuiController
  function Surface() {
    run = useKui('cube-rotate tumble:true 1000ms linear')
    return <Kui.Text motion={run} testID="surface">One face</Kui.Text>
  }
  const tree = mount(<Surface />)
  act(() => run.seek(1))
  expect(tree.root.findByType(Text)).toHaveAnimatedStyle({ transform: [{ perspective: 1200 }, { rotateY: '90deg' }] })
  expect(warn.mock.calls).toEqual([['cube-rotate tumble needs parts:cube']])
})

it.each([
  ['disable', 'front'], ['crossfade', 'front'], ['shorten', 'left'],
])('respects reduced motion with rm:%s', (policy, key) => {
  answerOs(true)
  const { tree, measure, seek } = scene(`cube-rotate parts:cube 1000ms linear rm:${policy}`)
  measure()
  seek(1)
  expectVisible(tree, [key])
})

it('keeps the projection closure on the UI thread', () => {
  for (const fn of [cubePoses, planeBasis, projectBasis, projectPlane]) {
    expect(fn).toHaveProperty('__workletHash', expect.any(Number))
  }
  const captured = Object.values((cubePoses as unknown as { __closure: object }).__closure)
  expect(captured.find((value) => value?.name === 'orientFace')).toHaveProperty('__workletHash', expect.any(Number))
})
