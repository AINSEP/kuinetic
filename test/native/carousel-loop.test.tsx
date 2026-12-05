import { Button, I18nManager, Text, View } from 'react-native'
import type { PanGesture } from 'react-native-gesture-handler'
import { createGestureController, getByGestureTestId } from 'react-native-gesture-handler/jest-utils'
import * as reanimated from 'react-native-reanimated'
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer'
import * as worklets from 'react-native-worklets'
import { Kui } from '../../src/native/index'
import type { KuiCarouselProps } from '../../src/native/index'
import { loopTranslation } from '../../src/native/carousel/loop'
import { recycleShift } from '../../src/shared/carousel/loop'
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

const { getAnimatedStyle } = reanimated as unknown as { getAnimatedStyle(component: object): Record<string, unknown> }
const keys = ['a', 'b', 'c']
const pending: (() => void)[] = []
const change = jest.fn()
const warn = jest.fn()
const reporter = { warn }
let tree: ReactTestRenderer

beforeEach(() => {
  jest.useFakeTimers()
  change.mockClear()
  warn.mockClear()
  mockFrames.clear()
  jest.spyOn(worklets, 'scheduleOnUI').mockImplementation((fn: (...args: unknown[]) => void, ...args: unknown[]) => fn(...args))
  jest.spyOn(worklets, 'scheduleOnRN').mockImplementation((fn: (...args: unknown[]) => void, ...args: unknown[]) => {
    pending.push(() => fn(...args))
  })
})

afterEach(() => {
  act(() => tree.unmount())
  pending.length = 0
  jest.restoreAllMocks()
  jest.useRealTimers()
})

function frame(ms: number) {
  act(() => {
    for (const frame of mockFrames) if (frame.active) frame.read({ timeSincePreviousFrame: ms })
    jest.runOnlyPendingTimers()
  })
}

function deliver() {
  act(() => pending.splice(0).forEach((callback) => callback()))
}

function settle(ms: number) {
  frame(ms)
  deliver()
}

function deck(props: Partial<KuiCarouselProps<string>>, provider: boolean) {
  const carousel = <Kui.Carousel fx="carousel-loop 100ms ease:linear controls:auto" data={keys} keyExtractor={(key) => key}
    renderItem={({ item }) => <Text>{item}</Text>} testID="loop" inputs={{ onActiveIndexChange: change }} {...props} />
  return provider ? <Kui.Provider reporter={reporter}>{carousel}</Kui.Provider> : carousel
}

function mount(props: Partial<KuiCarouselProps<string>> = {}, width = 80, provider = true) {
  act(() => { tree = create(deck(props, provider)) })
  if (width) layout(width)
  return (next: Partial<KuiCarouselProps<string>>) => act(() => tree.update(deck(next, provider)))
}

const cards = () => tree.root.findAllByType(View).filter(({ props }) => props.accessibilityElementsHidden !== undefined)
const active = () => cards().find(({ props }) => !props.accessibilityElementsHidden)?.findByType(Text).props.children
const offsets = () => cards().map((card) => getAnimatedStyle(card).transform)
const button = (title: string) => tree.root.findAllByType(Button).find((item) => item.props.title === title)!
const press = (title: string) => act(() => button(title).props.onPress())
const gesture = () => getByGestureTestId('loop-swipe') as PanGesture

function grab(translationX = 0) {
  const pan = createGestureController(gesture())
  act(() => { pan.begin(); pan.activate(); pan.update({ translationX }) })
  return pan
}

function measure(node: ReactTestInstance, width: number) {
  act(() => node.props.onLayout({ nativeEvent: { layout: { width, height: 64, x: 0, y: 0 } } }))
}

function viewport(width: number) {
  measure(tree.root.findAllByType(View).find(({ props }) => Array.isArray(props.style) && props.style[0]?.gap === 10)!, width)
}

function layout(width: number) {
  viewport(width)
  const views = cards()
  for (const [index, cardWidth] of [80, 140, 100].entries()) measure(views[index]!, cardWidth)
}

function checkOffsets(x: number, y: number, z: number) {
  expect(offsets()).toEqual([[{ translateX: x }], [{ translateX: y }], [{ translateX: z }]])
}

it('measures 120 and 130 point centre advances and crosses the 100-point seam without moving visible cards between cycles', () => {
  mount({}, 0)
  checkOffsets(0, 0, 0)
  expect(gesture().config.enabled).toBe(false)
  layout(80)
  checkOffsets(0, 0, -350)
  press('Next')
  frame(50)
  checkOffsets(-60, -60, -410)
  measure(cards()[2]!, 100)
  settle(50)
  press('Next')
  frame(50)
  checkOffsets(165, -185, -185)
  settle(50)
  press('Next')
  frame(40)
  // A remains visible as B recycles while offscreen, and C continues left by the same 10 points.
  checkOffsets(60, -290, -290)
  frame(10)
  checkOffsets(50, 50, -300)
  frame(50)
  checkOffsets(0, 0, -350)
  deliver()
  checkOffsets(0, 0, -350)
  expect(active()).toBe('a')
  expect(change.mock.calls).toEqual([[1], [2], [0]])
  expect(loopTranslation).toHaveProperty('__closure', expect.arrayContaining([recycleShift]))
  expect(recycleShift).toHaveProperty('__workletHash', expect.any(Number))
})

it('[preset carousel-loop] bounds both ends when coverage is one point short, and recomputes when the viewport resizes', () => {
  mount({ fx: { effect: 'carousel-loop', duration: 0, controls: 'arrows' } }, 81)
  checkOffsets(0.5, 0.5, 0.5)
  expect(button('Previous').props.disabled).toBe(true)
  press('Previous')
  press('Next')
  press('Next')
  checkOffsets(-249.5, -249.5, -249.5)
  expect(button('Next').props.disabled).toBe(true)
  press('Next')
  const pan = grab(-100)
  act(() => pan.end({ velocityX: -500 }))
  deliver()
  expect(active()).toBe('c')
  viewport(80)
  expect(button('Next').props.disabled).toBe(false)
  press('Next')
  expect(change.mock.calls).toEqual([[1], [2], [0]])
})

it('follows the pointer in pixels, settles from the release position and snaps back on cancellation', () => {
  mount()
  const pan = grab(-85)
  checkOffsets(-85, -85, -85)
  act(() => pan.end())
  deliver()
  checkOffsets(-85, -85, -85)
  frame(50)
  checkOffsets(-102.5, -102.5, -102.5)
  settle(50)
  expect(active()).toBe('b')
  const canceled = grab(-30)
  act(() => canceled.cancel({ velocityX: -500 }))
  deliver()
  settle(100)
  checkOffsets(-120, -120, -120)
  expect(change.mock.calls).toEqual([[1]])
})

it('mirrors physical swipes in RTL and silently keeps the active key through reorder and removal', () => {
  const constants = I18nManager.getConstants()
  const rtl = jest.spyOn(I18nManager, 'getConstants').mockReturnValue({ ...constants, isRTL: false })
  const props = { 'data-kui': [{ effect: 'carousel-loop' as const, duration: 0, controls: 'arrows' as const }] }
  const update = mount(props)
  function swipe(velocityX: number) {
    const pan = grab()
    act(() => pan.end({ velocityX }))
    deliver()
  }
  swipe(-500)
  expect(active()).toBe('b')
  rtl.mockReturnValue({ ...constants, isRTL: true })
  update(props)
  checkOffsets(120, 120, 120)
  swipe(-500)
  expect(active()).toBe('a')
  swipe(500)
  update({ ...props, data: ['c', 'a', 'b'] })
  expect(active()).toBe('b')
  update({ ...props, data: ['a', 'b'] })
  expect(active()).toBe('b')
  expect(change.mock.calls).toEqual([[1], [0], [1]])
})

it('starts interrupted navigation at the shown pixel and drops an obsolete drag release on resize', () => {
  const update = mount()
  press('Next')
  frame(50)
  update({ data: [...keys], keyExtractor: (key) => key })
  checkOffsets(-60, -60, -410)
  press('Next')
  checkOffsets(-60, -60, -410)
  frame(50)
  checkOffsets(-155, -155, -155)
  settle(50)
  expect(change.mock.calls).toEqual([[2]])
  const pan = grab(-85)
  act(() => pan.end())
  viewport(120)
  deliver()
  expect(active()).toBe('c')
  expect(change.mock.calls).toEqual([[2]])
})

it('bounds an animated transition and clears a live drag when the viewport changes', () => {
  mount({}, 81)
  press('Next')
  frame(50)
  checkOffsets(-59.5, -59.5, -59.5)
  viewport(82)
  checkOffsets(-119, -119, -119)
  settle(50)
  expect(active()).toBe('b')
  const pan = grab(-90)
  checkOffsets(-209, -209, -209)
  viewport(83)
  act(() => { pan.update({ translationX: -100 }); pan.end() })
  deliver()
  checkOffsets(-118.5, -118.5, -118.5)
  expect(change.mock.calls).toEqual([[1]])
})

it('picks up a released drag before delivery and ignores its stale snap', () => {
  mount()
  const pan = grab(-85)
  act(() => pan.end())
  const regrab = grab(25)
  deliver()
  checkOffsets(-60, -60, -410)
  expect(active()).toBe('a')
  act(() => regrab.cancel())
  deliver()
  settle(100)
  checkOffsets(0, 0, -350)
  expect(change).not.toHaveBeenCalled()
})

it('clears the drag when reduced motion immediately settles on the same key', () => {
  answerOs(true)
  mount({ fx: 'carousel-loop 100ms rm:disable' })
  const pan = grab(-30)
  checkOffsets(-30, -30, -380)
  act(() => pan.cancel())
  deliver()
  checkOffsets(0, 0, -350)
  expect(change).not.toHaveBeenCalled()
})

it('preserves single and empty decks without a gesture root', () => {
  const update = mount({ data: [], testID: undefined }, 0, false)
  viewport(120)
  expect(active()).toBeUndefined()
  update({ data: ['b'] })
  measure(cards()[0]!, 140)
  expect(active()).toBe('b')
  expect(button('Next')).toBeUndefined()
  expect(offsets()).toEqual([[{ translateX: -10 }]])
})

it('warns about unsupported loop shapes and respects grab:false on a flat row', () => {
  const update = mount({ fx: 'carousel-loop shape:line' }, 0)
  expect(warn).toHaveBeenCalledWith('carousel-loop: only shape:row is supported here')
  update({ fx: 'carousel-loop grab:false' })
  layout(80)
  expect(gesture().config.enabled).toBe(false)
})
