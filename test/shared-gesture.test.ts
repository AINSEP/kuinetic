// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { presetFromDescriptor } from '../src/effects/catalog/descriptor-bindings.js'
import { GESTURE_PRESETS as WEB_PRESETS, registerGestures } from '../src/effects/gestures/index.js'
import { GESTURE_PRIMITIVES } from '../src/effects/gestures/primitives.js'
import { Registry } from '../src/core/registry.js'
import * as web from '../src/core/gesture.js'
import {
  DRAGGABLE_DESCRIPTOR,
  DRAGGABLE_PARAMETERS,
  GESTURE_PRESETS,
  MAGNETIC_PRESETS,
  PRESSABLE_DESCRIPTOR,
  SPRING_PARAMETERS,
  SWIPEABLE_DESCRIPTOR,
} from '../src/shared/gesture/descriptors.js'
import {
  clampTo,
  measureRange,
  nearestStop,
  parseDetents,
  parsePeriods,
  project,
  unboundedRange,
} from '../src/shared/gesture/drag.js'
import type { DragRange, LimitMeasure } from '../src/shared/gesture/drag.js'
import * as math from '../src/shared/gesture/math.js'
import type { ReleaseMode } from '../src/shared/gesture/math.js'
import {
  createSpringTimeline,
  DEFAULT_SPRING,
  MAX_SETTLE_MS,
  springConfigFrom,
  stepSpring,
  validSpringConfig,
} from '../src/shared/spring.js'

const at = (x: number, y: number, time: number) => ({ x, y, time })
const vector = (vx: number, vy: number, dx = 0, dy = 0) => ({ dx, dy, vx, vy })

describe('core/gesture shim', () => {
  it('re-exports the shared arithmetic', () => {
    expect(web.velocityFrom).toBe(math.velocityFrom)
    expect(web.swipeDirection).toBe(math.swipeDirection)
    expect(web.rubberBand).toBe(math.rubberBand)
  })
})

describe('velocity and swipe', () => {
  it('measures from the oldest sample inside the window, and a sample on the cutoff counts', () => {
    const samples = [at(0, 0, 0), at(50, 10, 50), at(100, 20, 100)]
    expect(math.velocityFrom(samples)).toEqual({ vx: 1000, vy: 200 })
    // One millisecond older than the cutoff is outside the window.
    expect(math.velocityFrom([at(0, 0, 0), at(10, 0, 1), at(20, 0, 101)])).toEqual({ vx: 100, vy: 0 })
  })

  it('reports rest for too few samples or a zero-length window', () => {
    expect(math.velocityFrom([])).toEqual({ vx: 0, vy: 0 })
    expect(math.velocityFrom([at(1, 1, 1)])).toEqual({ vx: 0, vy: 0 })
    expect(math.velocityFrom([at(0, 0, 5), at(10, 0, 5)])).toEqual({ vx: 0, vy: 0 })
  })

  it('classifies swipes, giving a tie to the horizontal axis', () => {
    expect(math.swipeDirection(vector(400, 100), 300)).toBe('right')
    expect(math.swipeDirection(vector(-400, 100), 300)).toBe('left')
    expect(math.swipeDirection(vector(100, 400), 300)).toBe('down')
    expect(math.swipeDirection(vector(100, -400), 300)).toBe('up')
    expect(math.swipeDirection(vector(-500, 500), 300)).toBe('left')
    expect(math.swipeDirection(vector(299, -299), 300)).toBeNull()
    expect(math.swipeDirection(vector(300, 0), 300)).toBe('right')
  })
})

describe('axis lock', () => {
  it('zeroes the locked-away axis and leaves both untouched', () => {
    const v = vector(10, 20, 3, 4)
    expect(math.applyAxis(v, 'x')).toEqual({ dx: 3, dy: 0, vx: 10, vy: 0 })
    expect(math.applyAxis(v, 'y')).toEqual({ dx: 0, dy: 4, vx: 0, vy: 20 })
    expect(math.applyAxis(v, 'both')).toBe(v)
  })

  it('freezes a dominant lock on the stronger displacement, with a tie choosing x', () => {
    expect(math.dominantAxis({ dx: 5, dy: -9 })).toBe('y')
    expect(math.dominantAxis({ dx: -9, dy: 5 })).toBe('x')
    expect(math.dominantAxis({ dx: 6, dy: -6 })).toBe('x')
    expect(math.dominantAxis({ dx: 0, dy: 0 })).toBe('x')
  })
})

describe('cancellation', () => {
  it('ends a cancelled release at rest only when the host opted in', () => {
    const v = vector(900, -400, 12, 8)
    expect(math.endVector(v, true, true)).toEqual({ dx: 12, dy: 8, vx: 0, vy: 0 })
    expect(math.endVector(v, true, false)).toBe(v)
    expect(math.endVector(v, false, true)).toBe(v)
    expect(v.vx).toBe(900)
  })

  it('does not launch a spring from a cancelled release', () => {
    const cancelled = math.endVector(vector(900, 0), true, true)
    const mode: ReleaseMode = { returns: false, inertia: true, momentum: 0.2, target: (_, v) => v }
    expect(math.releasePlan({ x: 40, y: 0 }, cancelled, mode).x).toEqual({ velocity: 0, destination: 40 })
  })
})

describe('rubber band and resistance', () => {
  it('damps past the edge and never exceeds the limit', () => {
    expect(math.rubberBand(0, 100)).toBe(0)
    expect(math.rubberBand(100, 100)).toBeCloseTo(64.516129, 5)
    expect(math.rubberBand(-100, 100)).toBeCloseTo(-64.516129, 5)
    expect(math.rubberBand(50, 100, 0.5)).toBe(50)
    expect(math.rubberBand(1e9, 100)).toBeLessThan(100)
    expect(math.rubberBand(10, 0)).toBe(0)
  })

  it('passes the delta through when there is no bound', () => {
    expect(math.resist(30, 0, 0.55)).toBe(30)
    expect(math.resist(100, 100, 0.55)).toBeCloseTo(64.516129, 5)
  })
})

describe('release plan', () => {
  const free = (extra: Partial<ReleaseMode> = {}): ReleaseMode => ({
    returns: false,
    inertia: false,
    momentum: 0.2,
    target: (_, value) => value,
    ...extra,
  })
  const release = vector(500, -300)

  it('carries momentum only with inertia', () => {
    expect(math.releasePlan({ x: 10, y: 20 }, release, free({ inertia: true }))).toEqual({
      x: { velocity: 500, destination: 110 },
      y: { velocity: -300, destination: -40 },
    })
    expect(math.releasePlan({ x: 10, y: 20 }, release, free())).toEqual({
      x: { velocity: 0, destination: 10 },
      y: { velocity: 0, destination: 20 },
    })
  })

  it('returns to the origin without losing the release velocity', () => {
    expect(math.releasePlan({ x: 10, y: 20 }, release, free({ returns: true, inertia: true }))).toEqual({
      x: { velocity: 500, destination: 0 },
      y: { velocity: -300, destination: 0 },
    })
  })

  it('resolves x before y through the target hook', () => {
    const asked: string[] = []
    math.releasePlan({ x: 1, y: 2 }, release, free({ target: (axis, v) => (asked.push(axis), v) }))
    expect(asked).toEqual(['x', 'y'])
  })
})

describe('detents', () => {
  it('picks the nearest stop and keeps the earlier one on a tie', () => {
    expect(nearestStop([0, 100], 50)).toBe(0)
    expect(nearestStop([100, 0], 50)).toBe(100)
    expect(nearestStop([0, 100, 200], 149)).toBe(100)
    expect(nearestStop([0, 100, 200], 151)).toBe(200)
    expect(nearestStop([], 7)).toBe(7)
  })

  it('parses space-separated pixel stops and flags a bad entry', () => {
    expect(parseDetents('')).toEqual({ stops: [], valid: true })
    expect(parseDetents(' 0  120 240 ')).toEqual({ stops: [0, 120, 240], valid: true })
    expect(parseDetents('0 x').valid).toBe(false)
  })

  it('clamps a detent into the measured range', () => {
    expect(clampTo(nearestStop([0, 500], 400), [0, 300])).toBe(300)
    expect(clampTo(-4, [0, 300])).toBe(0)
    expect(clampTo(40, unboundedRange().x)).toBe(40)
  })
})

describe('wrap periods', () => {
  it('reads one period for both axes, two for each, none for empty', () => {
    expect(parsePeriods('')).toEqual({ periods: { x: 0, y: 0 }, valid: true })
    expect(parsePeriods('320').periods).toEqual({ x: 320, y: 320 })
    expect(parsePeriods('320 240')).toEqual({ periods: { x: 320, y: 240 }, valid: true })
  })

  it('refuses extra, zero, negative and non-numeric periods', () => {
    for (const bad of ['1 2 3', '0', '-5', 'a']) {
      expect(parsePeriods(bad)).toEqual({ periods: { x: 0, y: 0 }, valid: false })
    }
  })

  it('wraps negative and overshooting values into the period', () => {
    expect(project(-30, { period: 100 })).toBe(70)
    expect(project(250, { period: 100 })).toBe(50)
    expect(project(100, { period: 100 })).toBe(0)
    expect(project(-30, { period: 0 })).toBe(-30)
  })
})

describe('bounds and resize', () => {
  const base: LimitMeasure = {
    outer: { left: 100, top: 50, width: 400, height: 200 },
    host: { left: 150, top: 80, right: 250, bottom: 130 },
    box: { offsetWidth: 400, offsetHeight: 200, clientLeft: 2, clientTop: 2, clientWidth: 396, clientHeight: 196 },
    displayed: { x: 10, y: 5 },
  }
  const before: DragRange = { x: [1, 2], y: [3, 4] }

  it('measures the translation range relative to the displayed offset', () => {
    expect(measureRange(base, before, 'both')).toEqual({ x: [-38, 258], y: [-23, 123] })
  })

  it('keeps the previous range on a locked-away axis', () => {
    expect(measureRange(base, before, 'x')).toEqual({ x: [-38, 258], y: [3, 4] })
    expect(measureRange(base, before, 'y')).toEqual({ x: [1, 2], y: [-23, 123] })
  })

  it('divides out a scaled box and re-measures after a resize', () => {
    const halved = { ...base, outer: { left: 100, top: 50, width: 200, height: 100 } }
    expect(measureRange(halved, before, 'both')).toEqual({ x: [-88, 108], y: [-53, 43] })
    const resized = { ...base, outer: { ...base.outer, left: 40 }, displayed: { x: 30, y: 5 } }
    expect(measureRange(resized, before, 'both').x).toEqual([-78, 218])
  })

  it('orders the range when the host is larger than its box', () => {
    const wide = { ...base, host: { left: 150, top: 80, right: 700, bottom: 400 } }
    expect(measureRange(wide, before, 'both')).toEqual({ x: [-192, -38], y: [-147, -23] })
  })

  it('treats a box with no layout size as unscaled', () => {
    const empty = {
      ...base,
      outer: { left: 100, top: 50, width: 0, height: 0 },
      box: { ...base.box, offsetWidth: 0, offsetHeight: 0 },
    }
    expect(measureRange(empty, before, 'both')).toEqual({ x: [-38, 258], y: [-23, 123] })
  })

  it('rubber-bands past a limit and holds inside it', () => {
    const limits = { range: [0, 100] as [number, number], reach: 80, resistance: 0.55 }
    expect(project(50, { period: 0, limits })).toBe(50)
    expect(project(130, { period: 0, limits })).toBeCloseTo(132.432432, 5)
    expect(project(-30, { period: 0, limits })).toBeCloseTo(-32.432432, 5)
    // A limited drag ignores its wrap period.
    expect(project(130, { period: 50, limits })).toBeCloseTo(132.432432, 5)
  })
})

describe('spring timeline', () => {
  const C = DEFAULT_SPRING

  it('flags a refused config and falls back to the defaults', () => {
    expect(createSpringTimeline({ ...C, stiffness: NaN }).rejected).toBe(true)
    expect(createSpringTimeline(C).rejected).toBe(false)
    for (const bad of [{ mass: 0 }, { restVelocity: 0 }, { restDisplacement: -1 }, { damping: 0 }, { stiffness: 0 }]) {
      expect(validSpringConfig({ ...C, ...bad })).toBe(false)
    }
    const fallback = createSpringTimeline({ ...C, mass: 0 })
    fallback.aim(100, 0)
    fallback.advance(16)
    expect(fallback.state()).toEqual(stepSpring({ value: 0, velocity: 0 }, 100, C, 0.016))
  })

  it('integrates elapsed time and settles on the target', () => {
    const run = createSpringTimeline(C)
    run.aim(100, 0)
    expect(run.advance(16)).toEqual({ done: false })
    expect(run.state().value).toBeCloseTo(2.613852, 5)
    const near = createSpringTimeline(C)
    near.adopt(99.99)
    near.aim(100, 0)
    expect(near.advance(16)).toEqual({ done: true })
    expect(near.state()).toEqual({ value: 100, velocity: 0 })
  })

  it('returns a copy of its state', () => {
    const run = createSpringTimeline(C)
    run.adopt(3, 4)
    run.state().value = 99
    expect(run.state()).toEqual({ value: 3, velocity: 4 })
  })

  it('keeps value and velocity when retargeted mid-flight', () => {
    const run = createSpringTimeline(C)
    run.aim(100, 0)
    run.advance(16)
    const flying = run.state()
    run.aim(-50, 16)
    expect(run.state()).toEqual(flying)
    run.advance(32)
    expect(run.state()).toEqual(stepSpring(flying, -50, C, 0.016))
  })

  it('replaces the live velocity only when one is given', () => {
    const run = createSpringTimeline(C)
    run.adopt(5, 70)
    run.aim(100, 0)
    expect(run.state().velocity).toBe(70)
    run.aim(100, 0, 0)
    expect(run.state().velocity).toBe(0)
  })

  it('integrates the full step under a pending frame, not the gap since the retarget', () => {
    const flown = () => {
      const run = createSpringTimeline(C)
      run.aim(100, 0)
      run.advance(16)
      return run
    }
    const pending = flown()
    pending.aim(200, 31, undefined, true)
    pending.advance(32)
    const idle = flown()
    idle.aim(200, 31)
    idle.advance(32)
    const start = flown().state()
    expect(pending.state()).toEqual(stepSpring(start, 200, C, 0.016))
    expect(idle.state()).toEqual(stepSpring(start, 200, C, 0.001))
  })

  it('picks up mid-throw from where the spring got to, with no jump and no stale velocity', () => {
    const throwing = createSpringTimeline(C)
    throwing.adopt(0, 800)
    throwing.aim(400, 0)
    throwing.advance(16)
    throwing.advance(32)
    const heldAt = throwing.state().value
    // The finger takes over: the offset is read where the spring was, and the grab zeroes velocity.
    throwing.adopt(heldAt, 0)
    expect(throwing.state()).toEqual({ value: heldAt, velocity: 0 })
    throwing.aim(heldAt, 40)
    expect(throwing.advance(56)).toEqual({ done: true })
    expect(throwing.state()).toEqual({ value: heldAt, velocity: 0 })
  })

  it('aborts a run that outlives its settle budget, and renews the budget on each aim', () => {
    expect(MAX_SETTLE_MS).toBe(10_000)
    const run = createSpringTimeline(C)
    run.aim(100, 0)
    expect(run.advance(9999)).toEqual({ done: false })
    expect(run.advance(10_000)).toEqual({ done: true, warning: 'spring exceeded 10000ms settle budget' })
    expect(run.state()).toEqual({ value: 100, velocity: 0 })

    const renewed = createSpringTimeline(C)
    renewed.aim(100, 0)
    renewed.advance(9000)
    renewed.aim(100, 9000, undefined, true)
    expect(renewed.advance(10_500)).toEqual({ done: false })
    expect(renewed.advance(19_000).warning).toBe('spring exceeded 10000ms settle budget')
  })

  it('aborts on non-finite state or target and lands on a finite value', () => {
    for (const target of [NaN, Infinity]) {
      const run = createSpringTimeline(C)
      run.aim(target, 0)
      expect(run.advance(16)).toEqual({ done: true, warning: 'spring produced non-finite state' })
      expect(run.state()).toEqual({ value: 0, velocity: 0 })
    }
  })

  it('builds a gesture spring from authored constants', () => {
    expect(springConfigFrom((name, fallback) => (name === 'damping' ? 18 : fallback))).toEqual({
      ...C,
      damping: 18,
    })
  })
})

describe('gesture descriptors', () => {
  it('lists the twelve v1 rows and the magnetic pair', () => {
    expect(GESTURE_PRESETS.map((row) => row.name)).toEqual([
      'drag', 'drag-x', 'drag-y', 'drag-inertia', 'throwable', 'elastic-pull', 'rubber-band',
      'snap-back', 'swipe', 'swipe-x', 'swipe-y', 'long-press',
    ])
    expect(MAGNETIC_PRESETS.map((row) => row.name)).toEqual(['magnetic', 'magnetic-snap'])
    expect(GESTURE_PRESETS.every((row) => row.phase === 'state' && row.track === undefined)).toBe(true)
  })

  it('carries the release rules as parameter overrides', () => {
    const rows = Object.fromEntries(GESTURE_PRESETS.map((row) => [row.name, row.params]))
    expect(rows['throwable']).toEqual({ inertia: 'true', damping: '18' })
    expect(rows['elastic-pull']).toEqual({ return: 'true', bounds: '80' })
    expect(rows['rubber-band']).toEqual({ return: 'true', bounds: '120' })
    expect(rows['snap-back']).toEqual({ return: 'true', stiffness: '260' })
    expect(rows['drag']).toBeUndefined()
  })

  it('defaults the spring to the shared constants', () => {
    expect(SPRING_PARAMETERS.stiffness.default).toBe(String(DEFAULT_SPRING.stiffness))
    expect(SPRING_PARAMETERS.damping.default).toBe(String(DEFAULT_SPRING.damping))
    expect(SPRING_PARAMETERS.mass.default).toBe(String(DEFAULT_SPRING.mass))
    expect(Object.keys(DRAGGABLE_PARAMETERS).slice(0, 3)).toEqual(['stiffness', 'damping', 'mass'])
  })

  it('binds to the web catalog unchanged', () => {
    const ids = new Map(GESTURE_PRIMITIVES.map((primitive) => [primitive.id, primitive]))
    expect(ids.get('draggable')!.channels).toEqual([...DRAGGABLE_DESCRIPTOR.channels])
    // Equal in every value, but the row owns its own copy of each spec.
    expect(ids.get('draggable')!.parameters).toStrictEqual(DRAGGABLE_DESCRIPTOR.parameters)
    expect(ids.get('draggable')!.parameters).not.toBe(DRAGGABLE_DESCRIPTOR.parameters)
    expect(ids.get('draggable')!.parameters.stiffness).not.toBe(DRAGGABLE_DESCRIPTOR.parameters.stiffness)
    expect(ids.get('swipeable')!.channels).toEqual([...SWIPEABLE_DESCRIPTOR.channels])
    expect(ids.get('pressable')!.channels).toEqual([...PRESSABLE_DESCRIPTOR.channels])
    expect(ids.get('magnetic')!.supportedTimelines).toEqual(['time', 'pointer'])
    expect(ids.get('magnetic')!.supportedActivations).toEqual(['load', 'manual'])
    expect(ids.get('magnetic')!.defaultActivation).toBe('load')
    expect(ids.get('magnetic')!.reducedMotion).toBe('disable')
    expect(ids.get('magnetic')!.perfClass).toBe('continuous')
    expect(WEB_PRESETS.map((preset) => preset.name)).toEqual([
      ...GESTURE_PRESETS.map((row) => row.name),
      ...MAGNETIC_PRESETS.map((row) => row.name),
    ])
    expect(WEB_PRESETS[4]).toEqual({
      name: 'throwable',
      primitive: 'draggable',
      params: { inertia: 'true', damping: '18' },
      phase: 'state',
    })
    expect('keyframes' in WEB_PRESETS[0]!).toBe(false)
    expect(presetFromDescriptor(GESTURE_PRESETS[1]!)).toEqual(WEB_PRESETS[1])
    const registry = registerGestures(new Registry())
    expect(registry.resolve('snap-back')!.preset.params).toEqual({ return: 'true', stiffness: '260' })
  })
})
