import { useContext } from 'react'
import { act, create } from 'react-test-renderer'
import type { ReactTestRenderer } from 'react-test-renderer'
import * as worklets from 'react-native-worklets'
import { Kui, useKui } from '../../src/native/index'
import type { KuiController, Reporter } from '../../src/native/index'
import { KuiCompiledContext, KuiPlayheadContext } from '../../src/native/context'
import type { CompiledDeclaration } from '../../src/native/compile/index'

// This file checks what a host attaches, not timing: UI work runs at once and the frame loop is inert.
jest.mock('react-native-reanimated', () => {
  const actual = jest.requireActual('react-native-reanimated')
  const { useRef } = jest.requireActual('react')
  return Object.assign({ __esModule: true }, actual, {
    useFrameCallback: () => useRef({ isActive: false, callbackId: 0, setActive: () => undefined }).current,
  })
})
beforeEach(() => {
  jest.spyOn(worklets, 'scheduleOnUI').mockImplementation((fn: (...args: unknown[]) => void, ...args: unknown[]) => fn(...args))
})
afterEach(() => jest.restoreAllMocks())

function render(element: React.ReactElement): ReactTestRenderer {
  let tree!: ReactTestRenderer
  act(() => {
    tree = create(element)
  })
  return tree
}

describe('Kui playhead wiring', () => {
  it('a plain host owns an auto-playing playhead and shares it with the layers below', () => {
    const seen: { playhead?: KuiController } = {}
    const Probe = () => {
      seen.playhead = useContext(KuiPlayheadContext)
      return null
    }
    const tree = render(<Kui fx="fade-up 400ms"><Probe /></Kui>)
    expect(seen.playhead?.declaration?.compiled.spanMs).toBe(400)
    expect(seen.playhead?.state.value).toBe('running')
    act(() => tree.unmount())
  })

  it('a host without fx does not start anything', () => {
    const seen: { playhead?: KuiController } = {}
    const Probe = () => {
      seen.playhead = useContext(KuiPlayheadContext)
      return null
    }
    const tree = render(<Kui><Probe /></Kui>)
    expect(seen.playhead?.state.value).toBe('idle')
    act(() => tree.unmount())
  })

  it('motion owns the declaration; fx and data-kui beside it are ignored with one warning', () => {
    const messages: string[] = []
    const reporter: Reporter = { warn: (m) => { messages.push(m) } }
    const seen: { c?: KuiController; compiled?: CompiledDeclaration; playhead?: KuiController } = {}
    const Controlled = () => {
      seen.c = useKui('zoom-in 250ms')
      return (
        <Kui motion={seen.c} fx="fade-up 400ms" data-kui="fade-up 900ms">
          <Probe />
        </Kui>
      )
    }
    const Probe = () => {
      seen.compiled = useContext(KuiCompiledContext)
      seen.playhead = useContext(KuiPlayheadContext)
      return null
    }
    const tree = render(<Kui.Provider reporter={reporter}><Controlled /></Kui.Provider>)
    expect(seen.compiled?.steps.map((s) => s.effect)).toEqual(['zoom-in'])
    expect(seen.playhead).toBe(seen.c)
    expect(seen.c!.state.value).toBe('idle')
    expect(messages).toEqual(['`motion` is set: its declaration wins and `fx` / `data-kui` are ignored'])
    act(() => tree.unmount())
  })

  it('motion alone reports nothing from the host, and useKui reports its own diagnostics once', () => {
    const messages: string[] = []
    const reporter: Reporter = { warn: (m) => { messages.push(m) } }
    const Controlled = () => <Kui motion={useKui('nope-effect 250ms')} />
    const tree = render(<Kui.Provider reporter={reporter}><Controlled /></Kui.Provider>)
    expect(messages).toEqual(['unknown effect "nope-effect"'])
    act(() => tree.unmount())
  })
})
