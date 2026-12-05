import type { ReactElement } from 'react'
import { AccessibilityInfo, Image, Modal, Platform, StyleSheet, Text, View } from 'react-native'
import { createGestureController, getByGestureTestId } from 'react-native-gesture-handler/jest-utils'
import type { PanGesture, PinchGesture } from 'react-native-gesture-handler'
import { act, create } from 'react-test-renderer'
import type { ReactTestRenderer } from 'react-test-renderer'
import * as worklets from 'react-native-worklets'
import { Kui, useKui } from '../../src/native/index'
import type { KuiController, ShowcaseInputs } from '../../src/native/index'
import { answerOs } from './os'

type Frame = { read: (frame: object) => void; active: boolean; setActive(active: boolean): void }
const mockFrames = new Set<Frame>()
jest.mock('react-native-reanimated', () => {
  const { useRef } = jest.requireActual('react')
  return { __esModule: true, ...jest.requireActual('react-native-reanimated'),
    useFrameCallback: (frame: (info: object) => void) => {
      const handle: Frame = useRef({ read: frame, active: false, setActive(active: boolean) { this.active = active } }).current
      handle.read = frame
      mockFrames.add(handle)
      return handle
    },
  }
})
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true, default: () => ({ width: 320, height: 640, scale: 1, fontScale: 1 }),
}))

type Measure = (x: number, y: number, width: number, height: number) => void
const prototype = (View as unknown as { prototype: { measureInWindow: (callback: Measure) => void } }).prototype
const images: NonNullable<ShowcaseInputs['lightbox']>['images'] = [
  { key: 'a', label: 'Sun', source: { uri: 'a.png', width: 200, height: 100 } },
  { key: 'bad', label: 'Missing', source: { uri: ' ' } },
  { key: 'b', label: 'Moon', source: { uri: 'b.png', width: 200, height: 100 } },
]
const trees: ReactTestRenderer[] = []
let platform: typeof Platform.OS

beforeEach(() => {
  platform = Platform.OS
  mockFrames.clear()
  jest.spyOn(worklets, 'scheduleOnUI').mockImplementation((fn: (...args: unknown[]) => void, ...args: unknown[]) => fn(...args))
  jest.spyOn(worklets, 'scheduleOnRN').mockImplementation((fn: (...args: unknown[]) => void, ...args: unknown[]) => fn(...args))
  jest.spyOn(AccessibilityInfo, 'sendAccessibilityEvent').mockImplementation(() => {})
})
afterEach(() => {
  act(() => trees.splice(0).forEach(tree => tree.unmount()))
  Platform.OS = platform
  jest.restoreAllMocks()
})

function gallery(fx: string, lightbox: ShowcaseInputs['lightbox'] = { images }) {
  const warn = jest.fn()
  return { warn, ...mount(<Kui.Provider reporter={{ warn }}><Kui fx={fx} inputs={{ showcase: { lightbox } }}>
    <Text>Gallery heading</Text>
  </Kui></Kui.Provider>) }
}

function mount(element: ReactElement) {
  let tree!: ReactTestRenderer
  act(() => { tree = create(element) })
  trees.push(tree)
  const { root } = tree
  const modal = () => root.findByType(Modal)
  const button = (name: string) => root.findAll(node => node.props.accessibilityRole === 'button' && typeof node.props.onPress === 'function').find(node =>
    (node.props.accessibilityLabel ?? node.props.children?.props?.children) === name)!
  const press = (name: string) => act(() => button(name).props.onPress())
  const stage = () => root.findAllByType(View).find(node => node.props.testID === 'lightbox-stage')!
  const layout = (width = 200, height = 100) => act(() => stage().props.onLayout({ nativeEvent: { layout: { width, height } } }))
  const copy = () => root.findAllByType(Text).map(node => node.props.children)
  const animated = (id: string) => root.findAll(node => node.props.testID === id && node.props.jestAnimatedStyle)[0]?.props.jestAnimatedStyle.value
  return { root, modal, button, press, layout, copy, animated, unmount: () => act(() => tree.unmount()) }
}

function pan() {
  return createGestureController(getByGestureTestId('lightbox-swipe') as PanGesture)
}
function swipe(velocityX: number, canceled = false) {
  const drag = pan()
  act(() => {
    drag.begin()
    drag.activate()
    if (canceled) drag.cancel()
    else drag.end({ translationX: Math.sign(velocityX) * 100, velocityX })
  })
}
function tick(ms: number) {
  act(() => mockFrames.forEach(frame => { if (frame.active) frame.read({ timeSincePreviousFrame: ms }) }))
}

it('filters invalid keys, opens at the compressed index and enforces both non-loop boundaries', () => {
  const g = gallery('lightbox loop:false')
  expect(g.copy()).toContain('Gallery heading')
  expect(g.button('Open Missing')).toBeUndefined()
  expect(g.modal().props.visible).toBe(false)
  g.press('Open Moon')
  expect(g.copy()).toEqual(expect.arrayContaining(['2 / 2', 'Moon']))
  expect(g.button('Next').props.disabled).toBe(true)
  expect(g.button('Previous').props.disabled).toBe(false)
  g.press('Next')
  expect(g.copy()).toContain('2 / 2')
  const previous = g.button('Previous').props.onPress
  g.press('Previous')
  act(() => previous()) // a queued control from the prior slide cannot move the new one
  expect(g.copy()).toEqual(expect.arrayContaining(['1 / 2', 'Sun']))
  expect(g.button('Previous').props.disabled).toBe(true)
  expect(g.warn).not.toHaveBeenCalled()
})

it('gives a pinch or a zoomed image ownership, and only navigates on a completed horizontal swipe', () => {
  const g = gallery('lightbox')
  g.press('Open Sun')
  const swipeGesture = getByGestureTestId('lightbox-swipe') as PanGesture
  expect(swipeGesture.config).toMatchObject({ activeOffsetXStart: -4, activeOffsetXEnd: 4, failOffsetYStart: -4, failOffsetYEnd: 4, maxPointers: 1 })
  const pinch = createGestureController(getByGestureTestId('lightbox-pinch') as PinchGesture)
  const drag = pan()
  act(() => { drag.begin(); drag.activate(); pinch.begin(); pinch.activate(); pinch.update({ scale: 2 }); pinch.end(); drag.end({ velocityX: -600 }) })
  expect(g.copy()).toContain('1 / 2')
  swipe(-600)
  expect(g.copy()).toContain('1 / 2')
  act(() => { pinch.begin(); pinch.activate(); pinch.update({ scale: 0.5 }); pinch.end() })
  swipe(-600, true)
  swipe(100)
  expect(g.copy()).toContain('1 / 2')
  swipe(600)
  expect(g.copy()).toContain('2 / 2')
  swipe(-600)
  expect(g.copy()).toContain('1 / 2')
})

it('dismisses once on Android Back, lets focus return to the originating opener, and drops a stale measurement', () => {
  Platform.OS = 'android'
  const onReturnFocus = jest.fn()
  const pending: Measure[] = []
  jest.spyOn(prototype, 'measureInWindow').mockImplementation(read => { pending.push(read) })
  const g = gallery('lightbox flight:true', { images, onReturnFocus })
  g.press('Open Moon')
  const close = g.modal().props.onRequestClose
  act(() => g.modal().props.onShow())
  expect(AccessibilityInfo.sendAccessibilityEvent).toHaveBeenCalledTimes(1)
  g.layout()
  expect(pending).toHaveLength(2)
  const previous = g.button('Previous').props.onPress
  act(() => { close(); close(); previous() })
  expect(onReturnFocus.mock.calls).toEqual([['b']])
  expect(AccessibilityInfo.sendAccessibilityEvent).toHaveBeenCalledTimes(2)
  g.press('Open Sun')
  g.layout()
  act(() => {
    pending[0]!(20, 250, 84, 64)
    pending[1]!(20, 150, 200, 100)
    pending[3]!(20, 150, 200, 100)
  })
  expect(g.copy()).toContain('1 / 2')
  expect(g.animated('lightbox-opening-clip')).toBeUndefined()
  g.press('Close')
  expect(onReturnFocus.mock.calls).toEqual([['b'], ['a']])
})

it('returns iOS focus when native dismissal finishes, without reopening during dismissal', () => {
  Platform.OS = 'ios'
  const onReturnFocus = jest.fn()
  const g = gallery('lightbox', { images, onReturnFocus })
  act(() => g.modal().props.onShow())
  g.press('Open Moon')
  g.press('Previous')
  g.press('Close')
  expect(onReturnFocus).not.toHaveBeenCalled()
  g.press('Open Sun')
  expect(g.modal().props.visible).toBe(false)
  act(() => { g.modal().props.onDismiss(); g.modal().props.onDismiss() })
  expect(onReturnFocus.mock.calls).toEqual([['b']])
  g.press('Open Sun')
  expect(g.copy()).toContain('1 / 2')
})

it('[preset lightbox] animates the measured crop from thumbnail to viewer with a continuous center-cover image', () => {
  const pending: Measure[] = []
  jest.spyOn(prototype, 'measureInWindow').mockImplementation(read => { pending.push(read) })
  const g = gallery('lightbox flight:true 200ms linear')
  g.press('Open Sun')
  g.layout()
  act(() => { pending[0]!(20, 250, 84, 64); pending[1]!(40, 100, 200, 100) })
  const clip = () => g.animated('lightbox-opening-clip')
  const image = () => g.animated('lightbox-opening-image')
  expect(clip()).toEqual({ left: -20, top: 150, width: 84, height: 64 })
  expect(image()).toEqual({ left: -22, top: 0, width: 128, height: 64 })
  tick(100)
  expect(clip()).toEqual({ left: -10, top: 75, width: 142, height: 82 })
  expect(image()).toEqual({ left: -11, top: 0, width: 164, height: 82 })
  tick(100)
  expect(clip()).toEqual({ left: 0, top: 0, width: 200, height: 100 })
  expect(image()).toEqual({ left: 0, top: 0, width: 200, height: 100 })
  g.press('Next')
  expect(clip()).toBeUndefined()
  expect(g.copy()).toContain('2 / 2')
})

it('[preset lightbox-open] paints the declared lightbox-open pop and wipe on the modal', () => {
  const g = gallery('lightbox-open 200ms linear scale:0.8')
  g.press('Open Sun')
  g.layout(0, 0)
  expect(g.animated('lightbox-opening-image')).toBeUndefined()
  g.layout()
  expect(g.animated('lightbox-opening-image')).toEqual({ width: 200, height: 100, transform: [{ scale: 0.8 }] })
  expect(g.animated('lightbox-opening-clip')).toEqual({ height: 100, width: 200, opacity: 0 })
  tick(100)
  expect(g.animated('lightbox-opening-image').transform).toEqual([{ scale: 0.9 }])
  expect(g.animated('lightbox-opening-clip').opacity).toBe(0.5)
  const w = gallery('lightbox 200ms linear open:wipe')
  w.press('Open Moon')
  w.layout()
  tick(100)
  expect(w.animated('lightbox-opening-clip')).toEqual({ height: 100, width: 100, opacity: 1 })
  expect(w.animated('lightbox-opening-image').transform).toEqual([{ scale: 1 }])
})

it('uses a still viewer under reduced motion', () => {
  answerOs(true)
  const g = gallery('lightbox-open 200ms')
  g.press('Open Moon')
  g.layout()
  expect(g.animated('lightbox-opening-clip')).toBeUndefined()
  expect(g.copy()).toContain('Moon')
})

it('diagnoses invalid or duplicate input, and does not bind video media to the image viewer', () => {
  const invalid = gallery('lightbox', { images: [{ key: 'bad', label: 'Missing' }] })
  expect(invalid.warn).toHaveBeenCalledWith(expect.stringMatching(/at least one valid source/))
  const duplicates = gallery('lightbox', { images: [images[0]!, images[0]!] })
  expect(duplicates.warn).toHaveBeenCalledWith(expect.stringMatching(/distinct image keys/))
  const video = gallery('lightbox media:video')
  expect(video.warn).toHaveBeenCalledWith('"lightbox": native lightbox requires image media')
  const absent = mount(<Kui.Provider reporter={{ warn: jest.fn() }}><Kui fx="lightbox" /></Kui.Provider>)
  expect(absent.root.findAllByType(Modal)).toHaveLength(0)
  expect(gallery('fade-in').root.findAllByType(Modal)).toHaveLength(0)
})

it('falls back to the still viewer when a flight box is offscreen or unmeasured, including a decoded image without size metadata', () => {
  const pending: Measure[] = []
  jest.spyOn(prototype, 'measureInWindow').mockImplementation(read => { pending.push(read) })
  jest.spyOn(Image, 'resolveAssetSource').mockReturnValue(undefined)
  const g = gallery('lightbox flight:true', { images: [{ key: 'local', label: 'Local', source: 123 }] })
  g.press('Open Local')
  g.layout()
  act(() => { pending[0]!(-500, 0, 84, 64); pending[1]!(0, 0, 0, 0) })
  const image = g.root.findAllByType(Image).find(node => node.props.accessibilityLabel === 'Local')!
  act(() => image.props.onLoad({ nativeEvent: { source: { width: 144, height: 0 } } }))
  act(() => image.props.onLoad({ nativeEvent: { source: { width: 144, height: 144 } } }))
  expect(g.animated('lightbox-opening-image')).toBeUndefined()
  expect(g.copy()).toContain('1 / 1')
})

it('ignores a degenerate measured destination and an opener callback after its view unmounts', () => {
  const pending: Measure[] = []
  jest.spyOn(prototype, 'measureInWindow').mockImplementation(read => { pending.push(read) })
  const g = gallery('lightbox flight:true')
  const queuedOpen = g.button('Open Sun').props.onPress
  g.press('Open Sun')
  g.layout(200, 0)
  act(() => { pending[0]!(10, 20, 84, 64); pending[1]!(20, 20, 200, 100) })
  expect(g.animated('lightbox-opening-clip')).toBeUndefined()
  g.unmount()
  act(() => queuedOpen())
  expect(pending).toHaveLength(2)
})

it('opens discretely while paused and follows the controller’s authored delay and seeks', () => {
  let motion!: KuiController
  function Controlled() {
    motion = useKui('lightbox-open 1000ms linear delay:200ms scale:0.8 on:manual')
    return <Kui motion={motion} inputs={{ showcase: { lightbox: { images } } }} />
  }
  const g = mount(<Kui.Provider><Controlled /></Kui.Provider>)
  act(() => motion.pause())
  g.press('Open Sun')
  g.layout()
  expect(g.modal().props.visible).toBe(true)
  tick(500)
  expect(g.animated('lightbox-opening-clip').opacity).toBe(0)
  act(() => motion.seek(1 / 12))
  expect(g.animated('lightbox-opening-clip').opacity).toBe(0)
  act(() => motion.seek(7 / 12))
  expect(g.animated('lightbox-opening-clip').opacity).toBe(0.5)
  expect(g.animated('lightbox-opening-image').transform).toEqual([{ scale: 0.9 }])
})

it('keeps a cached destination hidden during delayed layout and starts the flight from the thumbnail', () => {
  const pending: Measure[] = []
  jest.spyOn(prototype, 'measureInWindow').mockImplementation(read => { pending.push(read) })
  const g = gallery('lightbox flight:true 200ms linear')
  g.press('Open Sun')
  act(() => pending[0]!(20, 250, 84, 64))
  tick(300)
  const photo = () => g.root.findAllByType(Image).find(node => node.props.accessibilityLabel === 'Sun')!
  expect(StyleSheet.flatten(photo().props.style).opacity).toBe(0)
  expect(g.animated('lightbox-opening-clip')).toBeUndefined()
  g.layout()
  tick(300)
  expect(StyleSheet.flatten(photo().props.style).opacity).toBe(0)
  act(() => pending[1]!(40, 100, 200, 100))
  expect(g.animated('lightbox-opening-clip')).toEqual({ left: -20, top: 150, width: 84, height: 64 })
  tick(100)
  expect(g.animated('lightbox-opening-clip')).toEqual({ left: -10, top: 75, width: 142, height: 82 })
})

it('paints the measured flight at the paused controller seek without starting a local clock', () => {
  const pending: Measure[] = []
  jest.spyOn(prototype, 'measureInWindow').mockImplementation(read => { pending.push(read) })
  let motion!: KuiController
  function Scene() {
    motion = useKui('lightbox flight:true 200ms linear on:manual')
    return <Kui motion={motion} inputs={{ showcase: { lightbox: { images } } }} />
  }
  const g = mount(<Kui.Provider><Scene /></Kui.Provider>)
  act(() => motion.pause())
  g.press('Open Sun')
  act(() => { pending[0]!(20, 250, 84, 64); motion.seek(0.5) })
  const photo = g.root.findAllByType(Image).find(node => node.props.accessibilityLabel === 'Sun')!
  expect(StyleSheet.flatten(photo.props.style).opacity).toBe(0)
  g.layout()
  act(() => pending[1]!(40, 100, 200, 100))
  tick(300)
  expect(g.animated('lightbox-opening-clip')).toEqual({ left: -10, top: 75, width: 142, height: 82 })
  act(() => motion.seek(0))
  expect(g.animated('lightbox-opening-clip')).toEqual({ left: -20, top: 150, width: 84, height: 64 })
})
