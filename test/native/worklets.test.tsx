import { act, create } from 'react-test-renderer'
import { normalizedProgress, sampleDeclaration, sampleStep } from '../../src/native/playhead/sample'
import { usePlayhead } from '../../src/native/playhead/index'
import { styleAt } from '../../src/native/style'
import { compileDeclaration } from '../../src/native/compile/index'
import { movePan, panTransform, settlePan } from '../../src/native/gesture/pan'
import { releasePan } from '../../src/native/gesture/release'
import { normalizeFx } from '../../src/shared/fx'
import { swipeDirection } from '../../src/shared/gesture/math'
import { playbackSpanMs, sampleElapsed } from '../../src/shared/timing/playback'

const mockFrame: { cb?: (info: object) => void } = {}
jest.mock('react-native-reanimated', () => {
  const actual = jest.requireActual('react-native-reanimated')
  return Object.assign({ __esModule: true }, actual, {
    useFrameCallback: (cb: (info: object) => void) => {
      mockFrame.cb = cb
      return { setActive() {} }
    },
  })
})

type Worklet = ((...args: never[]) => unknown) & { __workletHash?: unknown; __closure?: Record<string, unknown> }

/** Every function the roots capture, transitively through the Babel plugin's `__closure`. */
function reachable(roots: Worklet[]): Map<string, Worklet> {
  const found = new Map<string, Worklet>()
  const visit = (fn: Worklet) => {
    if (found.has(fn.name) && found.get(fn.name) === fn) return
    found.set(fn.name, fn)
    for (const value of Object.values(fn.__closure ?? {})) if (typeof value === 'function' && !value.name.startsWith('cov_')) visit(value as Worklet) // coverage's own counter is not ours
  }
  roots.forEach(visit)
  return found
}

describe('worklet directives', () => {
  it('every function the UI thread can reach through the sampler, styleAt and shared timing is a worklet', () => {
    const all = reachable([sampleDeclaration, sampleStep, normalizedProgress, styleAt, sampleElapsed, playbackSpanMs] as Worklet[])
    expect([...all.keys()]).toEqual(expect.arrayContaining([
      'applyCurve', 'applyPaint', 'pressProgress', 'shadowAt', 'applyStep', 'authoredTransforms', 'fold', 'groupSample', 'normalizedProgress',
      'nextPose', 'paintOf', 'paintTransforms', 'pathTransform', 'pivotOffset', 'playbackSpanMs', 'reducedAt', 'sampleArcLength',
      'sampleDeclaration', 'sampleElapsed', 'samplePathTravel', 'sampleStep', 'styleAt', 'styleEntry', 'transformOf',
      'turnTransform', 'tweenValue', 'valueAt',
    ]))
    for (const [name, fn] of all) expect([name, typeof fn.__workletHash]).toEqual([name, 'number'])
  })

  it('the frame callback is a worklet too', () => {
    const declaration = { parsed: normalizeFx('fade-up'), compiled: compileDeclaration(normalizeFx('fade-up')) }
    const Probe = () => {
      usePlayhead(declaration, false)
      return null
    }
    let tree!: ReturnType<typeof create>
    act(() => {
      tree = create(<Probe />)
    })
    act(() => tree.unmount())
    expect(typeof (mockFrame.cb as Worklet).__workletHash).toBe('number')
  })

  it('keeps pan, swipe and spring math and all reachable shared functions on the UI thread', () => {
    const all = reachable([movePan, panTransform, settlePan, releasePan, swipeDirection] as Worklet[])
    expect([...all.keys()]).toEqual(expect.arrayContaining([
      'applyAxis', 'clampTo', 'displayOffset', 'dominantAxis', 'movePan', 'nearestStop', 'panTransform',
      'project', 'resist', 'rubberBand', 'settlePan',
      'animateRelease', 'endVector', 'finishRelease', 'isSettled', 'releasePan', 'releasePlan', 'stepSpring', 'swipeDirection',
    ]))
    for (const [name, fn] of all) expect([name, typeof fn.__workletHash]).toEqual([name, 'number'])
  })
})
