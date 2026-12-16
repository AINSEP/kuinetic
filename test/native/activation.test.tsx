import { useContext } from 'react'
import { act, create } from 'react-test-renderer'
import type { ReactTestRenderer } from 'react-test-renderer'
import * as worklets from 'react-native-worklets'
import { Kui, useKui } from '../../src/native/index'
import type { KuiController } from '../../src/native/index'
import { instanceControl, resolveNativeActivation, startsOnMount } from '../../src/native/activation'
import { KuiPlayheadContext } from '../../src/native/context'

// Drive the UI-thread frame loop by hand, as playhead.test.tsx does.
const mockFrames = { cbs: [] as Array<(info: object) => void>, active: false, first: true }
jest.mock('react-native-reanimated', () => {
  const actual = jest.requireActual('react-native-reanimated')
  const { useRef: ref } = jest.requireActual('react')
  return Object.assign({ __esModule: true }, actual, {
    useFrameCallback: (cb: (info: object) => void) => {
      mockFrames.cbs.push(cb)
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
beforeEach(() => {
  mockFrames.cbs = []
  mockFrames.active = false
  jest.spyOn(worklets, 'scheduleOnUI').mockImplementation((fn: (...args: unknown[]) => void, ...args: unknown[]) => fn(...args))
  jest.spyOn(worklets, 'scheduleOnRN').mockImplementation((fn: (...args: unknown[]) => void, ...args: unknown[]) => fn(...args))
})
afterEach(() => jest.restoreAllMocks())

function advance(ms: number, which = -1) {
  if (!mockFrames.active) return
  const cb = mockFrames.cbs.at(which)!
  if (mockFrames.first) {
    mockFrames.first = false
    cb({ timestamp: 0, timeSinceFirstFrame: 0, timeSincePreviousFrame: null })
  }
  act(() => cb({ timestamp: 0, timeSinceFirstFrame: 0, timeSincePreviousFrame: ms }))
}

const seen: { c?: KuiController; ctl?: KuiController } = {}
const Probe = () => {
  seen.c = useContext(KuiPlayheadContext)
  return null
}
function render(element: React.ReactElement): ReactTestRenderer {
  let tree!: ReactTestRenderer
  act(() => {
    tree = create(element)
  })
  return tree
}
const pressable = (tree: ReactTestRenderer) => tree.root.findAll((node) => node.props.onPressIn !== undefined && node.type !== Kui.Pressable)[0]!
const fire = (tree: ReactTestRenderer, name: string, ...args: unknown[]) => act(() => pressable(tree).props[name](...args))
const FX = 'fade-up 1000ms ease:linear'
const snapshot = () => [seen.c!.state.value, seen.c!.elapsed.value]

describe('activation vocabulary', () => {
  it('resolves aliases and pairs through shared; only no on: or load plays on mount', () => {
    expect(resolveNativeActivation(undefined)).toBeUndefined()
    expect(resolveNativeActivation('tap')?.start).toEqual(resolveNativeActivation('click')!.start)
    expect(resolveNativeActivation('press/release')).toMatchObject({
      start: { kind: 'events', types: ['pointerdown'] }, end: { kind: 'events', types: ['pointerup'] },
    })
    expect(resolveNativeActivation('constructor')?.start).toEqual({ kind: 'events', types: ['constructor'] })
    expect([undefined, 'load', 'enter', 'manual', 'press', 'hover'].map((on) => startsOnMount(resolveNativeActivation(on)))).toEqual([true, true, false, false, false, false])
  })

  it('instanceControl reads progress and state off the playhead', () => {
    const calls: string[] = []
    const playhead = {
      pause: () => calls.push('pause'), play: () => calls.push('play'), seek: (p: number) => calls.push(`seek${p}`), rate: (r: number) => calls.push(`rate${r}`),
      progress: { value: undefined }, state: { value: 'paused' },
    } as unknown as KuiController
    const control = instanceControl(playhead, () => calls.push('reverse'))
    control.pause(); control.resume(); control.reverse(); control.seek(0.5); control.rate(2)
    expect([calls, control.progress, control.playState]).toEqual([['pause', 'play', 'reverse', 'seek0.5', 'rate2'], 0, 'paused'])
  })
})

describe('Kui hosts and on:', () => {
  it('without on: autoplays on mount (regression); on:enter and on:manual wait', () => {
    let tree = render(<Kui fx={FX}><Probe /></Kui>)
    expect(snapshot()).toEqual(['running', 0])
    act(() => tree.unmount())
    for (const on of ['enter', 'manual', 'press', 'hover']) {
      tree = render(<Kui fx={`${FX} on:${on}`}><Probe /></Kui>)
      expect(snapshot()).toEqual(['idle', 0])
      act(() => tree.unmount())
    }
    tree = render(<Kui fx={`${FX} on:load`}><Probe /></Kui>)
    expect(seen.c!.state.value).toBe('running')
    act(() => tree.unmount())
  })

  it('press-in plays forward and press-out reverses; user callbacks still fire', () => {
    const calls: string[] = []
    const tree = render(
      <Kui.Pressable fx={`${FX} on:press/release`} onPressIn={() => calls.push('in')} onPressOut={() => calls.push('out')} onPress={() => calls.push('press')}>
        <Probe />
      </Kui.Pressable>,
    )
    expect(snapshot()).toEqual(['idle', 0])
    fire(tree, 'onPressIn', {})
    advance(400)
    expect(snapshot()).toEqual(['running', 400])
    fire(tree, 'onPressOut', {})
    advance(150)
    expect(snapshot()).toEqual(['running', 250])
    advance(300)
    expect(snapshot()).toEqual(['finished', 0])
    fire(tree, 'onPressIn', {}) // re-press after the reverse finished: forward from 0
    advance(100)
    expect(snapshot()).toEqual(['running', 100])
    fire(tree, 'onPressIn', {}) // already forward and running: nothing changes
    fire(tree, 'onPress', {})
    expect(calls).toEqual(['in', 'out', 'in', 'in', 'press'])
    act(() => tree.unmount())
  })

  it('a second release while already reversing leaves the reverse running', () => {
    const tree = render(<Kui.Pressable fx={`${FX} on:press/release`}><Probe /></Kui.Pressable>)
    fire(tree, 'onPressIn', {})
    advance(400)
    fire(tree, 'onPressOut', {})
    fire(tree, 'onPressOut', {})
    advance(100)
    expect(snapshot()).toEqual(['running', 300])
    act(() => tree.unmount())
  })

  it('a cancelled press (press-out without press) settles back like a release', () => {
    const tree = render(<Kui.Pressable fx={`${FX} on:press/release`}><Probe /></Kui.Pressable>)
    fire(tree, 'onPressOut', {}) // nothing started: ignored
    expect(snapshot()).toEqual(['idle', 0])
    fire(tree, 'onPressIn', {})
    advance(1500)
    expect(snapshot()).toEqual(['finished', 1000])
    fire(tree, 'onPressOut', {}) // no onPress follows
    advance(1500)
    expect(snapshot()).toEqual(['finished', 0])
    act(() => tree.unmount())
  })

  it('tap (a completed press) starts on onPress, and an unpaired activation replays', () => {
    const tree = render(<Kui.Pressable fx={`${FX} on:tap`}><Probe /></Kui.Pressable>)
    fire(tree, 'onPressIn', {})
    expect(snapshot()).toEqual(['idle', 0])
    fire(tree, 'onPress', {})
    advance(1500)
    expect(snapshot()).toEqual(['finished', 1000])
    fire(tree, 'onPress', {})
    advance(100)
    expect(snapshot()).toEqual(['running', 100])
    act(() => tree.unmount())
  })

  it('injects no accessibility action, so TalkBack\'s click reaches onPress; the app\'s own actions pass through', () => {
    const handled: string[] = []
    const onAccessibilityAction = (e: { nativeEvent: { actionName: string } }) => handled.push(e.nativeEvent.actionName)
    const plain = render(<Kui.Pressable fx={`${FX} on:tap`}><Probe /></Kui.Pressable>)
    expect(pressable(plain).props.accessibilityActions).toBeUndefined()
    expect(pressable(plain).props.onAccessibilityAction).toBeUndefined()
    fire(plain, 'onPress', {}) // what RN synthesizes for an accessibility click
    expect(seen.c!.state.value).toBe('running')
    act(() => plain.unmount())
    const custom = [{ name: 'activate', label: 'Open' }, { name: 'more' }]
    const own = render(<Kui.Pressable fx={FX} accessibilityActions={custom} onAccessibilityAction={onAccessibilityAction} />)
    expect(pressable(own).props.accessibilityActions).toBe(custom)
    fire(own, 'onAccessibilityAction', { nativeEvent: { actionName: 'more' } })
    expect(handled).toEqual(['more'])
    act(() => own.unmount())
  })

  it('focus and blur drive a focus/blur pair; hover waits on its focusin half', () => {
    const user: string[] = []
    const tree = render(<Kui.Pressable fx={`${FX} on:focus/blur`} onFocus={() => user.push('f')} onBlur={() => user.push('b')}><Probe /></Kui.Pressable>)
    fire(tree, 'onFocus', {})
    advance(500)
    expect(snapshot()).toEqual(['running', 500])
    fire(tree, 'onBlur', {})
    advance(500)
    expect(snapshot()).toEqual(['finished', 0])
    expect(user).toEqual(['f', 'b'])
    act(() => tree.unmount())
    const hover = render(<Kui.Pressable fx={`${FX} on:hover/unhover`}><Probe /></Kui.Pressable>)
    fire(hover, 'onFocus', {})
    expect(seen.c!.state.value).toBe('running')
    act(() => hover.unmount())
  })

  it('actions: picks the verbs for the start and end edges through shared', () => {
    const tree = render(<Kui.Pressable fx={`${FX} on:press/release actions:restart/pause`}><Probe /></Kui.Pressable>)
    fire(tree, 'onPressIn', {})
    advance(400)
    expect(snapshot()).toEqual(['running', 400])
    fire(tree, 'onPressOut', {})
    expect(seen.c!.state.value).toBe('paused')
    fire(tree, 'onPressIn', {})
    expect(snapshot()).toEqual(['running', 0])
    act(() => tree.unmount())
  })

  it('a plain Kui has no press source, so a press activation just waits', () => {
    const tree = render(<Kui fx={`${FX} on:press`}><Probe /></Kui>)
    expect(snapshot()).toEqual(['idle', 0])
    act(() => tree.unmount())
  })
})

describe('present', () => {
  const mountPresence = (present: boolean, extra: object = {}) => {
    const exited = jest.fn()
    const element = (p: boolean) => (
      <Kui fx={FX} present={p} onExited={exited} {...extra}><Probe /></Kui>
    )
    const tree = render(element(present))
    return { tree, exited, set: (p: boolean) => act(() => tree.update(element(p))) }
  }
  const mounted = (tree: ReactTestRenderer) => tree.root.findAllByType(Probe).length

  it('retains the host while the exit plays, then removes it and calls onExited', () => {
    const { tree, exited, set } = mountPresence(true)
    advance(1500)
    expect(snapshot()).toEqual(['finished', 1000])
    set(false)
    expect([mounted(tree), exited.mock.calls.length]).toEqual([1, 0])
    advance(400)
    expect([mounted(tree), snapshot()]).toEqual([1, ['running', 600]])
    advance(800)
    expect([mounted(tree), exited.mock.calls.length]).toEqual([0, 1])
    set(false)
    expect(exited).toHaveBeenCalledTimes(1)
    act(() => tree.unmount())
  })

  it('re-entry mid-exit resumes forward from the current position without remounting', () => {
    const { tree, exited, set } = mountPresence(true)
    advance(1500)
    const node = tree.root.findByType(Probe)
    set(false)
    advance(400)
    set(true)
    advance(200)
    expect(snapshot()).toEqual(['running', 800])
    advance(500)
    expect([snapshot(), exited.mock.calls.length, tree.root.findByType(Probe) === node]).toEqual([['finished', 1000], 0, true])
    act(() => tree.unmount())
  })

  it('re-entering after the exit finished mounts again and plays forward from 0', () => {
    const { tree, exited, set } = mountPresence(true)
    advance(1500)
    set(false)
    advance(1500)
    expect(exited).toHaveBeenCalledTimes(1)
    set(true)
    expect(mounted(tree)).toBe(1)
    advance(300)
    expect(snapshot()).toEqual(['running', 300])
    act(() => tree.unmount())
  })

  it('exits at once when there is nothing to play back (no declaration, or still at 0)', () => {
    const exited = jest.fn()
    const bare = render(<Kui present onExited={exited}><Probe /></Kui>)
    act(() => bare.update(<Kui present={false} onExited={exited}><Probe /></Kui>))
    expect([bare.root.findAllByType(Probe).length, exited.mock.calls.length]).toEqual([0, 1])
    act(() => bare.unmount())
    const pending = render(<Kui fx={`${FX} on:press`} present><Probe /></Kui>)
    act(() => pending.update(<Kui fx={`${FX} on:press`} present={false}><Probe /></Kui>))
    expect(pending.root.findAllByType(Probe).length).toBe(0)
    act(() => pending.unmount())
  })

  it('absent at mount renders nothing and plays nothing; entering later plays forward from 0', () => {
    const { tree, exited, set } = mountPresence(false)
    expect([mounted(tree), mockFrames.active, exited.mock.calls.length]).toEqual([0, false, 0])
    set(true)
    expect(mounted(tree)).toBe(1)
    advance(300)
    expect(snapshot()).toEqual(['running', 300])
    act(() => tree.unmount())
  })

  it('a useKui controller that was played then exits, instead of staying mounted forever', () => {
    const exited = jest.fn()
    const Host = ({ present }: { present: boolean }) => {
      const c = useKui(`${FX} on:tap`)
      seen.ctl = c
      return <Kui motion={c} present={present} onExited={exited}><Probe /></Kui>
    }
    const tree = render(<Host present />)
    act(() => seen.ctl!.play())
    advance(100, 0)
    act(() => tree.update(<Host present={false} />))
    expect(tree.root.findAllByType(Probe).length).toBe(1)
    advance(300, 0)
    expect([tree.root.findAllByType(Probe).length, exited.mock.calls.length]).toEqual([0, 1])
    act(() => tree.unmount())
    const idle = render(<Host present />) // never played: nothing to reverse
    act(() => idle.update(<Host present={false} />))
    expect([idle.root.findAllByType(Probe).length, exited.mock.calls.length]).toEqual([0, 2])
    act(() => idle.unmount())
  })

  it('works on Kui.Pressable too, and a finished forward run does not end an unrelated exit', () => {
    const exited = jest.fn()
    const el = (p: boolean) => <Kui.Pressable fx={FX} present={p} onExited={exited}><Probe /></Kui.Pressable>
    const tree = render(el(true))
    advance(1500)
    act(() => tree.update(el(false)))
    advance(1500)
    expect(exited).toHaveBeenCalledTimes(1)
    act(() => tree.unmount())
  })
})
