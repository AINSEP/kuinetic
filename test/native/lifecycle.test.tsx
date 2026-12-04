import { useLayoutEffect } from 'react'
import { AccessibilityInfo, AppState } from 'react-native'
import type { AppStateStatus } from 'react-native'
import { act, create } from 'react-test-renderer'
import type { ReactTestRenderer } from 'react-test-renderer'
import * as worklets from 'react-native-worklets'
import { compileDeclaration } from '../../src/native/compile/index'
import type { KuiDeclaration } from '../../src/native/context'
import { Kui } from '../../src/native/kui'
import { useDevice } from '../../src/native/device'
import type { DeviceState } from '../../src/native/device'
import { usePlayhead } from '../../src/native/playhead/index'
import type { KuiController } from '../../src/native/playhead/index'
import { normalizeFx } from '../../src/shared/fx'

// Same hand-driven frame loop as playhead.test.tsx.
const mockFrames = { cb: undefined as undefined | ((info: object) => void), active: false, first: true }
jest.mock('react-native-reanimated', () => {
  const actual = jest.requireActual('react-native-reanimated')
  const { useRef: ref } = jest.requireActual('react')
  return Object.assign({ __esModule: true }, actual, {
    useFrameCallback: (cb: (info: object) => void) => {
      mockFrames.cb = cb
      return ref({
        setActive(on: boolean) {
          if (on && !mockFrames.active) mockFrames.first = true
          mockFrames.active = on
        },
      }).current
    },
  })
})
const queue: Array<() => void> = []
function advance(ms: number) {
  if (!mockFrames.active) return
  if (mockFrames.first) {
    mockFrames.first = false
    mockFrames.cb!({ timestamp: 0, timeSinceFirstFrame: 0, timeSincePreviousFrame: null })
  }
  mockFrames.cb!({ timestamp: 0, timeSinceFirstFrame: 0, timeSincePreviousFrame: ms })
  queue.splice(0).forEach((job) => job())
}

/** The OS, as a test drives it: the reduced-motion preference and the app state, with their listeners. */
const os = {
  reduced: false,
  app: 'active' as AppStateStatus,
  motionHandler: undefined as undefined | ((reduced: boolean) => void),
  appHandler: undefined as undefined | ((state: AppStateStatus) => void),
  removed: [] as string[],
  subscribed: 0,
}
const setReduced = (value: boolean) => act(() => os.motionHandler!(value))
const setApp = (state: AppStateStatus) => act(() => os.appHandler!(state))

beforeEach(() => {
  mockFrames.active = false
  os.reduced = false
  os.app = 'active'
  os.removed = []
  os.subscribed = 0
  jest.spyOn(worklets, 'scheduleOnUI').mockImplementation((fn: (...args: unknown[]) => void, ...args: unknown[]) => fn(...args))
  jest.spyOn(worklets, 'scheduleOnRN').mockImplementation((fn: (...args: unknown[]) => void, ...args: unknown[]) => {
    queue.push(() => fn(...args))
  })
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockImplementation(async () => os.reduced)
  jest.spyOn(AccessibilityInfo, 'addEventListener').mockImplementation(((_: string, handler: (reduced: boolean) => void) => {
    os.motionHandler = handler
    return { remove: () => os.removed.push('motion') }
  }) as typeof AccessibilityInfo.addEventListener)
  jest.spyOn(AppState, 'addEventListener').mockImplementation(((_: string, handler: (state: AppStateStatus) => void) => {
    os.appHandler = handler
    os.subscribed += 1
    return { remove: () => os.removed.push('app') }
  }) as typeof AppState.addEventListener)
  Object.defineProperty(AppState, 'currentState', { configurable: true, get: () => os.app })
})
const trees: ReactTestRenderer[] = []
const original = Object.getOwnPropertyDescriptor(AppState, 'currentState')!
afterEach(() => {
  act(() => trees.splice(0).forEach((tree) => tree.unmount()))
  jest.restoreAllMocks()
  Object.defineProperty(AppState, 'currentState', original)
})

const FINITE = 'fade-up 1000ms ease:linear'

function declare(fx: string): KuiDeclaration {
  const parsed = normalizeFx(fx)
  return { parsed, compiled: compileDeclaration(parsed) }
}

/** A host inside a `Kui.Provider` that autoplays; completion is listened for before the autoplay effect runs. */
async function mount(fx: string, options: { focused?: boolean; provider?: boolean; autoplay?: boolean } = {}) {
  const { focused = true, provider = true, autoplay = true } = options
  const declaration = declare(fx)
  const seen: { c?: KuiController; done: jest.Mock } = { done: jest.fn() }
  const Probe = () => {
    const c = usePlayhead(declaration, autoplay)
    seen.c = c
    useLayoutEffect(() => c.onComplete(seen.done), [c])
    return null
  }
  const element = (isFocused: boolean) => (provider ? <Kui.Provider focused={isFocused}><Probe /></Kui.Provider> : <Probe />)
  let tree!: ReactTestRenderer
  await act(async () => {
    tree = create(element(focused))
  })
  trees.push(tree)
  return {
    c: () => seen.c!,
    done: seen.done,
    tree,
    focus: (next: boolean) => act(() => tree.update(element(next))),
  }
}
/** Hands the shared OS snapshot out, as a second subscriber. */
const Device = ({ out }: { out: (state: DeviceState) => void }) => {
  out(useDevice())
  return null
}
const at = (c: KuiController) => [c.state.value, c.elapsed.value]

describe('compiled reduced-motion policy', () => {
  const policy = (fx: string) => compileDeclaration(normalizeFx(fx)).reducedMotion
  it('folds the live steps through shared: a loop disables, rm: only strengthens', () => {
    expect(policy(FINITE)).toBe('shorten')
    expect(policy('fade-up rm:crossfade')).toBe('crossfade')
    expect(policy('fade-up repeat:infinite')).toBe('disable')
    expect(policy('fade-up 400ms, orbit at:with')).toBe('disable')
    expect(policy('shine-sweep')).toBe('shorten') // unsupported on native: its policy is not counted
    const weak = compileDeclaration(normalizeFx('parallax-y rm:shorten timeline:view'))
    expect(weak.steps[0]?.support).toBe('supported')
    expect(weak.reducedMotion).toBe('disable')
    expect(weak.diagnostics.some((m) => m.includes('"rm:shorten" is weaker'))).toBe(true)
  })

  it('excludes trackless primitives and dropped steps from the policy fold', () => {
    const trackless = compileDeclaration(normalizeFx('parallax rm:shorten'))
    expect(trackless.steps[0]).toMatchObject({ support: 'unsupported', bindingProblems: ['"parallax": unsupported on native (no renderer)'] })
    expect(trackless.reducedMotion).toBe('shorten')
    expect(trackless.diagnostics).toEqual([])

    const conflict = compileDeclaration(normalizeFx('fade-up 400ms, parallax-y 400ms at:with'))
    expect(conflict.steps.map((step) => step.support)).toEqual(['supported', 'dropped'])
    expect(conflict.reducedMotion).toBe('shorten')
  })
})

describe('reduced motion', () => {
  it('disable settles an autoplaying host to its final state at mount, completing once', async () => {
    os.reduced = true
    const h = await mount('fade-up 1000ms ease:linear rm:disable')
    expect([...at(h.c()), h.c().progress.value, mockFrames.active, h.done.mock.calls.length]).toEqual(['finished', 1000, 1, false, 1])
    expect(h.c().samples.value[0]).toEqual({ progress: 1, state: 'after' })
  })

  it('shorten runs the whole declaration in about a frame; crossfade in 200ms', async () => {
    os.reduced = true
    const quick = await mount(FINITE)
    advance(1)
    expect([...at(quick.c()), quick.done.mock.calls.length]).toEqual(['finished', 1000, 1])
    const fade = await mount('fade-up 1000ms ease:linear rm:crossfade')
    advance(100)
    expect(at(fade.c())).toEqual(['running', 500])
    advance(100)
    expect([...at(fade.c()), fade.done.mock.calls.length]).toEqual(['finished', 1000, 1])
  })

  it('a loop rests where its finite steps end instead of running forever', async () => {
    os.reduced = true
    const h = await mount('fade-up 400ms ease:linear, orbit at:with')
    expect([...at(h.c()), h.c().progress.value, h.done.mock.calls.length]).toEqual(['finished', 400, undefined, 1])
    const only = await mount('orbit')
    expect([...at(only.c()), only.done.mock.calls.length]).toEqual(['finished', 0, 1])
  })

  it('settles a controller-driven host when play() is called, not at progress 0', async () => {
    os.reduced = true
    const h = await mount('fade-up 1000ms rm:disable', { autoplay: false })
    expect([...at(h.c()), h.done.mock.calls.length]).toEqual(['idle', 0, 0]) // the preference alone settles nothing
    h.c().play()
    expect(at(h.c())).toEqual(['finished', 1000])
    h.c().cancel()
    h.c().play()
    expect(at(h.c())).toEqual(['finished', 1000])
    h.c().restart()
    expect([...at(h.c()), h.done.mock.calls.length]).toEqual(['finished', 1000, 3])
  })

  it('an exit settles to its start: reverse then play lands on 0', async () => {
    os.reduced = true
    const h = await mount('fade-up 1000ms rm:disable')
    h.c().reverse()
    h.c().play()
    expect(at(h.c())).toEqual(['finished', 0])
  })

  it('turning it on mid-run settles a running playhead once; turning it off replays nothing', async () => {
    const h = await mount('fade-up 1000ms ease:linear rm:disable')
    advance(300)
    expect(at(h.c())).toEqual(['running', 300])
    await setReduced(true)
    expect([...at(h.c()), mockFrames.active, h.done.mock.calls.length]).toEqual(['finished', 1000, false, 1])
    await setReduced(false)
    advance(100)
    expect([...at(h.c()), h.done.mock.calls.length]).toEqual(['finished', 1000, 1])
    await setReduced(true)
    expect(h.done.mock.calls.length).toBe(1)
  })

  it('turning it on mid-run speeds a shorten run up, and off returns it to normal speed', async () => {
    const h = await mount(FINITE)
    advance(100)
    await setReduced(true)
    await setReduced(false)
    advance(100)
    expect(at(h.c())).toEqual(['running', 200])
    await setReduced(true)
    advance(1)
    expect([...at(h.c()), h.done.mock.calls.length]).toEqual(['finished', 1000, 1])
  })

  it('leaves an idle host that is waiting on its trigger alone, then settles it when played', async () => {
    const h = await mount('fade-up 1000ms rm:disable', { autoplay: false })
    expect(at(h.c())).toEqual(['idle', 0])
    await setReduced(true)
    expect([...at(h.c()), h.done.mock.calls.length]).toEqual(['idle', 0, 0])
    act(() => h.c().play())
    expect([...at(h.c()), h.done.mock.calls.length]).toEqual(['finished', 1000, 1])
  })

  it('reads the preference without a Provider, and a change event beats the late initial read', async () => {
    os.reduced = true
    const h = await mount('fade-up 1000ms rm:disable', { provider: false })
    expect(at(h.c())).toEqual(['finished', 1000])
    await act(async () => h.tree.unmount())
    let resolve!: (reduced: boolean) => void
    jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockImplementation(() => new Promise((r) => { resolve = r }))
    const late = await mount('fade-up 1000ms rm:disable', { provider: false })
    let device!: DeviceState
    let probe!: ReactTestRenderer
    await act(async () => {
      probe = create(<Device out={(d) => { device = d }} />)
    })
    trees.push(probe)
    await setReduced(true)
    expect(device.reducedMotion).toBe(true)
    await act(async () => resolve(false)) // the stale initial read lands after the event: it must not win
    expect([device.reducedMotion, device.reducedKnown]).toEqual([true, true])
    expect(at(late.c())).toEqual(['finished', 1000])
  })

  describe('cold start, before the OS has answered', () => {
    let answer!: (reduced: boolean) => void
    const coldMount = async (fx: string) => {
      jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockImplementation(() => new Promise((r) => { answer = r }))
      return mount(fx, { provider: false })
    }
    it('holds autoplay while the preference is unknown', async () => {
      const h = await coldMount(FINITE)
      expect(mockFrames.active).toBe(false)
      advance(500)
      expect(at(h.c())).toEqual(['running', 0])
    })
    it('answers reduced: settles without having run, completing once', async () => {
      const h = await coldMount('fade-up 1000ms rm:disable')
      advance(500)
      expect(at(h.c())).toEqual(['running', 0]) // armed, but no frame has run
      await act(async () => answer(true))
      expect([...at(h.c()), mockFrames.active, h.done.mock.calls.length]).toEqual(['finished', 1000, false, 1])
    })
    it('answers not reduced: plays from 0', async () => {
      const h = await coldMount(FINITE)
      await act(async () => answer(false))
      expect(mockFrames.active).toBe(true)
      advance(100)
      expect(at(h.c())).toEqual(['running', 100])
    })
  })
})

describe('app lifecycle', () => {
  it('backgrounding pauses the running playhead; foregrounding resumes from the same elapsed', async () => {
    const h = await mount(FINITE)
    advance(300)
    await setApp('background')
    expect(mockFrames.active).toBe(false)
    advance(5000)
    expect(at(h.c())).toEqual(['running', 300])
    await setApp('active')
    expect(mockFrames.active).toBe(true)
    advance(100)
    expect(at(h.c())).toEqual(['running', 400])
    await setApp('inactive')
    expect(mockFrames.active).toBe(false)
  })

  it('an app that starts in the background defers autoplay until it is active', async () => {
    os.app = 'background'
    const h = await mount(FINITE)
    expect([...at(h.c()), mockFrames.active]).toEqual(['running', 0, false])
    advance(100)
    expect(h.c().elapsed.value).toBe(0)
    await setApp('active')
    advance(100)
    expect(at(h.c())).toEqual(['running', 100])
  })

  it('an unfocused screen defers autoplay and pauses a run; focusing resumes it', async () => {
    const h = await mount(FINITE, { focused: false })
    expect(mockFrames.active).toBe(false)
    await h.focus(true)
    advance(200)
    expect(at(h.c())).toEqual(['running', 200])
    await h.focus(false)
    advance(200)
    expect([...at(h.c()), mockFrames.active]).toEqual(['running', 200, false])
    await h.focus(true)
    advance(200)
    expect(at(h.c())).toEqual(['running', 400])
  })

  it('a pause or finish during the hold stays paused or finished when it lifts', async () => {
    const h = await mount(FINITE)
    advance(200)
    await setApp('background')
    h.c().pause()
    await setApp('active')
    expect([mockFrames.active, ...at(h.c())]).toEqual([false, 'paused', 200])
    h.c().play()
    expect(mockFrames.active).toBe(true)
    advance(1000)
    advance(1000)
    expect(at(h.c())).toEqual(['finished', 1000])
    await setApp('background')
    await setApp('active')
    expect(mockFrames.active).toBe(false)
  })

  it('removes both OS listeners when the Provider unmounts, and subscribes once for many hosts', async () => {
    const h = await mount(FINITE)
    expect(os.subscribed).toBe(1)
    await act(async () => h.tree.unmount())
    expect(new Set(os.removed)).toEqual(new Set(['app', 'motion']))
    expect(os.removed).toHaveLength(2)
  })
})
