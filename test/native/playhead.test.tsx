import type { ReactElement } from 'react'
import { act, create } from 'react-test-renderer'
import type { ReactTestRenderer } from 'react-test-renderer'
import { compileDeclaration } from '../../src/native/compile/index'
import { KuiContext } from '../../src/native/context'
import type { KuiDeclaration } from '../../src/native/context'
import { usePlayhead } from '../../src/native/playhead/index'
import type { KuiController } from '../../src/native/playhead/index'
import type { Reporter } from '../../src/native/diagnostics'
import { normalizeFx } from '../../src/shared/fx'
import * as worklets from 'react-native-worklets'

// Drive the UI-thread frame loop by hand: the registry's rAF loop is device behaviour, but the
// callback it runs is the one under test, fed the same FrameInfo (null on the first frame).
const mockFrames = { cb: undefined as undefined | ((info: object) => void), active: false, first: true }
const mockQueue: Array<() => void> = []
jest.mock('react-native-reanimated', () => {
  const actual = jest.requireActual('react-native-reanimated')
  const { useRef: ref } = jest.requireActual('react')
  return Object.assign({ __esModule: true }, actual, {
    useFrameCallback: (cb: (info: object) => void) => {
      mockFrames.cb = cb
      const handle = ref({
        isActive: false,
        setActive(on: boolean) {
          if (on && !mockFrames.active) mockFrames.first = true
          mockFrames.active = on
        },
      })
      return handle.current
    },
  })
})
const flush = () => mockQueue.splice(0).forEach((job) => job())
/** One frame of `ms` (the first after activation reports no previous frame, as the registry does). */
function advance(ms: number) {
  if (!mockFrames.active) return
  if (mockFrames.first) {
    mockFrames.first = false
    mockFrames.cb!({ timestamp: 0, timeSinceFirstFrame: 0, timeSincePreviousFrame: null })
  }
  mockFrames.cb!({ timestamp: 0, timeSinceFirstFrame: 0, timeSincePreviousFrame: ms })
  flush()
}

const declarations = new Map<string, KuiDeclaration>()
/** The same declaration object for the same text, as a host's cache gives. */
function declare(fx: string): KuiDeclaration {
  if (!declarations.has(fx)) {
    const parsed = normalizeFx(fx)
    declarations.set(fx, { parsed, compiled: compileDeclaration(parsed) })
  }
  return declarations.get(fx)!
}

function mount(fx: string | undefined, reporter?: Reporter, autoplay = false): { c: KuiController; tree: ReactTestRenderer } {
  const seen: { c?: KuiController } = {}
  const Probe = () => {
    seen.c = usePlayhead(fx === undefined ? undefined : declare(fx), autoplay)
    return null
  }
  let tree!: ReactTestRenderer
  const element: ReactElement = reporter ? <KuiContext.Provider value={{ reporter, focused: true }}><Probe /></KuiContext.Provider> : <Probe />
  act(() => {
    tree = create(element)
  })
  return { get c() { return seen.c! }, tree }
}

const FINITE = 'fade-up 1000ms ease:linear'
beforeEach(() => {
  mockFrames.active = false
  mockQueue.length = 0
  // Run UI work at once (the stock mock defers it to a timer), and hold UI -> JS hops until
  // `flush`, so a restart can overtake a finish that is still in flight.
  jest.spyOn(worklets, 'scheduleOnUI').mockImplementation((fn: (...args: unknown[]) => void, ...args: unknown[]) => fn(...args))
  jest.spyOn(worklets, 'scheduleOnRN').mockImplementation((fn: (...args: unknown[]) => void, ...args: unknown[]) => {
    mockQueue.push(() => fn(...args))
  })
})
afterEach(() => jest.restoreAllMocks())

describe('usePlayhead controller', () => {
  it('starts idle at 0 and reports normalized progress and per-step samples', () => {
    const { c } = mount(FINITE)
    expect([c.state.value, c.elapsed.value, c.progress.value]).toEqual(['idle', 0, 0])
    expect(c.samples.value).toEqual([{ progress: 0, state: 'active' }])
    expect(c.declaration!.compiled.spanMs).toBe(1000)
    c.play()
    advance(250)
    expect([c.state.value, c.elapsed.value, c.progress.value]).toEqual(['running', 250, 0.25])
    expect(c.samples.value[0]!.progress).toBeCloseTo(0.25)
  })

  it('keeps elapsed across pause and resume, and a paused playhead does not advance', () => {
    const { c } = mount(FINITE)
    c.play()
    advance(300)
    c.pause()
    expect([c.state.value, mockFrames.active]).toEqual(['paused', false])
    advance(500)
    expect(c.elapsed.value).toBe(300)
    c.play()
    advance(200)
    expect([c.state.value, c.elapsed.value]).toEqual(['running', 500])
  })

  it('rate 2 halves the wall time; pause on a stopped playhead does nothing', () => {
    const { c } = mount(FINITE)
    c.pause()
    expect(c.state.value).toBe('idle')
    c.rate(2)
    c.play()
    advance(250)
    advance(250)
    expect(c.elapsed.value).toBe(1000)
    expect(c.state.value).toBe('finished')
  })

  it('completes exactly once, stops the frame loop, and play afterwards starts over', () => {
    const { c } = mount(FINITE)
    const done = jest.fn()
    c.onComplete(done)
    c.play()
    advance(900)
    expect(done).not.toHaveBeenCalled()
    advance(400)
    advance(400)
    expect([c.state.value, c.elapsed.value, c.progress.value, done.mock.calls.length, mockFrames.active]).toEqual(['finished', 1000, 1, 1, false])
    c.play()
    advance(100)
    expect([c.elapsed.value, c.state.value]).toEqual([100, 'running'])
    c.play() // already running: no restart
    advance(100)
    expect(c.elapsed.value).toBe(200)
  })

  it('reverse mid-run comes back to 0 and completes; reverse then play after the end plays back', () => {
    const { c } = mount(FINITE)
    const done = jest.fn()
    c.onComplete(done)
    c.play()
    advance(600)
    c.reverse()
    advance(400)
    expect(c.elapsed.value).toBe(200)
    advance(400)
    expect([c.elapsed.value, c.state.value, done.mock.calls.length]).toEqual([0, 'finished', 1])
    c.play() // finished at 0 while reversed: rewinds to the end and runs back
    advance(100)
    expect(c.elapsed.value).toBe(900)
    c.reverse()
    c.restart() // restart is always forward from 0
    advance(250)
    expect(c.elapsed.value).toBe(250)
    advance(1000)
    c.reverse()
    c.play()
    advance(100)
    expect(c.elapsed.value).toBe(900)
  })

  it('seeks a finite declaration (clamped), pauses there, and interrupted playback resumes from it', () => {
    const { c } = mount(FINITE)
    c.play()
    advance(100)
    c.seek(0.5)
    expect([c.elapsed.value, c.state.value]).toEqual([500, 'running'])
    c.pause()
    c.seek(0.75)
    expect([c.elapsed.value, c.state.value]).toEqual([750, 'paused'])
    c.play()
    advance(100)
    expect(c.elapsed.value).toBe(850)
    c.seek(2)
    expect(c.elapsed.value).toBe(1000)
    c.seek(-1)
    expect(c.elapsed.value).toBe(0)
    c.pause()
    c.seek(1)
    c.play() // seeked to the end while paused: play rewinds
    advance(100)
    expect(c.elapsed.value).toBe(100)
  })

  it('restart and cancel', () => {
    const { c } = mount(FINITE)
    c.play()
    advance(400)
    c.restart()
    advance(100)
    expect([c.elapsed.value, c.state.value]).toEqual([100, 'running'])
    c.cancel()
    expect([c.elapsed.value, c.state.value, mockFrames.active]).toEqual([0, 'idle', false])
  })

  it('ignores a finish that a restart or cancel overtook', () => {
    const { c } = mount(FINITE)
    const done = jest.fn()
    c.onComplete(done)
    c.play()
    mockFrames.cb!({ timestamp: 0, timeSinceFirstFrame: 0, timeSincePreviousFrame: null })
    mockFrames.cb!({ timestamp: 0, timeSinceFirstFrame: 0, timeSincePreviousFrame: 2000 })
    c.restart()
    flush()
    expect([done.mock.calls.length, mockFrames.active, c.state.value]).toEqual([0, true, 'running'])
    mockFrames.cb!({ timestamp: 0, timeSinceFirstFrame: 0, timeSincePreviousFrame: 5000 })
    c.cancel()
    flush()
    expect(done).not.toHaveBeenCalled()
  })

  it('unbounded runs: playback controls work, progress is undefined, seek is a reported no-op', () => {
    const messages: string[] = []
    const { c } = mount('fade-up 400ms repeat:infinite ease:linear', { warn: (m) => { messages.push(m) } })
    expect(c.progress.value).toBeUndefined()
    c.play()
    advance(5000)
    expect([c.elapsed.value, c.progress.value, c.state.value]).toEqual([5000, undefined, 'running'])
    c.seek(0.5)
    c.seek(Number.NaN)
    expect(c.elapsed.value).toBe(5000)
    expect(messages.filter((m) => m.startsWith('seek ignored'))).toHaveLength(2)
    c.reverse()
    advance(6000)
    expect([c.elapsed.value, c.state.value]).toEqual([0, 'finished'])
  })

  it('rejects a rate that is not above 0, with a diagnostic', () => {
    const messages: string[] = []
    const { c } = mount(FINITE, { warn: (m) => { messages.push(m) } })
    c.rate(0)
    c.rate(Number.POSITIVE_INFINITY)
    c.rate(0.5)
    c.play()
    advance(200)
    expect(c.elapsed.value).toBe(100)
    expect(messages).toEqual(['rate(0) ignored: the rate must be a number above 0', 'rate(Infinity) ignored: the rate must be a number above 0'])
  })

  it('a frame that arrives while not running changes nothing, and misuse is silent outside dev', () => {
    const messages: string[] = []
    const { c } = mount('fade-up 400ms repeat:infinite', { warn: (m) => { messages.push(m) } })
    mockFrames.cb!({ timestamp: 0, timeSinceFirstFrame: 0, timeSincePreviousFrame: 100 })
    expect(c.elapsed.value).toBe(0)
    const dev = __DEV__
    ;(globalThis as unknown as { __DEV__: boolean }).__DEV__ = false
    c.rate(-1)
    c.seek(0.5)
    mount('fade-up 400ms ease:bounce', { warn: (m) => { messages.push(m) } })
    ;(globalThis as unknown as { __DEV__: boolean }).__DEV__ = dev
    expect(messages).toEqual([])
  })

  it('autoplay starts on mount when there is a declaration; with none it stays idle at progress 0', () => {
    const { c, tree } = mount(FINITE, undefined, true)
    expect([c.state.value, mockFrames.active]).toEqual(['running', true])
    act(() => tree.unmount())
    const empty = mount(undefined, undefined, true)
    expect([empty.c.state.value, empty.c.progress.value, empty.c.declaration]).toEqual(['idle', 0, undefined])
  })

  it('reports easings it cannot evaluate, once per declaration', () => {
    const messages: string[] = []
    mount('fade-up 400ms ease:bounce', { warn: (m) => { messages.push(m) } })
    expect(messages.filter((m) => m.includes('bounce'))).toHaveLength(1)
  })

  it('unsubscribes a listener, and unmount detaches: frame loop stopped, listeners dropped', () => {
    const { c, tree } = mount(FINITE)
    const [kept, dropped] = [jest.fn(), jest.fn()]
    c.onComplete(kept)
    c.onComplete(dropped)()
    c.play()
    advance(500)
    act(() => tree.unmount())
    expect(mockFrames.active).toBe(false)
    c.state.value = 'running'
    advance(2000)
    c.play()
    mockFrames.cb!({ timestamp: 0, timeSinceFirstFrame: 0, timeSincePreviousFrame: 5000 })
    flush()
    expect([kept.mock.calls.length, dropped.mock.calls.length]).toEqual([0, 0])
  })

  it('re-compiles on a new declaration and resets the playhead', () => {
    let fx = FINITE
    const seen: { c?: KuiController } = {}
    const Probe = () => {
      seen.c = usePlayhead(declare(fx), false)
      return null
    }
    let tree!: ReactTestRenderer
    act(() => {
      tree = create(<Probe />)
    })
    seen.c!.play()
    advance(300)
    fx = 'fade-up 2000ms ease:linear'
    act(() => tree.update(<Probe />))
    expect([seen.c!.elapsed.value, seen.c!.state.value, seen.c!.declaration!.compiled.spanMs]).toEqual([0, 'idle', 2000])
  })
})
