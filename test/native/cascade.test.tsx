import { useContext } from 'react'
import type { ReactElement, ReactNode } from 'react'
import { View } from 'react-native'
import { act, create } from 'react-test-renderer'
import type { ReactTestRenderer } from 'react-test-renderer'
import * as worklets from 'react-native-worklets'
import { Kui } from '../../src/native/index'
import type { Reporter } from '../../src/native/index'
import { KuiPlayheadContext } from '../../src/native/context'
import type { KuiController } from '../../src/native/playhead/index'

// The UI-thread frame loop is device behaviour; the delay is what the playhead starts at.
jest.mock('react-native-reanimated', () => {
  const actual = jest.requireActual('react-native-reanimated')
  const { useRef: ref } = jest.requireActual('react')
  return Object.assign({ __esModule: true }, actual, {
    useFrameCallback: () => ref({ isActive: false, setActive() {} }).current,
  })
})

const ups = () => jest.spyOn(worklets, 'scheduleOnUI').mockImplementation((fn: (...args: unknown[]) => void, ...args: unknown[]) => fn(...args))
beforeEach(() => {
  ups()
})
const trees: ReactTestRenderer[] = []
afterEach(() => {
  act(() => trees.splice(0).forEach((tree) => tree.unmount()))
  jest.restoreAllMocks()
})

const heads = new Map<string, KuiController>()
function Probe({ id }: Readonly<{ id: string }>) {
  heads.set(id, useContext(KuiPlayheadContext)!)
  return null
}

/** A child that reports its playhead under `id`. */
const child = (id: string, fx = 'fade-up 200ms', children?: ReactNode) => (
  <Kui key={id} fx={fx}>
    <Probe id={id} />
    {children}
  </Kui>
)

function render(element: ReactElement): ReactTestRenderer {
  let tree!: ReactTestRenderer
  act(() => {
    tree = create(element)
  })
  trees.push(tree)
  return tree
}

/** The lead-in each child waits, in ms: its playhead starts at minus that. */
const delays = (...ids: string[]) => ids.map((id) => 0 - heads.get(id)!.elapsed.value)
const restartAll = (...ids: string[]) => act(() => ids.forEach((id) => heads.get(id)!.restart()))

describe('parent cascade', () => {
  beforeEach(() => heads.clear())

  it('cascade staggers the keyed children by rank', () => {
    render(<Kui fx="cascade:65ms">{['a', 'b', 'c', 'd'].map((id) => child(id))}</Kui>)
    expect(delays('a', 'b', 'c', 'd')).toEqual([0, 65, 130, 195])
  })

  it('spread spends the budget over the group, and order:end reverses it', () => {
    render(<Kui fx="spread:600ms">{['a', 'b', 'c', 'd'].map((id) => child(id))}</Kui>)
    expect(delays('a', 'b', 'c', 'd')).toEqual([0, 200, 400, 600])
    render(<Kui fx="cascade:65ms order:end">{['e', 'f', 'g', 'h'].map((id) => child(id))}</Kui>)
    expect(delays('e', 'f', 'g', 'h')).toEqual([195, 130, 65, 0])
  })

  it('cols ranks through the grid and along restricts it to one axis', () => {
    const kids = ['a', 'b', 'c', 'd'].map((id) => child(id))
    render(<Kui fx="cascade:100ms cols:2">{kids}</Kui>)
    expect(delays('a', 'b', 'c', 'd').map(Math.round)).toEqual([0, 100, 100, 141])
    render(<Kui fx="cascade:100ms cols:2 along:x">{['e', 'f', 'g', 'h'].map((id) => child(id))}</Kui>)
    expect(delays('e', 'f', 'g', 'h')).toEqual([0, 100, 0, 100])
    render(<Kui fx="cascade:100ms cols:2 along:y">{['i', 'j', 'k', 'l'].map((id) => child(id))}</Kui>)
    expect(delays('i', 'j', 'k', 'l')).toEqual([0, 0, 100, 100])
  })

  it('a nested group starts inside its parent beat; deeper non-Kui nesting is not ranked', () => {
    render(
      <Kui fx="cascade:100ms">
        {child('a')}
        <Kui key="g" fx="cascade:50ms">
          <Probe id="g" />
          {child('g1')}
          {child('g2')}
        </Kui>
        {child('c', 'fade-up 200ms', <View><Kui fx="fade-up 200ms"><Probe id="deep" /></Kui></View>)}
      </Kui>,
    )
    expect(delays('a', 'g', 'g1', 'g2', 'c', 'deep')).toEqual([0, 100, 100, 150, 200, 0])
  })

  it('unranked children: no declaration, a motion controller, text, and hosts outside any group', () => {
    const Controlled = () => {
      const c = useContext(KuiPlayheadContext)
      return c ? <Kui motion={c}><Probe id="motion" /></Kui> : null
    }
    render(
      <Kui fx="cascade:65ms">
        {child('a')}
        <Kui key="plain"><Probe id="plain" /></Kui>
        <Controlled key="wrapper" />
        {'text'}
        {child('b')}
      </Kui>,
    )
    expect(delays('a', 'b')).toEqual([0, 65])
    expect(delays('plain')).toEqual([0])
    render(<View>{child('solo')}</View>)
    expect(delays('solo')).toEqual([0])
  })

  it('reordering keys re-ranks the next run and does not replay a host that already ran', () => {
    const list = (ids: string[]) => <Kui fx="cascade:65ms">{ids.map((id) => child(id))}</Kui>
    const tree = render(list(['a', 'b', 'c']))
    act(() => heads.get('a')!.seek(1)) // a replay would cancel this back to 0
    const parked = heads.get('a')!.elapsed.value
    expect(parked).toBeGreaterThan(0)
    act(() => tree.update(list(['c', 'a', 'b'])))
    expect(heads.get('a')!.elapsed.value).toBe(parked)
    restartAll('a', 'b', 'c')
    expect(delays('c', 'a', 'b')).toEqual([0, 65, 130])
  })

  it('removing a child re-ranks the rest, and a late arrival waits its rank', () => {
    const list = (ids: string[]) => <Kui fx="cascade:65ms">{ids.map((id) => child(id))}</Kui>
    const tree = render(list(['a', 'b', 'c', 'd']))
    act(() => tree.update(list(['a', 'c', 'd'])))
    restartAll('a', 'c', 'd')
    expect(delays('a', 'c', 'd')).toEqual([0, 65, 130])
    act(() => tree.update(list(['a', 'c', 'd', 'e'])))
    expect(delays('e')).toEqual([195])
  })

  it('reports grammar problems, unreadable times, cols:auto and a lone along once, in dev', () => {
    const pending: Parameters<typeof requestAnimationFrame>[0][] = []
    jest.spyOn(globalThis, 'requestAnimationFrame').mockImplementation((callback) => pending.push(callback))
    const messages: string[] = []
    const reporter: Reporter = { warn: (message) => messages.push(message) }
    const groups = (extra: ReactNode) => (
      <Kui.Provider reporter={reporter}>
        <Kui fx="cascade:var(--gap) cols:auto along:x order:sideways">{child('a')}{child('b')}{extra}</Kui>
        <Kui fx="spread:calc(1s) along:y">{child('c')}</Kui>
      </Kui.Provider>
    )
    const tree = render(groups(null))
    // An ambiguous first native layout deliberately resolves to the fallback.
    const cell = tree.root.findAllByType(View).find(({ props }) => props.collapsable === false && typeof props.onLayout === 'function')!
    act(() => cell.props.onLayout({ nativeEvent: { layout: { x: 0, y: 0, width: 0, height: 40 } } }))
    act(() => pending.splice(0).forEach((callback) => callback(0)))
    act(() => tree.update(groups(child('d')))) // re-ranked with the same complaints: not repeated
    expect(messages.filter((m) => m.includes('not a plain time'))).toHaveLength(2)
    expect(messages.filter((m) => m.includes('cols:auto'))).toHaveLength(1)
    expect(messages.filter((m) => m.includes('along:'))).toHaveLength(2)
    expect(messages.some((m) => m.includes('order:sideways'))).toBe(true)
    expect(delays('a', 'b', 'c')).toEqual([0, 0, 0])
  })

  it('stays quiet in production', () => {
    const dev = __DEV__
    ;(globalThis as unknown as { __DEV__: boolean }).__DEV__ = false
    const reporter: Reporter = { warn: jest.fn() }
    render(<Kui.Provider reporter={reporter}><Kui fx="cascade:var(--gap)">{child('a')}</Kui></Kui.Provider>)
    ;(globalThis as unknown as { __DEV__: boolean }).__DEV__ = dev
    expect(reporter.warn).not.toHaveBeenCalled()
  })
})
