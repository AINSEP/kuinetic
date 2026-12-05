import type { ReactElement } from 'react'
import { Button, Dimensions, Modal, Text, View } from 'react-native'
import { Image, Line } from 'react-native-svg'
import { act, create } from 'react-test-renderer'
import type { ReactTestRenderer } from 'react-test-renderer'
import * as worklets from 'react-native-worklets'
import { Kui, useKui } from '../../src/native/index'
import type { KuiController, KuiVideoClip, KuiVideoPlayer, KuiVideoStatus } from '../../src/native/index'
import type { Measurable } from '../../src/native/visibility'
import { answerOs } from './os'

type Frame = { read: (info: { timeSincePreviousFrame: number }) => void; active: boolean }
const mockFrames = new Set<Frame>()
jest.mock('react-native-reanimated', () => {
  const { useRef } = jest.requireActual('react')
  return { __esModule: true, ...jest.requireActual('react-native-reanimated'),
    useFrameCallback: (read: Frame['read']) => {
      const frame = useRef({ read, active: false, setActive(active: boolean) { this.active = active } }).current
      frame.read = read
      mockFrames.add(frame)
      return frame
    },
  }
})

const trees = new Set<ReactTestRenderer>()
const rafs = new Map<number, Parameters<typeof globalThis.requestAnimationFrame>[0]>()
const warn = jest.fn()
const reporter = { warn }
const measureInWindow = (View as unknown as { prototype: Measurable }).prototype
let top: number

beforeEach(() => {
  mockFrames.clear()
  warn.mockClear()
  top = 0
  jest.spyOn(Dimensions, 'get').mockReturnValue({ width: 320, height: 640, scale: 1, fontScale: 1 })
  jest.spyOn(measureInWindow, 'measureInWindow').mockImplementation(read => read(0, top, 200, 100))
  let id = 0
  jest.spyOn(globalThis, 'requestAnimationFrame').mockImplementation(read => { rafs.set(++id, read); return id })
  jest.spyOn(globalThis, 'cancelAnimationFrame').mockImplementation(id => { if (id != null) rafs.delete(id) })
  jest.spyOn(worklets, 'scheduleOnUI').mockImplementation((fn: (...args: unknown[]) => void, ...args: unknown[]) => fn(...args))
  jest.spyOn(worklets, 'scheduleOnRN').mockImplementation((fn: (...args: unknown[]) => void, ...args: unknown[]) => fn(...args))
})

afterEach(() => {
  act(() => trees.forEach(tree => tree.unmount()))
  trees.clear()
  rafs.clear()
  jest.restoreAllMocks()
})

function measure(y = 0) {
  top = y
  const reads = [...rafs.values()]
  rafs.clear()
  act(() => reads.forEach(read => read(0)))
}

function frame(ms: number) {
  act(() => {
    for (const frame of mockFrames) if (frame.active) frame.read({ timeSincePreviousFrame: ms })
  })
}

function mount(element: ReactElement) {
  let tree!: ReactTestRenderer
  const wrap = (node: ReactElement, focused: boolean) => <Kui.Provider {...{ reporter, focused }}>{node}</Kui.Provider>
  act(() => { tree = create(wrap(element, true)) })
  trees.add(tree)
  const { root } = tree
  const button = (title: string) => root.findAllByType(Button).find(node => node.props.title === title)
  const press = (title: string) => act(() => button(title)!.props.onPress())
  const named = (name: string) => root.findAll(node => node.props.accessibilityLabel === name && typeof node.props.onPress === 'function')[0]
  const tap = (name: string) => act(() => named(name)!.props.onPress())
  const animated = (id: string) => root.findAll(node => node.props.testID === id && node.props.jestAnimatedStyle)[0]?.props.jestAnimatedStyle.value
  const layout = (y: number) => {
    const box = root.findAllByType(View).find(node => node.props.collapsable === false && node.props.onLayout)!
    act(() => box.props.onLayout())
    measure(y)
  }
  return { root, button, press, named, tap, animated, layout,
    copy: () => root.findAllByType(Text).map(node => node.props.children),
    update: (node: ReactElement, focused = true) => act(() => tree.update(wrap(node, focused))),
    unmount: () => { trees.delete(tree); act(() => tree.unmount()) },
  }
}

function fake(key: string, events: string[], initial: KuiVideoStatus = 'ready') {
  let notify: (status: KuiVideoStatus) => void
  const player: KuiVideoPlayer = {
    duration: 12,
    seek: jest.fn(),
    play: jest.fn(() => { events.push(`play ${key}`) }),
    pause: jest.fn(() => { events.push(`pause ${key}`) }),
    setMuted: jest.fn(),
    subscribe: jest.fn(listener => {
      notify = listener
      listener(initial)
      return () => { events.push(`unsubscribe ${key}`) }
    }),
    release: jest.fn(() => { events.push(`release ${key}`) }),
  }
  const clip: KuiVideoClip = {
    poster: { uri: `${key}.png` },
    create: jest.fn(() => player),
    render: jest.fn(() => <Text>{`frame ${key}`}</Text>),
  }
  return { player, clip, status: (status: KuiVideoStatus) => act(() => notify(status)) }
}

const keys = ['A', 'B', 'C']
const keyExtractor = (key: string) => key
const renderItem = ({ item }: { item: string }) => <Text>{`slide ${item}`}</Text>

it('[preset video-hero-slideshow] hands off both directions in order, mutes the selected player, and releases each attachment once', () => {
  const events: string[] = []
  const a = fake('A', events)
  const b = fake('B', events)
  const deck = mount(<Kui.Carousel fx="video-hero-slideshow media:active" data={keys} {...{ keyExtractor, renderItem }}
    inputs={{ videos: { A: a.clip, B: b.clip } }} />)
  expect(deck.button('Pause slideshow')).toBeDefined()
  expect(events).toEqual([])
  measure()
  expect(events).toEqual(['play A'])
  expect(a.player.play).toHaveBeenCalledWith({ rate: 1, loop: false })
  expect(a.player.setMuted).toHaveBeenLastCalledWith(true)
  deck.press('Unmute video')
  expect(a.player.setMuted).toHaveBeenLastCalledWith(false)
  expect(deck.button('Mute video')).toBeDefined()
  deck.tap('Go to slide 2 of 3')
  expect(events).toEqual(['play A', 'pause A', 'play B'])
  expect(deck.button('Unmute video')).toBeDefined()
  deck.tap('Go to slide 1 of 3')
  expect(events).toEqual(['play A', 'pause A', 'play B', 'pause B', 'play A'])
  expect(deck.button('Mute video')).toBeDefined()
  deck.press('Mute video')
  expect(a.player.setMuted).toHaveBeenLastCalledWith(true)
  deck.tap('Go to slide 3 of 3')
  expect(deck.button('Unmute video')).toBeUndefined()
  deck.unmount()
  expect(events.slice(-5)).toEqual(['pause A', 'unsubscribe A', 'release A', 'unsubscribe B', 'release B'])
  expect(a.player.release).toHaveBeenCalledTimes(1)
  expect(b.player.release).toHaveBeenCalledTimes(1)
})

it('keeps a failed deck poster, can leave it, and stops video when the viewport leaves the screen', () => {
  const events: string[] = []
  const a = fake('A', events, 'loading')
  const b = fake('B', events)
  const deck = mount(<Kui.Carousel fx="video-hero-slideshow media:active autoplay:0s" data={keys} {...{ keyExtractor, renderItem }}
    inputs={{ videos: { A: a.clip, B: b.clip } }} />)
  measure()
  expect(a.player.play).not.toHaveBeenCalled()
  a.status('ready')
  expect(events).toEqual(['play A'])
  a.status('error')
  expect(events).toEqual(['play A', 'pause A'])
  expect(deck.root.findAllByType(Image).map(node => node.props.href.uri)).toContain('A.png')
  expect(deck.copy()).not.toContain('frame A')
  expect(deck.button('Mute video')).toBeUndefined()
  deck.tap('Go to slide 2 of 3')
  expect(events.at(-1)).toBe('play B')
  deck.layout(900)
  expect(events.at(-1)).toBe('pause B')
  deck.layout(20)
  expect(events.at(-1)).toBe('play B')
  deck.unmount()
  a.status('ready')
  expect(a.player.play).toHaveBeenCalledTimes(1)
})

it('[preset bg,background] paints image backgrounds with focal crop and scrim, or keeps a declared poster without an adapter', () => {
  const bg = mount(<Kui fx="bg src:/cover.png focus:top-right overlay:black overlay-opacity:25%"><Text>Title</Text></Kui>)
  expect(bg.root.findByType(Image).props).toMatchObject({ href: { uri: '/cover.png' }, preserveAspectRatio: 'xMaxYMin slice' })
  expect(bg.root.findAllByType(View).some(node => node.props.style?.[1]?.opacity === 0.25)).toBe(true)
  expect(bg.copy()).toContain('Title')
  bg.update(<Kui fx="background src:/cover.png fit:contain" />)
  expect(bg.root.findByType(Image).props.preserveAspectRatio).toBe('xMidYMid meet')
  bg.update(<Kui fx="video-backdrop src:/clip.MP4?v=1 poster:/preview.png" />)
  expect(bg.root.findByType(Image).props.href).toEqual({ uri: '/preview.png' })
  expect(bg.root.findAllByType(View).some(node => node.props.style?.[1]?.opacity === 0.45)).toBe(true)
  bg.update(<Kui fx="background src:/clip.mp4" />)
  expect(bg.root.findAllByType(Image)).toHaveLength(0)
  bg.update(<Kui fx="bg" />)
  bg.update(<Kui.Text fx="bg src:/cover.png">Unsupported</Kui.Text>)
  bg.update(<Kui fx="video" />)
  expect(warn.mock.calls.flat()).toEqual(expect.arrayContaining([
    '"bg": requires a background src or inputs.video', '"bg": no video renderer for the "text" host',
    '"video": requires an inputs.video player adapter',
  ]))
})

it('[preset video,video-backdrop,video-hero] honors authored hero transport, foreground focus and autoplay modes, and ignores stale readiness on replacement', () => {
  const events: string[] = []
  const a = fake('A', events)
  const b = fake('B', events, 'loading')
  const c = fake('C', events)
  const d = fake('D', events)
  const hero = (clip: KuiVideoClip, options = '') => <Kui fx={`video-hero src:/hero.mp4 poster:/hero.png rate:1.25 ${options}`} inputs={{ video: clip }} />
  const deck = mount(hero(a.clip))
  expect(a.clip.create).toHaveBeenCalledWith('/hero.mp4')
  expect(a.player.play).toHaveBeenCalledWith({ rate: 1.25, loop: true })
  expect(deck.root.findByType(Image).props.href).toEqual({ uri: '/hero.png' })
  expect(deck.button('Unmute video')).toBeUndefined()
  deck.update(hero(a.clip), false)
  expect(events.at(-1)).toBe('pause A')
  deck.update(hero(a.clip, 'autoplay:never'))
  expect(a.player.play).toHaveBeenCalledTimes(1)
  deck.update(hero(b.clip))
  expect(events.slice(-2)).toEqual(['unsubscribe A', 'release A'])
  a.status('error')
  b.status('ready')
  expect(events.at(-1)).toBe('play B')
  deck.update(<Kui fx="video-backdrop loop:false" inputs={{ video: c.clip }} />)
  expect(events.slice(-3)).toEqual(['pause B', 'unsubscribe B', 'release B'])
  expect(c.player.play).not.toHaveBeenCalled()
  measure()
  expect(c.player.play).toHaveBeenLastCalledWith({ rate: 1, loop: false })
  expect(c.clip.create).toHaveBeenLastCalledWith('')
  deck.update(<Kui fx="video" inputs={{ video: { ...d.clip, uri: 'https://example.org/direct.mp4' } }} />)
  expect(d.clip.create).toHaveBeenLastCalledWith('https://example.org/direct.mp4')
  measure()
  expect(deck.button('Unmute video')).toBeDefined()
})

it('does not autoplay a video under reduced motion', () => {
  answerOs(true)
  const a = fake('A', [])
  const deck = mount(<Kui fx="video-hero" inputs={{ video: a.clip }} />)
  expect(a.player.play).not.toHaveBeenCalled()
  expect(deck.root.findByType(Image).props.href).toEqual({ uri: 'A.png' })
})

it('[preset video-lightbox] reuses the lightbox controls, skips embed links and keeps the failed poster navigable', () => {
  answerOs(true)
  const events: string[] = []
  const a = fake('A', events, 'error')
  const b = fake('B', events)
  const videos = [
    { key: 'a', label: 'First', clip: { ...a.clip, uri: 'https://example.org/A.mp4?rev=2' } },
    { key: 'web', label: 'Embed', clip: { ...a.clip, uri: 'https://www.youtube.com/watch?v=abcdefgh' } },
    { key: 'invalid', label: 'Invalid', clip: { ...a.clip, uri: 'not a URL' } },
    { key: 'b', label: 'Second', clip: { ...b.clip, poster: undefined } },
  ]
  const deck = mount(<Kui fx="video-lightbox loop:false" inputs={{ showcase: { videoLightbox: { videos } } }} />)
  expect(deck.named('Open Embed')).toBeUndefined()
  expect(deck.named('Open Invalid')).toBeUndefined()
  expect(a.clip.create).not.toHaveBeenCalled()
  deck.tap('Open First')
  expect(deck.copy()).toContain('1 / 2')
  expect(deck.root.findAllByType(Image).some(node => node.props.href.uri === 'A.png')).toBe(true)
  expect(deck.copy()).not.toContain('frame A')
  const next = deck.root.findAll(node => node.props.accessibilityRole === 'button' && node.props.children?.props?.children === 'Next')[0]!
  act(() => next.props.onPress())
  expect(deck.copy()).toContain('2 / 2')
  expect(events).toEqual(['unsubscribe A', 'release A', 'play B'])
  act(() => deck.root.findByType(Modal).props.onRequestClose())
  expect(events.slice(-3)).toEqual(['pause B', 'unsubscribe B', 'release B'])
  deck.update(<Kui fx="video-lightbox" />)
  expect(warn).toHaveBeenCalledWith(expect.stringContaining('distinct video keys'))
})

it('[preset carousel-warp] uses the existing playhead for keyed warp layers and bounded SVG streaks', () => {
  const deck = mount(<Kui.Carousel fx="carousel-warp 1000ms linear" data={keys} {...{ keyExtractor, renderItem }} />)
  expect(deck.animated('warp-A')).toMatchObject({ opacity: 1, transform: [{ scale: 1 }] })
  expect(deck.animated('warp-B')).toBeUndefined()
  expect(deck.animated('warp-streaks')).toBeUndefined()
  deck.press('Next')
  expect(deck.animated('warp-A').opacity).toBe(1)
  expect(deck.animated('warp-B')).toMatchObject({ opacity: 0, transform: [{ scale: 0.08 }] })
  expect(deck.animated('warp-C')).toBeUndefined()
  expect(deck.root.findAllByType(Line).map(({ props: { x1, y1, x2, y2 } }) => [x1, y1, x2, y2])).toEqual([
    [36, 39, 8, 17], [70, 34, 88, 6], [73, 62, 98, 76], [29, 65, 9, 91], [52, 76, 53, 99],
  ])
  frame(250)
  expect(deck.animated('warp-A').opacity).toBeCloseTo(4 / 9)
  expect(deck.animated('warp-B').opacity).toBe(0)
  expect(deck.animated('warp-streaks')).toMatchObject({ opacity: 1 })
  frame(350)
  expect(deck.animated('warp-A')).toMatchObject({ opacity: 0, transform: [{ scale: 2.2 }] })
  expect(deck.animated('warp-B').opacity).toBeCloseTo(3 / 7)
  expect(deck.animated('warp-streaks')).toMatchObject({ opacity: 0.85, transform: [{ scale: 1.6 }] })
  frame(400)
  expect(deck.animated('warp-A')).toBeUndefined()
  expect(deck.animated('warp-streaks')).toBeUndefined()
  expect(deck.animated('warp-B').opacity).toBe(1)
})

it('does not play a ready always-autoplay hero until its manual start', () => {
  const a = fake('A', [])
  let motion!: KuiController
  function Scene() {
    motion = useKui('video-hero on:manual autoplay:always')
    return <Kui motion={motion} inputs={{ video: a.clip }} />
  }
  mount(<Scene />)
  expect(a.player.play).not.toHaveBeenCalled()
  act(() => motion.seek(0.5))
  expect(a.player.play).not.toHaveBeenCalled()
  act(() => motion.play())
  expect(a.player.play).toHaveBeenCalledTimes(1)
  act(() => motion.pause())
  expect(a.player.pause).toHaveBeenCalledTimes(1)
  act(() => motion.play())
  expect(a.player.play).toHaveBeenCalledTimes(2)
  act(() => motion.cancel())
  expect(a.player.pause).toHaveBeenCalledTimes(2)
})

it('does not play an always-autoplay hero below the fold before its entry edge', () => {
  top = 740
  const a = fake('A', [])
  const deck = mount(<Kui fx="video-hero on:enter autoplay:always" inputs={{ video: a.clip }} />)
  measure(740)
  expect(a.player.play).not.toHaveBeenCalled()
  deck.layout(20)
  expect(a.player.play).toHaveBeenCalledTimes(1)
})
