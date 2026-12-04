import { I18nManager, View } from 'react-native'
import { act, create } from 'react-test-renderer'
import type { ReactTestRenderer } from 'react-test-renderer'
import * as worklets from 'react-native-worklets'
import * as reanimated from 'react-native-reanimated'
import { useLayoutEffect } from 'react'
import { answerOs } from './os'
import { Kui } from '../../src/native/index'
import { usePlayhead } from '../../src/native/playhead/index'
import type { KuiController } from '../../src/native/playhead/index'
import type { KuiProps } from '../../src/native/index'
import { compileDeclaration } from '../../src/native/compile/index'
import { styleAt, styleSet } from '../../src/native/style'
import { normalizeFx } from '../../src/shared/fx'

// Drive the UI-thread frame loop by hand, as playhead.test.tsx does.
const mockFrames = { cb: undefined as undefined | ((info: object) => void), active: false, first: true }
jest.mock('react-native-reanimated', () => {
  const actual = jest.requireActual('react-native-reanimated')
  const { useRef: ref } = jest.requireActual('react')
  return Object.assign({ __esModule: true }, actual, {
    useFrameCallback: (cb: (info: object) => void) => {
      mockFrames.cb = cb
      return ref({
        isActive: false,
        setActive(on: boolean) {
          if (on && !mockFrames.active) mockFrames.first = true
          mockFrames.active = on
        },
      }).current
    },
  })
})
function advance(ms: number) {
  if (!mockFrames.active) return
  act(() => {
    if (mockFrames.first) {
      mockFrames.first = false
      mockFrames.cb!({ timestamp: 0, timeSinceFirstFrame: 0, timeSincePreviousFrame: null })
    }
    mockFrames.cb!({ timestamp: 0, timeSinceFirstFrame: 0, timeSincePreviousFrame: ms })
  })
}
beforeEach(() => {
  mockFrames.active = false
  jest.spyOn(worklets, 'scheduleOnUI').mockImplementation((fn: (...args: unknown[]) => void, ...args: unknown[]) => fn(...args))
  jest.spyOn(worklets, 'scheduleOnRN').mockImplementation((fn: (...args: unknown[]) => void, ...args: unknown[]) => fn(...args))
})
const trees: ReactTestRenderer[] = []
afterEach(() => {
  act(() => trees.splice(0).forEach((tree) => tree.unmount()))
  jest.restoreAllMocks()
})

function mount(props: KuiProps): ReactTestRenderer {
  let tree!: ReactTestRenderer
  act(() => {
    tree = create(<Kui testID="host" {...props} />)
  })
  trees.push(tree)
  return tree
}
const host = (tree: ReactTestRenderer) => tree.root.findAllByType(View).find((node) => node.props.testID === 'host')!

const getAnimatedStyle = (reanimated as unknown as { getAnimatedStyle(component: object): Record<string, unknown> }).getAnimatedStyle
function style(tree: ReactTestRenderer) {
  const { flexGrow, flexShrink, ...paint } = getAnimatedStyle(host(tree))
  expect({ flexGrow, flexShrink }).toEqual({ flexGrow: 1, flexShrink: 1 })
  return paint
}
const at = (props: KuiProps, ms: number) => {
  const tree = mount(props)
  advance(0)
  advance(ms)
  return style(tree)
}
const LINEAR = 'ease:linear'

describe('entrances', () => {
  it('fade-up runs opacity and translateY from its from-values to the host, at 0, 50 and 100%', () => {
    const tree = mount({ fx: `fade-up 1000ms ${LINEAR}` })
    expect(host(tree)).toHaveAnimatedStyle({ opacity: 0, transform: [{ translateX: 0 }, { translateY: 24 }] })
    advance(500)
    expect(host(tree)).toHaveAnimatedStyle({ opacity: 0.5, transform: [{ translateX: 0 }, { translateY: 12 }] })
    advance(500)
    expect(host(tree)).toHaveAnimatedStyle({ opacity: 1, transform: [{ translateX: 0 }, { translateY: 0 }] })
  })

  it('reads an authored distance, in px and in % of the host', () => {
    expect(at({ fx: `fade-up 1000ms ${LINEAR} distance:40px` }, 500).transform).toEqual([{ translateX: 0 }, { translateY: 20 }])
    expect(at({ fx: `fade-up 1000ms ${LINEAR} distance:50%` }, 500).transform).toEqual([{ translateX: 0 }, { translateY: '25%' }])
  })

  it('zoom-in scales from 0.92 to the rest scale', () => {
    expect(at({ fx: `zoom-in 1000ms ${LINEAR}` }, 0).transform).toEqual([{ scale: 0.92 }])
    expect(at({ fx: `zoom-in 1000ms ${LINEAR}` }, 500).transform).toEqual([{ scale: 0.96 }])
    expect(at({ fx: `zoom-in 1000ms ${LINEAR}` }, 1000).transform).toEqual([{ scale: 1 }])
  })

  it('rotate-in turns through degrees, with the pivot only when the effect pins one', () => {
    const half = at({ fx: `rotate-in 1000ms ${LINEAR} angle:90deg origin:right-angle` }, 500)
    expect(half).toMatchObject({ transform: [{ rotate: '45deg' }], transformOrigin: '0% 0%' })
    expect(at({ fx: `rotate-in 1000ms ${LINEAR}` }, 500)).not.toHaveProperty('transformOrigin')
  })

  it('an omitted end is the host\'s own style, and the author\'s transform entries follow the effect', () => {
    const own = { opacity: 0.5, transform: [{ rotate: '3deg' }] }
    expect(at({ fx: `fade-in 1000ms ${LINEAR}`, style: own }, 0).opacity).toBe(0)
    expect(at({ fx: `fade-in 1000ms ${LINEAR}`, style: own }, 500)).toMatchObject({ opacity: 0.25, transform: [{ rotate: '3deg' }] })
    expect(at({ fx: `fade-in 1000ms ${LINEAR}`, style: own }, 1000).opacity).toBe(0.5)
    const both = at({ fx: `zoom-in 1000ms ${LINEAR}`, style: own }, 0)
    expect(both.transform).toEqual([{ scale: 0.92 }, { rotate: '3deg' }])
    expect(both.opacity).toBe(0.5)
  })

  it('a static rotation holds its angle; a bare rotate-static leaves the host alone', () => {
    expect(at({ fx: 'rotate-static angle:12deg' }, 0).transform).toEqual([{ rotate: '12deg' }])
    expect(at({ fx: 'rotate-static' }, 0)).toEqual({})
  })

  it('a host with no fx keeps its own style', () => {
    expect(style(mount({ style: { opacity: 0.4 } }))).toEqual({ opacity: 0.4 })
  })
})

describe('composition', () => {
  it('steps on different channels compose, in translate, rotate, scale order', () => {
    expect(at({ fx: `fade-up 1000ms ${LINEAR}, zoom-in 1000ms ${LINEAR} at:with` }, 500)).toEqual({
      opacity: 0.5,
      transform: [{ translateX: 0 }, { translateY: 12 }, { scale: 0.96 }],
    })
    expect(at({ fx: `zoom-in 1000ms ${LINEAR}, rotate-in 1000ms ${LINEAR} angle:90deg at:with` }, 500).transform)
      .toEqual([{ rotate: '45deg' }, { scale: 0.96 }])
  })

  it('a step that has not started holds its from-values, unless an earlier step already holds the channel', () => {
    expect(at({ fx: `fade-up 400ms ${LINEAR}, zoom-in 400ms ${LINEAR} at:+200ms` }, 0).transform).toEqual([{ translateX: 0 }, { translateY: 24 }, { scale: 0.92 }])
    // fade-out follows fade-in on opacity: before it starts it must not undo the fade-in.
    const handoff = `fade-in 200ms ${LINEAR}, fade-out 200ms ${LINEAR} at:after`
    expect(at({ fx: handoff }, 100).opacity).toBe(0.5)
    expect(at({ fx: handoff }, 300).opacity).toBe(0.5)
    expect(at({ fx: handoff }, 400).opacity).toBe(0)
  })

  it('additive steps on one channel add their values', () => {
    const shake = at({ fx: 'shake-error 300ms' }, 20).transform as Array<{ translateX: number }>
    const bounce = at({ fx: 'icon-bounce 300ms' }, 20).transform as Array<{ translateX: number; translateY: number }>
    const both = at({ fx: 'shake-error 300ms, icon-bounce 300ms at:with' }, 20).transform as Array<{ translateX: number; translateY: number }>
    expect(both[0]!.translateX).toBeCloseTo(shake[0]!.translateX + bounce[0]!.translateX)
    expect(both[1]!.translateY).toBeCloseTo(bounce[1]!.translateY)
  })
})

describe('right-to-left', () => {
  afterEach(() => jest.restoreAllMocks())
  const rtl = (isRTL: boolean) => jest.spyOn(I18nManager, 'getConstants').mockReturnValue({ isRTL } as ReturnType<typeof I18nManager.getConstants>)

  it('physical slides are not flipped; inline slides follow the direction', () => {
    for (const isRTL of [false, true]) {
      rtl(isRTL)
      expect((at({ fx: `slide-left 1000ms ${LINEAR}` }, 0).transform as object[])[0]).toEqual({ translateX: -100 })
    }
    rtl(false)
    expect((at({ fx: `slide-inline-start 1000ms ${LINEAR}` }, 0).transform as object[])[0]).toEqual({ translateX: -100 })
    rtl(true)
    expect((at({ fx: `slide-inline-start 1000ms ${LINEAR}` }, 0).transform as object[])[0]).toEqual({ translateX: 100 })
  })
})

describe('multi-stop tracks', () => {
  it('interpolate between the stops around the progress, and rest at the base past an omitted end', () => {
    const track = { channels: [{ channel: 'opacity' as const, unit: '' as const, stops: [{ at: 0.2, value: 0 }, { at: 0.6, value: 1 }] }] }
    const input = { steps: [{ step: 0, infinite: false, additive: false, track }], base: { opacity: 0.5, transform: [] }, dir: 1 }
    const opacity = (progress: number) => styleAt(input, [{ progress, state: 'active' }], false).opacity
    const seen = [0, 0.2, 0.4, 0.6, 0.8, 1].map((p) => opacity(p) as number)
    seen.forEach((value, i) => expect(value).toBeCloseTo([0.5, 0, 0.5, 1, 0.75, 0.5][i]!))
  })
})

describe('settled loops and styles on other hosts', () => {
  it('a loop on a settled playhead paints nothing, so the host shows its own style', () => {
    const steps = styleSet(compileDeclaration(normalizeFx(`rotate-in 400ms ${LINEAR} repeat:infinite, fade-up 400ms at:with`)))
    const input = { steps, base: { opacity: 1, transform: [] }, dir: 1 }
    const samples = [{ progress: 0.5, state: 'active' as const }, { progress: 1, state: 'after' as const }]
    expect(styleAt(input, samples, false).transform).toEqual([{ translateX: 0 }, { translateY: 0 }, { rotate: '-4deg' }])
    expect(styleAt(input, samples, true).transform).toEqual([{ translateX: 0 }, { translateY: 0 }])
    expect(styleAt(input, [], false)).toEqual({})
  })

  it('leaves a Pressable\'s style function alone and says it cannot paint motion into it', () => {
    const messages: string[] = []
    const reporter = { warn: (m: string) => { messages.push(m) } }
    let tree!: ReactTestRenderer
    act(() => {
      tree = create(
        <Kui.Provider reporter={reporter}>
          <Kui.Pressable fx={`fade-in 1000ms ${LINEAR}`} style={() => ({ backgroundColor: 'red' })} />
          <Kui.Pressable style={() => ({ backgroundColor: 'blue' })} />
        </Kui.Provider>,
      )
    })
    trees.push(tree)
    expect(messages).toEqual([expect.stringContaining('`style` is a function')])
    const handed = tree.root.findAllByType(Kui.Pressable).map((p) => p.props.style)
    expect(handed.map((fn: () => object) => fn())).toEqual([{ backgroundColor: 'red' }, { backgroundColor: 'blue' }])
  })
})

// Last: it flips the shared OS reduced-motion snapshot, which later hosts would read back asynchronously.
describe('reduced motion crossfade', () => {
  it('fades the host in over the run and moves nothing', async () => {
    answerOs(true)
    let tree!: ReactTestRenderer
    await act(async () => {
      tree = create(<Kui testID="host" fx={`fade-up 1000ms ${LINEAR} rm:crossfade`} style={{ opacity: 0.8, transform: [{ rotate: '3deg' }] }} />)
    })
    trees.push(tree)
    advance(100)
    expect(style(tree)).toEqual({ opacity: 0.4, transform: [{ rotate: '3deg' }] })
    advance(100)
    expect(style(tree)).toEqual({ opacity: 0.8, transform: [{ rotate: '3deg' }] })
    expect(styleAt({ reduced: 'crossfade', steps: [], base: { opacity: 1, transform: [] }, dir: 1 }, [], false)).toEqual({ opacity: 1 })
  })
})

describe('reduced motion disable', () => {
  it('paints the host\'s own style for the steps, not their end values', async () => {
    answerOs(true)
    const paint = async (fx: string, extra: object = {}) => {
      let tree!: ReactTestRenderer
      await act(async () => {
        tree = create(<Kui testID="host" fx={fx} {...extra} />)
      })
      trees.push(tree)
      advance(50)
      return tree
    }
    expect(style(await paint('fade-out 1000ms rm:disable'))).toEqual({ opacity: 1 })
    expect(style(await paint('fade-out 1000ms rm:disable', { style: { opacity: 0.6 } }))).toEqual({ opacity: 0.6 })
    expect(style(await paint('zoom-out 1000ms rm:disable', { style: { transform: [{ rotate: '3deg' }] } }))).toEqual({ opacity: 1, transform: [{ rotate: '3deg' }] })
    expect(style(await paint('rotate-static angle:15deg rm:disable'))).toEqual({ opacity: 1 })
    expect(style(await paint('slide-up 1000ms rm:disable'))).toEqual({ opacity: 1 })
  })
})

describe('controller swap', () => {
  it('repaints from the new controller when the declaration object stays the same', () => {
    const parsed = normalizeFx(`fade-up 1000ms ${LINEAR}`)
    const declaration = { parsed, compiled: compileDeclaration(parsed) }
    const ctl: KuiController[] = []
    const Pair = ({ use }: { use: 0 | 1 }) => {
      const a = usePlayhead(declaration, false)
      const b = usePlayhead(declaration, false)
      useLayoutEffect(() => {
        ctl[0] = a
        ctl[1] = b
      })
      return <Kui testID="host" motion={use === 0 ? a : b} />
    }
    let tree!: ReactTestRenderer
    act(() => {
      tree = create(<Pair use={0} />)
    })
    trees.push(tree)
    act(() => {
      ctl[0]!.seek(0.5)
      ctl[1]!.seek(1)
    })
    expect(host(tree)).toHaveAnimatedStyle({ opacity: 0.5 })
    act(() => tree.update(<Pair use={1} />))
    expect(host(tree)).toHaveAnimatedStyle({ opacity: 1 })
  })
})
