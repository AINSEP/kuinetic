import { useEffect } from 'react'
import type { ReactElement } from 'react'
import { AccessibilityInfo, AppState } from 'react-native'
import type { EmitterSubscription } from 'react-native'
import { act, create } from 'react-test-renderer'
import type { ReactTestRenderer } from 'react-test-renderer'
import * as worklets from 'react-native-worklets'
import { Kui, useKui, useKuiAudioBands } from '../../src/native/index'
import type { AudioBands, Fx, KuiAudioFrame, KuiAudioSource, KuiController } from '../../src/native/index'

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

const trees: ReactTestRenderer[] = []
const snapshots = new Map<string, Readonly<AudioBands>>()
const SILENCE = { bass: 0, mid: 0, treble: 0, level: 0 }
const HALF = { bass: 0.5, mid: 0.5, treble: 0.5, level: 0.5 }
const QUIET: KuiAudioFrame = { kind: 'spectrum', sampleRate: 8192, data: new Uint8Array(128) }
const LOUD: KuiAudioFrame = { ...QUIET, data: new Uint8Array(128).fill(255) }
let changeApp: Parameters<typeof AppState.addEventListener>[1]
let changeReduced: (reduced: boolean) => void

beforeEach(() => {
  mockFrames.clear()
  snapshots.clear()
  jest.spyOn(AccessibilityInfo, 'addEventListener').mockImplementation(((_: string, listener: typeof changeReduced) => {
    changeReduced = listener
    listener(false)
    return { remove: jest.fn() } as unknown as EmitterSubscription
  }) as typeof AccessibilityInfo.addEventListener)
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_, listener) => {
    changeApp = listener
    return { remove: jest.fn() } as unknown as EmitterSubscription
  })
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

function Probe({ id = 'bands', onMount }: { id?: string; onMount?: () => void }) {
  snapshots.set(id, useKuiAudioBands())
  useEffect(() => { onMount?.() }, [onMount])
  return null
}

function input() {
  const subscriptions: Array<{ frame: (frame: KuiAudioFrame) => void; fail: () => void; detach: jest.Mock }> = []
  const subscribe = jest.fn<() => void, Parameters<KuiAudioSource['subscribe']>>(
    (frame, fail) => {
      const detach = jest.fn()
      subscriptions.push({ frame, fail, detach })
      return detach
    },
  )
  return { subscribe, subscriptions }
}

it('[preset audio-reactive] publishes silence for zero bytes and scopes snapshots to the nearest attached declaration', () => {
  const source = input()
  const warn = jest.fn()
  const mounted = jest.fn()
  const scene = (nested: boolean) => (
    <Kui.Provider reporter={{ warn }}>
      <Probe id="outside" />
      <Kui fx="audio-reactive smoothing:0.5" inputs={{ audio: source }}>
        <Kui><Probe /></Kui>
        <Kui fx={nested ? 'audio-mic' : undefined}>
          <Probe id="nested" onMount={mounted} />
        </Kui>
      </Kui>
    </Kui.Provider>
  )
  const tree = mount(scene(true))
  expect(source.subscribe).toHaveBeenCalledTimes(1)
  const sample = source.subscriptions[0]!
  act(() => sample.frame(QUIET))
  expect(snapshots.get('bands')).toEqual(SILENCE)
  act(() => sample.frame(LOUD))
  expect(snapshots.get('bands')).toEqual(HALF)
  expect(snapshots.get('outside')).toEqual(SILENCE)
  expect(snapshots.get('nested')).toEqual(SILENCE)
  expect(warn.mock.calls).toEqual([['"audio-mic": missing inputs.audio; using silence']])
  act(() => tree.update(scene(false)))
  expect(snapshots.get('nested')).toEqual(HALF)
  expect(mounted).toHaveBeenCalledTimes(1)
  expect(source.subscribe).toHaveBeenCalledTimes(1)
})

it('[preset audio-mic] analyzes a supplied 128 Hz PCM tone for audio-mic without requiring an animated style', () => {
  const audio = input()
  mount(<Kui.Pressable fx={{ effect: 'audio-mic', smoothing: 0, fft: 300 }} style={() => ({ opacity: 1 })} inputs={{ audio }}><Probe /></Kui.Pressable>)
  const data = Float32Array.from({ length: 256 }, (_, i) => Math.sin(2 * Math.PI * 4 * i / 256))
  act(() => audio.subscriptions[0]!.frame({ kind: 'pcm', data, sampleRate: 8192 }))
  expect(snapshots.get('bands')?.bass).toBeCloseTo(0.25, 2)
  expect(snapshots.get('bands')).toMatchObject({ mid: 0, treble: 0 })
})

it('binds a carousel audio declaration and refuses a scroll timeline on the same attachment', () => {
  const audio = input()
  const warn = jest.fn()
  const scene = (fx: Fx) => (
    <Kui.Provider reporter={{ warn }}>
      <Kui.Carousel fx={fx} data={['slide']} keyExtractor={(item) => item}
        renderItem={() => <Probe />} inputs={{ audio }} />
    </Kui.Provider>
  )
  const tree = mount(scene([{ effect: 'carousel-slide' }, { effect: 'audio-source', smoothing: 0.5 }]))
  act(() => audio.subscriptions[0]!.frame(LOUD))
  expect(snapshots.get('bands')).toEqual(HALF)
  act(() => tree.update(scene('audio-source timeline:scroll')))
  expect(warn).toHaveBeenCalledWith('"audio-source": timeline:scroll has no native driver')
  expect(snapshots.get('bands')).toEqual(SILENCE)
  expect(audio.subscriptions[0]!.detach).toHaveBeenCalledTimes(1)
})

it('detaches replaced and failed sources once, ignores late frames and accepts synchronous frames', () => {
  const one = input()
  const two = { subscribe: jest.fn<() => void, Parameters<KuiAudioSource['subscribe']>>() }
  const stop = jest.fn(() => { throw new Error('cleanup failed') })
  let broken!: Parameters<KuiAudioSource['subscribe']>[1]
  let late!: Parameters<KuiAudioSource['subscribe']>[0]
  two.subscribe.mockImplementation((frame, fail) => {
    late = frame
    broken = fail
    frame(LOUD)
    return stop
  })
  const scene = (audio: KuiAudioSource) => <Kui fx="audio-source smoothing:0.5" inputs={{ audio }}><Probe /></Kui>
  const tree = mount(scene(one))
  const first = one.subscriptions[0]!
  act(() => first.frame(LOUD))
  act(() => first.frame(LOUD))
  expect(snapshots.get('bands')?.level).toBe(0.75)
  act(() => tree.update(scene(two)))
  expect(first.detach).toHaveBeenCalledTimes(1)
  expect(snapshots.get('bands')).toEqual(HALF)
  act(() => { first.frame(QUIET); first.fail() })
  expect(snapshots.get('bands')).toEqual(HALF)
  act(() => { broken(); late(LOUD); broken() })
  expect(snapshots.get('bands')).toEqual(SILENCE)
  expect(stop).toHaveBeenCalledTimes(1)
  act(() => tree.update(<Probe />))
  expect(stop).toHaveBeenCalledTimes(1)
})

it('settles to silence after an immediate failure or a thrown subscription', () => {
  const detach = jest.fn()
  const warn = jest.fn()
  let stale!: () => void
  const scene = (subscribe: KuiAudioSource['subscribe']) => (
    <Kui.Provider reporter={{ warn }}><Kui fx="audio-source" inputs={{ audio: { subscribe } }}><Probe /></Kui></Kui.Provider>
  )
  const tree = mount(scene((frame, fail) => {
    stale = fail
    frame(LOUD)
    fail()
    frame(LOUD)
    return detach
  }))
  expect(detach).toHaveBeenCalledTimes(1)
  expect(snapshots.get('bands')).toEqual(SILENCE)
  act(() => stale())
  expect(warn.mock.calls).toEqual([[expect.stringContaining('unavailable')]])
  act(() => tree.update(scene((frame) => {
    frame(LOUD)
    throw new Error('unavailable')
  })))
  act(() => stale())
  expect(warn).toHaveBeenCalledTimes(2)
  expect(snapshots.get('bands')).toEqual(SILENCE)
  expect(detach).toHaveBeenCalledTimes(1)
})

it('[preset audio-source] starts manual audio with play, holds it on pause and background, and restarts smoothing from silence', () => {
  const audio = input()
  let control!: KuiController
  function Fixture({ focused }: Readonly<{ focused: boolean }>) {
    control = useKui('audio-source smoothing:0.5 on:manual')
    return <Kui.Provider focused={focused}><Kui motion={control} inputs={{ audio }}><Probe /></Kui></Kui.Provider>
  }
  const tree = mount(<Fixture focused />)
  const read = jest.fn(() => LOUD.data)
  const lateFrame: KuiAudioFrame = { kind: 'spectrum', sampleRate: 8192, get data() { return read() } }
  expect(audio.subscribe).not.toHaveBeenCalled()
  act(() => control.play())
  act(() => { for (const frame of mockFrames) if (frame.active) frame.read({ timeSincePreviousFrame: 16 }) })
  expect(control.state.value).toBe('finished')
  act(() => audio.subscriptions[0]!.frame(LOUD))
  expect(snapshots.get('bands')).toEqual(HALF)
  act(() => { control.pause(); audio.subscriptions[0]!.frame(lateFrame) })
  expect(read).not.toHaveBeenCalled()
  expect(snapshots.get('bands')).toEqual(SILENCE)
  expect(audio.subscriptions[0]!.detach).toHaveBeenCalledTimes(1)
  act(() => changeApp('background'))
  act(() => changeApp('active'))
  expect(audio.subscribe).toHaveBeenCalledTimes(1)
  act(() => control.play())
  act(() => audio.subscriptions[1]!.frame(LOUD))
  expect(snapshots.get('bands')).toEqual(HALF)
  act(() => { changeApp('inactive'); audio.subscriptions[1]!.frame(lateFrame) })
  expect(read).not.toHaveBeenCalled()
  expect(audio.subscriptions[1]!.detach).toHaveBeenCalledTimes(1)
  act(() => changeApp('active'))
  expect(snapshots.get('bands')).toEqual(SILENCE)
  act(() => audio.subscriptions[2]!.frame(LOUD))
  expect(snapshots.get('bands')).toEqual(HALF)
  act(() => tree.update(<Fixture focused={false} />))
  expect(audio.subscriptions[2]!.detach).toHaveBeenCalledTimes(1)
  act(() => tree.update(<Fixture focused />))
  act(() => changeReduced(true))
  expect(audio.subscriptions[3]!.detach).toHaveBeenCalledTimes(1)
  act(() => changeReduced(false))
  act(() => audio.subscriptions[4]!.frame(LOUD))
  act(() => { control.restart(); audio.subscriptions[4]!.frame(lateFrame) })
  expect(read).not.toHaveBeenCalled()
  expect(audio.subscriptions[4]!.detach).toHaveBeenCalledTimes(1)
  act(() => audio.subscriptions[5]!.frame(LOUD))
  expect(snapshots.get('bands')).toEqual(HALF)
  act(() => control.cancel())
  expect(audio.subscriptions[5]!.detach).toHaveBeenCalledTimes(1)
  expect(snapshots.get('bands')).toEqual(SILENCE)
})

it('does not report a failed source in production', () => {
  const warn = jest.fn()
  const stop = jest.fn()
  const globals = globalThis as unknown as { __DEV__: boolean }
  const dev = globals.__DEV__
  try {
    globals.__DEV__ = false
    mount(<Kui.Provider reporter={{ warn }}><Kui fx="audio-mic" inputs={{ audio: {
      subscribe(_frame, fail) { fail(); return stop },
    } }}><Probe /></Kui></Kui.Provider>)
    expect(snapshots.get('bands')).toEqual(SILENCE)
    expect(stop).toHaveBeenCalledTimes(1)
    expect(warn).not.toHaveBeenCalled()
  } finally {
    globals.__DEV__ = dev
  }
})
