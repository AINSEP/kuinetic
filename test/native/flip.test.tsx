import { useLayoutEffect } from 'react'
import type { ReactElement } from 'react'
import { Button, Text, View } from 'react-native'
import { act, create } from 'react-test-renderer'
import type { ReactTestRenderer } from 'react-test-renderer'
import * as worklets from 'react-native-worklets'
import { Kui, useKui } from '../../src/native/index'
import type { KuiController } from '../../src/native/index'
import { compileDeclaration } from '../../src/native/compile/index'
import { isBack, turnTransform } from '../../src/native/spatial/flip'
import { normalizeFx } from '../../src/shared/fx'
import { answerOs } from './os'

const mockFrames = new Set<{ read(info: { timeSincePreviousFrame: number }): void; active: boolean }>()
jest.mock('react-native-reanimated', () => {
  const actual = jest.requireActual('react-native-reanimated')
  const { useRef } = jest.requireActual('react')
  return Object.assign({ __esModule: true }, actual, {
    useFrameCallback: (read: (info: object) => void) => {
      const frame = useRef({ read, active: false, setActive(active: boolean) { this.active = active } }).current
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

function advance(ms: number) {
  act(() => {
    for (const frame of mockFrames) if (frame.active) frame.read({ timeSincePreviousFrame: ms })
  })
}

const parts = {
  front: <Button title="Front action" onPress={() => {}} />,
  back: <Button title="Back action" onPress={() => {}} />,
}
const compile = (fx: string) => compileDeclaration(normalizeFx(fx))
const paint = (tree: ReactTestRenderer) => tree.root.findAllByType(View).find(({ props }) => props.testID === 'paint')!
const faces = (tree: ReactTestRenderer) => tree.root.findAllByType(View).filter(({ props }) => props.jestAnimatedProps?.value.accessibilityElementsHidden !== undefined)
const control = (tree: ReactTestRenderer) => tree.root.findAllByType(Button).find(({ props }) => props.title === 'Flip card')!
const press = (tree: ReactTestRenderer) => act(() => control(tree).props.onPress())

function controlled(fx: string, card = false) {
  let motion!: KuiController
  function Scene() {
    const run = useKui(fx)
    useLayoutEffect(() => { motion = run }, [run])
    return <Kui motion={run} testID="paint" parts={card ? parts : undefined}><Text>Caption</Text></Kui>
  }
  const tree = mount(<Scene />)
  return { tree, motion, seek: (value: number) => act(() => motion.seek(value)) }
}

it.each([
  ['flip-in-x', 'rotateX', ['90deg', '45deg', '0deg']],
  ['flip-in-y angle:0.25turn perspective:600px', 'rotateY', ['90deg', '45deg', '0deg']],
  ['flip-out-x angle:-100grad', 'rotateX', ['0deg', '-45deg', '-90deg']],
  ['flip-out-y', 'rotateY', ['0deg', '45deg', '90deg']],
  ['card-flip-x', 'rotateX', ['0deg', '180deg', '360deg']],
  ['card-flip-y angle:120deg', 'rotateY', ['0deg', '60deg', '120deg']],
] as const)('[preset %s] paints the shared perspective and endpoint direction for', (fx, axis, [from, middle, to]) => {
  const scene = controlled(`${fx} 1000ms linear`)
  for (const [progress, expected] of [[0, from], [0.5, middle], [1, to]] as const) {
    scene.seek(progress)
    expect(paint(scene.tree)).toHaveAnimatedStyle({ transform: [
      { perspective: fx.includes('600px') ? 600 : 1200 }, { [axis]: expected },
    ] })
  }
})

it('[preset book-page-turn,fold-panel] holds the book’s left-edge hinge at x=0 and unfolds around the top edge', () => {
  const book = controlled('book-page-turn linear')
  book.seek(0.5)
  // On a 200px page this origin is x=0 (100px left of center). The pivot itself has zero Z displacement.
  expect(paint(book.tree)).toHaveAnimatedStyle({
    transformOrigin: 'left center', transform: [{ perspective: 1200 }, { rotateY: '-80deg' }],
  })
  expect(book.motion.elapsed.value).toBe(450)
  book.seek(1)
  expect(paint(book.tree)).toHaveAnimatedStyle({ transformOrigin: 'left center', transform: [{ perspective: 1200 }, { rotateY: '-160deg' }] })
  const fold = controlled('fold-panel 1000ms linear')
  fold.seek(0.25)
  expect(paint(fold.tree)).toHaveAnimatedStyle({
    transformOrigin: 'center top', transform: [{ perspective: 1200 }, { rotateX: '-67.5deg' }],
  })
})

it('hands off consecutive turns while composing the ordinary style channels', () => {
  const scene = controlled('fade-in 1000ms linear, flip-in-x 500ms linear at:with, flip-out-y 500ms linear at:after')
  scene.seek(0.25)
  expect(paint(scene.tree)).toHaveAnimatedStyle({ opacity: 0.25, transform: [{ perspective: 1200 }, { rotateX: '45deg' }] })
  scene.seek(0.75)
  expect(paint(scene.tree)).toHaveAnimatedStyle({ opacity: 0.75, transform: [{ perspective: 1200 }, { rotateY: '45deg' }] })
})

function expectFaces(tree: ReactTestRenderer, visible: number | null) {
  const both = faces(tree)
  expect(both).toHaveLength(2)
  both.forEach((face, index) => {
    const eligible = index === visible
    expect(face.props.jestAnimatedProps.value).toMatchObject({
      pointerEvents: eligible ? 'auto' : 'none', accessibilityElementsHidden: !eligible, importantForAccessibility: eligible ? 'auto' : 'no-hide-descendants',
    })
  })
}

it('[preset flip-card] hands input and accessibility to the only painted face at 89°, 90° and 91°', () => {
  const { tree, seek, motion } = controlled('flip-card 180ms linear', true)
  expectFaces(tree, 0)
  seek(89 / 180)
  expectFaces(tree, 0)
  expect(faces(tree)[0]).toHaveAnimatedStyle({ opacity: 1, transform: [{ perspective: 1600 }, { rotateY: '-89deg' }] })
  seek(0.5)
  expectFaces(tree, null)
  for (const face of faces(tree)) expect(face).toHaveAnimatedStyle({ opacity: 0 })
  seek(91 / 180)
  expectFaces(tree, 1)
  expect(faces(tree)[1]).toHaveAnimatedStyle({ opacity: 1, transform: [{ perspective: 1600 }, { rotateY: '89deg' }] })
  seek(1)
  expect(faces(tree)[1]).toHaveAnimatedStyle({ transform: [{ perspective: 1600 }, { rotateY: '0deg' }] })
  expect(tree.root.findAllByType(Button).map(({ props }) => props.title)).toEqual(['Front action', 'Back action', 'Flip card'])
  expect(tree.root.findAllByType(Text).map(({ props }) => props.children)).toContain('Caption')
  act(() => { motion.samples.value = [] })
  expectFaces(tree, 0)
})

it('keeps face accessibility on the painted side with a stalled JS queue and reversal', () => {
  const { tree, motion } = controlled('flip-card 180ms linear', true)
  const delayed: (() => void)[] = []
  jest.mocked(worklets.scheduleOnRN).mockImplementation((fn: (...args: unknown[]) => void, ...args: unknown[]) => {
    delayed.push(() => fn(...args))
  })
  press(tree)
  advance(89)
  expectFaces(tree, 0)
  advance(2)
  expectFaces(tree, 1)
  act(() => motion.reverse())
  advance(2)
  expectFaces(tree, 0)
  act(() => delayed.splice(0).forEach((callback) => callback()))
  expectFaces(tree, 0)
})

it('waits for the accessible control and reverses at 60% without jumping on the first frame', () => {
  const tree = mount(<Kui fx="flip-card 1000ms linear perspective:800px" parts={parts} />)
  advance(1000)
  expectFaces(tree, 0)
  press(tree)
  advance(600)
  const pose = { opacity: 1, transform: [{ perspective: 800 }, { rotateY: '72deg' }] }
  expect(faces(tree)[1]).toHaveAnimatedStyle(pose)
  press(tree)
  advance(0)
  expect(faces(tree)[1]).toHaveAnimatedStyle(pose)
  advance(200)
  expectFaces(tree, 0)
  expect(faces(tree)[0]).toHaveAnimatedStyle({ transform: [{ perspective: 800 }, { rotateY: '-72deg' }] })
  advance(400)
  expect(faces(tree)[0]).toHaveAnimatedStyle({ transform: [{ perspective: 800 }, { rotateY: '0deg' }] })
})

it('uses the controller’s direction after a seek, external reverse and pause', () => {
  const { tree, motion, seek } = controlled('flip-card 1000ms linear', true)
  seek(0.6)
  act(() => motion.reverse())
  press(tree)
  advance(200)
  expectFaces(tree, 0)
  act(() => motion.reverse())
  advance(200)
  expectFaces(tree, 1)
  press(tree)
  advance(600)
  expectFaces(tree, 0)
})

it('allows a zero-duration switch immediately in both directions', () => {
  const tree = mount(<Kui fx="flip-card 0ms" parts={parts} />)
  expectFaces(tree, 0)
  press(tree)
  expectFaces(tree, 1)
  advance(20)
  press(tree)
  expectFaces(tree, 0)
})

it('honors the authored delay on an instant turn and holds the back until the reverse reaches that point', () => {
  const { tree, seek } = controlled('flip-card 0ms 40ms, fade-in 100ms at:with', true)
  seek(0.2)
  expectFaces(tree, 0)
  seek(1)
  expectFaces(tree, 1)
  press(tree)
  advance(90)
  expectFaces(tree, 1)
  advance(10)
  expectFaces(tree, 0)
})

it('switches both ways with reduced motion without waiting for a frame', () => {
  answerOs(true)
  const tree = mount(<Kui fx="flip-card 1000ms" parts={parts} />)
  expectFaces(tree, 0)
  press(tree)
  expectFaces(tree, 1)
  press(tree)
  expectFaces(tree, 0)
})

it.each([
  ['hover', 0, 1],
  ['hover-latch', 1, 1],
  ['hover-toggle', 1, 0],
] as const)('supports %s on a hovering pointer and keeps a touch control', (trigger, afterLeave, afterReturning) => {
  const tree = mount(<Kui fx={`flip-card 100ms linear trigger:${trigger}`} parts={parts} />)
  const stage = tree.root.findAllByType(View).find(({ props }) => props.onPointerEnter)!
  const event = (edge: 'onPointerEnter' | 'onPointerLeave', pointerType: string) =>
    act(() => stage.props[edge]?.({ nativeEvent: { pointerType } }))
  event('onPointerEnter', 'touch')
  advance(100)
  expectFaces(tree, 0)
  event('onPointerEnter', 'mouse')
  advance(100)
  expectFaces(tree, 1)
  event('onPointerLeave', 'mouse')
  advance(100)
  expectFaces(tree, afterLeave)
  event('onPointerEnter', 'mouse')
  advance(100)
  expectFaces(tree, afterReturning)
  press(tree)
  advance(100)
  expectFaces(tree, 1 - afterReturning)
})

it('honors explicit load, then lets the control flip back and suppresses both face targets during exit', () => {
  const scene = (present: boolean) => <Kui fx="flip-card 100ms linear on:load trigger:hover" parts={parts} present={present} />
  const tree = mount(scene(true))
  advance(100)
  expectFaces(tree, 1)
  press(tree)
  advance(100)
  expectFaces(tree, 0)
  press(tree)
  advance(75)
  act(() => tree.update(scene(false)))
  expectFaces(tree, null)
  expect(control(tree).props.disabled).toBe(true)
  const stage = tree.root.findAllByType(View).find(({ props }) => props.onPointerEnter)!
  act(() => stage.props.onPointerEnter({ nativeEvent: { pointerType: 'mouse' } }))
  advance(75)
  expect(faces(tree)).toHaveLength(0)
})

it('removes an untouched card without starting a reverse from the back face', () => {
  const exited = jest.fn()
  const scene = (present: boolean) => <Kui fx="flip-card" parts={parts} present={present} onExited={exited} />
  const tree = mount(scene(true))
  expectFaces(tree, 0)
  act(() => tree.update(scene(false)))
  expect(faces(tree)).toHaveLength(0)
  expect(exited).toHaveBeenCalledTimes(1)
})

it('diagnoses missing back content and preserves ordinary host children', () => {
  const warn = jest.fn()
  const tree = mount(<Kui.Provider reporter={{ warn }}>
    <Kui fx="flip-card" parts={{ front: <Text>Front</Text>, back: null }}><Text>Fallback</Text></Kui>
  </Kui.Provider>)
  expect(warn.mock.calls).toEqual([['"flip-card": missing required parts: "back"']])
  expect(faces(tree)).toHaveLength(0)
  expect(tree.root.findByType(Text).props.children).toBe('Fallback')
})

it.each([
  ['flip-in-x perspective:2rem', 'perspective'],
  ['fold-panel perspective:50%', 'perspective'],
  ['flip-card perspective:0px', 'perspective'],
  [`book-page-turn perspective:${'9'.repeat(40)}px`, 'perspective'],
  [`book-page-turn angle:${'9'.repeat(40)}deg`, 'angle'],
])('reports an unusable native %s', (fx, parameter) => {
  expect(compile(fx).steps[0]).toMatchObject({
    support: 'unsupported', bindingProblems: [expect.stringContaining(`parameter "${parameter}" must be`)],
  })
})

it('reports spatial declarations on timelines with no driver', () => {
  const warn = jest.fn()
  mount(<Kui.Provider reporter={{ warn }}>
    <Kui fx="book-page-turn timeline:view" />
    <Kui fx="flip-card timeline:scroll" parts={parts} />
  </Kui.Provider>)
  expect(warn.mock.calls.flat()).toEqual(expect.arrayContaining([
    '"book-page-turn": timeline:view has no native spatial driver',
    '"flip-card": timeline:scroll has no native spatial driver',
  ]))
})

it('keeps the UI-thread transform and second edge-on crossover worklet-safe', () => {
  expect(isBack(-269)).toBe(true)
  expect(isBack(-270)).toBeNull()
  expect(isBack(-271)).toBe(false)
  for (const worklet of [isBack, turnTransform]) expect(worklet).toHaveProperty('__workletHash', expect.any(Number))
})
