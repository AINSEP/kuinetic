import { useEffect } from 'react'
import type { ReactElement } from 'react'
import { AccessibilityInfo, AppState, Button, Dimensions, FlatList, I18nManager, ScrollView, Text, View } from 'react-native'
import type { EmitterSubscription } from 'react-native'
import type { PanGesture } from 'react-native-gesture-handler'
import { createGestureController, getByGestureTestId } from 'react-native-gesture-handler/jest-utils'
import * as reanimated from 'react-native-reanimated'
import { act, create } from 'react-test-renderer'
import type { ReactTestRenderer } from 'react-test-renderer'
import * as worklets from 'react-native-worklets'
import { Kui, useKui } from '../../src/native/index'
import type { KuiCarouselProps, KuiController } from '../../src/native/index'
import { carouselStyle } from '../../src/native/carousel/poses'
import { compileDeclaration } from '../../src/native/compile/index'
import { normalizeFx } from '../../src/shared/fx'
import type { Measurable } from '../../src/native/visibility'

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
const rafs = new Map<number, Parameters<typeof globalThis.requestAnimationFrame>[0]>()
const pending: (() => void)[] = []
const warn = jest.fn()
const reporter = { warn }
const view = (View as unknown as { prototype: Measurable }).prototype
const { getAnimatedStyle } = reanimated as unknown as { getAnimatedStyle(component: object): Record<string, unknown> }
let reduced = false
let changeMotion: (value: boolean) => void
let changeApp: Parameters<typeof AppState.addEventListener>[1]
let top = 0

beforeEach(() => {
  jest.useFakeTimers({ doNotFake: ['requestAnimationFrame', 'cancelAnimationFrame'] })
  mockFrames.clear()
  warn.mockClear()
  top = 0
  reduced = false
  let raf = 0
  jest.spyOn(globalThis, 'requestAnimationFrame').mockImplementation((callback) => {
    rafs.set(++raf, callback)
    return raf
  })
  jest.spyOn(globalThis, 'cancelAnimationFrame').mockImplementation((id) => {
    if (id != null) rafs.delete(id)
  })
  jest.spyOn(Dimensions, 'get').mockReturnValue({ width: 100, height: 100, scale: 1, fontScale: 1 })
  jest.spyOn(view, 'measureInWindow').mockImplementation((read) => read(0, top, 100, 40))
  jest.spyOn(AccessibilityInfo, 'addEventListener').mockImplementation(((_: string, listener: typeof changeMotion) => {
    changeMotion = listener
    listener(reduced)
    return { remove() {} } as EmitterSubscription
  }) as typeof AccessibilityInfo.addEventListener)
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_, listener) => {
    changeApp = listener
    return { remove() {} } as EmitterSubscription
  })
  jest.spyOn(worklets, 'scheduleOnUI').mockImplementation((fn: (...args: unknown[]) => void, ...args: unknown[]) => fn(...args))
  jest.spyOn(worklets, 'scheduleOnRN').mockImplementation((fn: (...args: unknown[]) => void, ...args: unknown[]) => {
    pending.push(() => fn(...args))
  })
})

afterEach(() => {
  act(() => trees.forEach((tree) => tree.unmount()))
  trees.clear()
  rafs.clear()
  pending.length = 0
  jest.restoreAllMocks()
  jest.useRealTimers()
})

const keys = ['a', 'b', 'c']
const keyExtractor = (item: string) => item
const wait = (ms: number) => act(() => jest.advanceTimersByTime(ms))

function deck(props: Partial<KuiCarouselProps<string>> = {}) {
  return <Kui.Carousel data={keys} keyExtractor={keyExtractor} renderItem={({ item }) => <Text>{item}</Text>} testID="deck" {...props} />
}

function measure() {
  const read = [...rafs.values()]
  rafs.clear()
  act(() => read.forEach((callback) => callback(0)))
}

function frame(ms: number) {
  act(() => {
    for (const frame of mockFrames) if (frame.active) frame.read({ timeSincePreviousFrame: ms })
  })
}

function deliver() {
  act(() => pending.splice(0).forEach((callback) => callback()))
}

function mount(element: ReactElement, provider = true) {
  let tree!: ReactTestRenderer
  const update = (node: ReactElement, focused = true) => provider
    ? <Kui.Provider reporter={reporter} focused={focused}>{node}</Kui.Provider>
    : node
  act(() => { tree = create(update(element)) })
  trees.add(tree)
  const slides = () => tree.root.findAllByType(View).filter(({ props }) => props.accessibilityElementsHidden !== undefined)
  const buttons = () => tree.root.findAllByType(Button)
  const dots = () => tree.root.findAll(({ props }) => props.accessibilityState?.selected !== undefined && typeof props.onPress === 'function')
  return {
    tree, slides, buttons, dots,
    active: () => slides().filter(({ props }) => !props.accessibilityElementsHidden).map((s) => s.findByType(Text).props.children),
    press: (title: string) => act(() => buttons().find((b) => b.props.title === title)!.props.onPress()),
    update: (node: ReactElement, focused = true) => act(() => tree.update(update(node, focused))),
    layout: (y: number) => {
      top = y
      const viewport = tree.root.findAllByType(View).find(({ props }) => props.collapsable === false && props.onLayout)!
      act(() => viewport.props.onLayout())
      measure()
    },
  }
}

it('has no active slide when empty and no advancing controls or timer with one keyed item', () => {
  const timer = jest.spyOn(globalThis, 'setTimeout')
  const change = jest.fn()
  const props = { fx: 'carousel autoplay:2s', inputs: { onActiveIndexChange: change } }
  const carousel = mount(deck({ ...props, data: [] }))
  expect(carousel.active()).toEqual([])
  carousel.update(deck({ ...props, data: ['b'] }))
  expect(carousel.active()).toEqual(['b'])
  expect(carousel.buttons()).toEqual([])
  expect(carousel.dots()).toEqual([])
  expect(getByGestureTestId('deck-swipe').config.enabled).toBe(false)
  measure()
  expect(view.measureInWindow).not.toHaveBeenCalled()
  wait(8000)
  expect(timer.mock.calls.some(([, delay]) => delay === 2000)).toBe(false)
  expect(change).not.toHaveBeenCalled()
})

it('uses bare carousel as slide with a 500 ms default and hides inactive slide interactions', () => {
  const change = jest.fn()
  const carousel = mount(deck({ fx: 'carousel ease:linear', inputs: { onActiveIndexChange: change } }), false)
  expect(carousel.active()).toEqual(['a'])
  expect(carousel.dots().map((dot) => dot.props.accessibilityState.selected)).toEqual([true, false, false])
  expect(carousel.slides().map(({ props }) => [props.pointerEvents, props.importantForAccessibility])).toEqual([
    ['auto', 'auto'], ['none', 'no-hide-descendants'], ['none', 'no-hide-descendants'],
  ])
  carousel.press('Next')
  frame(250)
  expect(carousel.slides().map((slide) => getAnimatedStyle(slide).transform)).toEqual([
    [{ translateX: '-50%' }], [{ translateX: '50%' }], [{ translateX: '150%' }],
  ])
  frame(249)
  deliver()
  expect(change).not.toHaveBeenCalled()
  frame(1)
  deliver()
  expect(change.mock.calls).toEqual([[1]])
  expect(carousel.active()).toEqual(['b'])
  expect(carousel.dots().map((dot) => dot.props.accessibilityState.selected)).toEqual([false, true, false])
  expect(carousel.slides().map((slide) => getAnimatedStyle(slide).transform)).toEqual([
    [{ translateX: '-100%' }], [{ translateX: '0%' }], [{ translateX: '100%' }],
  ])
  expect(carouselStyle).toHaveProperty('__workletHash', expect.any(Number))
})

it('[preset carousel-fade] takes data-kui over fx, fades with a flat-object step, and supports dot navigation', () => {
  const carousel = mount(deck({
    fx: 'carousel-slide',
    'data-kui': [{ effect: 'carousel-fade', duration: 200, ease: 'linear', controls: 'dots' }],
  }))
  expect(warn.mock.calls).toEqual([['both `fx` and `data-kui` are set: `data-kui` wins']])
  expect(carousel.buttons()).toEqual([])
  act(() => carousel.dots()[0]!.props.onPress())
  expect(carousel.active()).toEqual(['a'])
  act(() => carousel.dots()[2]!.props.onPress())
  frame(50)
  expect(carousel.slides().map((slide) => getAnimatedStyle(slide).opacity)).toEqual([0.75, 0, 0.25])
  frame(150)
  deliver()
  expect(carousel.active()).toEqual(['c'])
  expect(carousel.slides().map((slide) => getAnimatedStyle(slide).opacity)).toEqual([0, 0, 1])
})

it('keeps the active key and mounted content through reordering, and clamps when the active key is removed', () => {
  const mountItem = jest.fn()
  const change = jest.fn()
  function Card({ item }: Readonly<{ item: string }>) {
    useEffect(() => { mountItem(item) }, [item])
    return <Text>{item}</Text>
  }
  const props = {
    fx: 'carousel-slide duration:0ms controls:arrows',
    renderItem: ({ item }: { item: string }) => <Card item={item} />,
    inputs: { onActiveIndexChange: change },
  }
  const carousel = mount(deck(props))
  expect(carousel.dots()).toEqual([])
  carousel.press('Next')
  expect(carousel.active()).toEqual(['b'])
  carousel.update(deck({ ...props, data: ['c', 'a', 'b'] }))
  expect(carousel.active()).toEqual(['b'])
  expect(mountItem.mock.calls).toEqual([['a'], ['b'], ['c']])
  carousel.update(deck({ ...props, data: ['c', 'a'] }))
  expect(carousel.active()).toEqual(['a'])
  carousel.press('Next')
  expect(carousel.active()).toEqual(['c'])
  carousel.press('Previous')
  expect(carousel.active()).toEqual(['a'])
  expect(change.mock.calls).toEqual([[1], [0], [1]])
})

it('disables 500 ms autoplay with hidden controls', () => {
  const change = jest.fn()
  const carousel = mount(deck({ fx: 'carousel autoplay:500ms controls:none swipe:false', inputs: { onActiveIndexChange: change } }))
  measure()
  wait(10000)
  expect(carousel.active()).toEqual(['a'])
  expect(carousel.buttons()).toEqual([])
  expect(carousel.dots()).toEqual([])
  expect(change).not.toHaveBeenCalled()
  expect(warn.mock.calls).toEqual([
    ['slideshow autoplay: minimum is 2s; clamped to 2s'],
    ['slideshow autoplay needs a pause control; autoplay is disabled with authored or hidden controls'],
  ])
  expect(getByGestureTestId('deck-swipe').config.enabled).toBe(false)
})

it('holds autoplay offscreen and under pause, resets on resume, and still lets Next navigate', () => {
  const change = jest.fn()
  const props = { fx: 'carousel-slide duration:0ms autoplay:500ms', inputs: { onActiveIndexChange: change } }
  top = 100
  const carousel = mount(deck(props))
  measure()
  wait(6000)
  expect(change).not.toHaveBeenCalled()
  carousel.layout(0)
  wait(1999)
  expect(change).not.toHaveBeenCalled()
  wait(1)
  expect(change.mock.calls).toEqual([[1]])
  carousel.press('Pause slideshow')
  wait(6000)
  carousel.press('Next')
  expect(change.mock.calls).toEqual([[1], [2]])
  carousel.press('Play slideshow')
  carousel.update(deck({ ...props, paused: true }))
  wait(6000)
  expect(change.mock.calls).toEqual([[1], [2]])
  carousel.press('Next')
  carousel.update(deck(props))
  wait(2000)
  wait(2000)
  expect(change.mock.calls).toEqual([[1], [2], [0], [1], [2]])
})

it('lets reduced motion navigate manually and ignores a timer queued before a background event commits', () => {
  const change = jest.fn()
  const props = { fx: 'carousel-fade 500ms autoplay:2s rm:disable', inputs: { onActiveIndexChange: change } }
  const carousel = mount(deck(props))
  measure()
  act(() => {
    changeApp('background')
    jest.advanceTimersByTime(2000)
  })
  expect(change).not.toHaveBeenCalled()
  act(() => {
    changeApp('active')
    changeMotion(true)
  })
  wait(6000)
  expect(carousel.active()).toEqual(['a'])
  const ui: (() => void)[] = []
  jest.mocked(worklets.scheduleOnUI).mockImplementationOnce((fn: (...args: unknown[]) => void, ...args: unknown[]) => {
    ui.push(() => fn(...args))
  })
  carousel.press('Next')
  expect(carousel.active()).toEqual(['b'])
  expect(change.mock.calls).toEqual([[1]])
  act(() => ui.forEach((write) => write()))
  act(() => changeMotion(false))
  act(() => {
    changeMotion(true)
    jest.advanceTimersByTime(2000)
  })
  expect(change.mock.calls).toEqual([[1]])
})

it('uses a short fade for rm:crossfade on a reduced-motion slide deck', () => {
  reduced = true
  const change = jest.fn()
  const carousel = mount(deck({ fx: 'carousel-slide 800ms ease:linear rm:crossfade', inputs: { onActiveIndexChange: change } }))
  carousel.press('Next')
  frame(50)
  expect(carousel.slides().map((slide) => getAnimatedStyle(slide).opacity)).toEqual([0.75, 0.25, 0])
  expect(carousel.slides().map((slide) => getAnimatedStyle(slide).transform)).toEqual([
    [{ translateX: '0%' }], [{ translateX: '0%' }], [{ translateX: '0%' }],
  ])
  frame(150)
  deliver()
  expect(change.mock.calls).toEqual([[1]])
})

it('starts autoplay only when its FlatList row is viewable and the provider is focused', () => {
  const change = jest.fn()
  const scroll = (ScrollView as unknown as { prototype: Measurable }).prototype
  jest.spyOn(scroll, 'measureInWindow').mockImplementation((read) => read(0, 0, 100, 100))
  const list = (
    <Kui.FlatList data={['row']} keyExtractor={keyExtractor} renderItem={() => deck({
      fx: 'carousel-slide 0ms autoplay:2s', inputs: { onActiveIndexChange: change },
    })} />
  )
  const carousel = mount(list)
  const viewability = [{ item: 'row', index: 0, key: 'row', isViewable: true }]
  measure()
  wait(2000)
  expect(change).not.toHaveBeenCalled()
  act(() => carousel.tree.root.findByType(FlatList).props.onViewableItemsChanged({ viewableItems: viewability, changed: viewability }))
  carousel.update(list, false)
  wait(4000)
  expect(change).not.toHaveBeenCalled()
  carousel.update(list, true)
  measure()
  wait(2000)
  expect(change.mock.calls).toEqual([[1]])
  act(() => carousel.tree.root.findByType(FlatList).props.onViewableItemsChanged({ viewableItems: [], changed: [] }))
  wait(4000)
  expect(change.mock.calls).toEqual([[1]])
})

it('drops a queued completion after another Next and after keyed reconciliation', () => {
  const change = jest.fn()
  const props = { inputs: { onActiveIndexChange: change } }
  const carousel = mount(deck(props))
  carousel.press('Next')
  frame(500)
  expect(pending).toHaveLength(1)
  carousel.press('Next')
  expect(carousel.slides().map((slide) => getAnimatedStyle(slide).transform)).toEqual([
    [{ translateX: '-100%' }], [{ translateX: '0%' }], [{ translateX: '100%' }],
  ])
  deliver()
  expect(change).not.toHaveBeenCalled()
  frame(500)
  deliver()
  expect(change.mock.calls).toEqual([[2]])
  carousel.press('Previous')
  frame(500)
  carousel.update(deck({ ...props, data: ['b', 'a', 'c'] }))
  deliver()
  expect(carousel.active()).toEqual(['b'])
  expect(change.mock.calls).toEqual([[2]])
})

it.each([
  ['slide', 'transform', [[{ translateX: '-25%' }], [{ translateX: '75%' }], [{ translateX: '175%' }]]],
  ['fade', 'opacity', [0.75, 0.25, 0]],
] as const)('keeps the painted %s pose when Next replaces a quarter-complete passage', (transition, channel, expected) => {
  const change = jest.fn()
  const carousel = mount(deck({ fx: `carousel-${transition} 400ms ease:linear`, inputs: { onActiveIndexChange: change } }))
  const pose = () => carousel.slides().map((slide) => getAnimatedStyle(slide)[channel])
  carousel.press('Next')
  frame(100)
  expect(pose()).toEqual(expected)
  carousel.press('Next')
  expect(pose()).toEqual(expected)
  frame(400)
  deliver()
  expect(change.mock.calls).toEqual([[2]])
})

it('restores the source pose, dot and interaction on cancel and starts a fresh autoplay interval', () => {
  const change = jest.fn()
  let motion!: KuiController
  function Controlled() {
    motion = useKui('carousel-fade 400ms ease:linear autoplay:2s')
    return deck({ motion, inputs: { onActiveIndexChange: change } })
  }
  const carousel = mount(<Controlled />)
  carousel.layout(0)
  const pose = () => carousel.slides().map((slide) => getAnimatedStyle(slide).opacity)
  const dots = () => carousel.dots().map((dot) => dot.props.accessibilityState.selected)
  carousel.press('Next')
  frame(200)
  expect(pose()).toEqual([0.5, 0.5, 0])
  expect(dots()).toEqual([false, true, false])
  act(() => motion.cancel())
  expect(pose()).toEqual([1, 0, 0])
  expect(dots()).toEqual([true, false, false])
  expect(carousel.active()).toEqual(['a'])
  expect(carousel.slides().map(({ props }) => props.pointerEvents)).toEqual(['auto', 'none', 'none'])
  expect(change).not.toHaveBeenCalled()
  wait(1999)
  expect(dots()).toEqual([true, false, false])
  wait(1)
  expect(dots()).toEqual([false, true, false])
  frame(400)
  deliver()
  expect(change.mock.calls).toEqual([[1]])
})

it.each(['release', 'cancel'] as const)('keeps autoplay out of a held loop drag through %s and settle', (finish) => {
  const change = jest.fn()
  const carousel = mount(deck({ fx: 'carousel-loop 400ms ease:linear controls:auto autoplay:2s', inputs: { onActiveIndexChange: change } }))
  carousel.layout(0)
  const layout = (width: number) => ({ nativeEvent: { layout: { width, height: 40, x: 0, y: 0 } } })
  act(() => {
    carousel.tree.root.findAllByType(View).find(({ props }) => props.style?.[0]?.gap === 10)!.props.onLayout(layout(80))
    carousel.slides().forEach((slide, index) => slide.props.onLayout(layout([80, 140, 100][index]!)))
  })
  const pan = createGestureController(getByGestureTestId('deck-swipe') as PanGesture)
  const offset = () => getAnimatedStyle(carousel.slides()[0]!).transform
  wait(1500)
  act(() => { pan.begin(); pan.activate(); pan.update({ translationX: -60 }) })
  expect(offset()).toEqual([{ translateX: -60 }])
  wait(500)
  expect(carousel.active()).toEqual(['a'])
  expect(offset()).toEqual([{ translateX: -60 }])
  act(() => pan.update({ translationX: -85 }))
  expect(offset()).toEqual([{ translateX: -85 }])
  act(() => finish === 'release' ? pan.end() : pan.cancel())
  deliver()
  frame(200)
  wait(2000)
  expect(change).not.toHaveBeenCalled()
  frame(200)
  deliver()
  const index = finish === 'release' ? 1 : 0
  expect(carousel.active()).toEqual([keys[index]])
  wait(1999)
  expect(carousel.active()).toEqual([keys[index]])
  wait(1)
  expect(carousel.active()).toEqual([keys[index + 1]])
})

it('uses an attached controller to pause, seek and reverse a fade to the original slide', () => {
  const change = jest.fn()
  let motion!: KuiController
  function Controlled() {
    motion = useKui('carousel-fade 400ms ease:linear')
    return deck({ motion, inputs: { onActiveIndexChange: change } })
  }
  const carousel = mount(<Controlled />)
  carousel.press('Next')
  act(() => {
    motion.pause()
    motion.seek(0.25)
  })
  expect(carousel.slides().map((slide) => getAnimatedStyle(slide).opacity)).toEqual([0.75, 0.25, 0])
  act(() => {
    motion.reverse()
    motion.play()
  })
  frame(100)
  deliver()
  expect(carousel.active()).toEqual(['a'])
  expect(change).not.toHaveBeenCalled()
})

it('[preset carousel-slide] swipes in inline direction and mirrors both the physical offset and navigation under RTL', () => {
  const constants = I18nManager.getConstants()
  const rtl = jest.spyOn(I18nManager, 'getConstants').mockReturnValue({ ...constants, isRTL: false })
  const props = { fx: 'carousel-slide 0ms controls:none' }
  const carousel = mount(deck(props))
  function swipe(velocityX: number) {
    const gesture = getByGestureTestId('deck-swipe') as PanGesture
    expect(gesture.config.onDeactivate).toHaveProperty('__workletHash', expect.any(Number))
    const pan = createGestureController(gesture)
    act(() => { pan.begin(); pan.activate(); pan.end({ velocityX }) })
    deliver()
  }
  swipe(-500)
  expect(carousel.active()).toEqual(['b'])
  rtl.mockReturnValue({ ...constants, isRTL: true })
  carousel.update(deck(props))
  expect(carousel.slides().map((slide) => getAnimatedStyle(slide).transform)).toEqual([
    [{ translateX: '100%' }], [{ translateX: '0%' }], [{ translateX: '-100%' }],
  ])
  swipe(-500)
  expect(carousel.active()).toEqual(['a'])
  swipe(500)
  expect(carousel.active()).toEqual(['b'])
})

it('keeps the carousel alias identity and diagnoses unavailable deck renderers on the deck host', () => {
  const ordinary = compileDeclaration(normalizeFx('carousel steps:4'))
  expect(ordinary.steps[0]).toMatchObject({ primitive: 'step-progress', renderer: 'form', params: { steps: '4' } })
  for (const fx of ['carousel-fade transition:warp', 'carousel transition:warp']) {
    warn.mockClear()
    const carousel = mount(deck({ fx }))
    expect(warn).toHaveBeenCalledWith('carousel: only slide and fade transitions are supported here')
    carousel.press('Next')
    expect(carousel.active()).toEqual(['b'])
  }
})
