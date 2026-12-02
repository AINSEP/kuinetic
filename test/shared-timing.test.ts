import { describe, expect, it } from 'vitest'
import { compileTargets } from '../src/core/compile.js'
import { parse } from '../src/core/parse.js'
import { resolveSequence } from '../src/core/sequence.js'
import type { SequenceMember } from '../src/core/sequence.js'
import { gapRemap, playbackSpanMs, resolveRepeatGap, sampleElapsed } from '../src/shared/timing/playback.js'
import type { GapRemap, RepeatGapInput } from '../src/shared/timing/playback.js'
import {
  cascadeTime,
  endOfPlaybackMs,
  isPositionable,
  isReadableTime,
  memberRepeat,
  timeMs,
} from '../src/shared/timing/sequence.js'
import { catalogRegistry } from './support/registry.js'

const member = (overrides: Partial<SequenceMember> = {}): SequenceMember => ({
  name: 'fade-up',
  primitiveId: 'reveal',
  positionable: true,
  ...overrides,
})

function steps(members: SequenceMember[]) {
  const warnings: string[] = []
  return { steps: resolveSequence(members, 'time', (m) => warnings.push(m)), warnings }
}

describe('shared/timing/sequence — time reading and the cascade', () => {
  it('tells a readable time from an unreadable one, and zero from both', () => {
    expect(timeMs('600ms')).toBe(600)
    expect(timeMs('0.5s')).toBe(500)
    expect(timeMs('0ms')).toBe(0)
    expect(timeMs('banana')).toBeUndefined()
    expect(isReadableTime('0ms')).toBe(true)
    expect(isReadableTime('calc(1s / 2)')).toBe(false)
  })

  it('takes the first READABLE candidate, so an invalid keyed timing falls through like the cascade', () => {
    expect(cascadeTime(['banana', '300ms', '600ms'])).toBe('300ms')
    expect(cascadeTime([undefined, 'var(--x)', '600ms'])).toBe('600ms')
    expect(cascadeTime(['1s', '300ms'])).toBe('1s')
    expect(cascadeTime([undefined, 'banana', undefined])).toBeUndefined()
    expect(cascadeTime([])).toBeUndefined()
  })

  it('keeps an authored repeat, loops idle keyframe tracks implicitly, and nothing else', () => {
    expect(memberRepeat('3', true, true)).toBe('3')
    expect(memberRepeat(undefined, true, true)).toBe('infinite')
    expect(memberRepeat(undefined, true, false)).toBeUndefined()
    expect(memberRepeat(undefined, false, true)).toBeUndefined()
  })

  it('positions every keyframe track, and a JS primitive only when it declares a delay', () => {
    expect(isPositionable(true, false)).toBe(true)
    expect(isPositionable(false, true)).toBe(true)
    expect(isPositionable(false, false)).toBe(false)
  })

  it('ends a playback after every iteration and gap, then applies the signed offset', () => {
    expect(endOfPlaybackMs(0, 0, { durationMs: 600 })).toBe(600)
    expect(endOfPlaybackMs(100, -200, { durationMs: 600 })).toBe(500)
    expect(endOfPlaybackMs(100, 50, { durationMs: 600, repeat: '3' })).toBe(1950)
    expect(endOfPlaybackMs(0, 0, { durationMs: 400, repeat: '3', repeatDelay: 100 })).toBe(1400)
    expect(endOfPlaybackMs(0, 0, { durationMs: 400, repeat: '1', repeatDelay: 100 })).toBe(400)
  })

  it('handles fractional counts', () => {
    expect(endOfPlaybackMs(0, 0, { durationMs: 400, repeat: '2.5' })).toBe(1000)
  })
})

describe('resolveSequence over the shared arithmetic', () => {
  it('anchors at:after to the END of the previous segment and at:with to its START', () => {
    const lead = member({ name: 'a', delay: '300ms', duration: '600ms' })
    expect(steps([lead, member({ name: 'b', at: 'after' })]).steps[1]!.delayMs).toBe(900)
    expect(steps([lead, member({ name: 'b', at: 'with' })]).steps[1]!.delayMs).toBe(300)
    expect(steps([lead, member({ name: 'b', at: 'with-100ms' })]).steps[1]!.delayMs).toBe(200)
    expect(steps([lead, member({ name: 'b', at: 'with+100ms' })]).steps[1]!.delayMs).toBe(400)
  })

  it('signs offsets: negative overlaps, positive spaces, and the unit is read in ms or s', () => {
    const lead = member({ name: 'a', duration: '600ms' })
    expect(steps([lead, member({ at: '-200ms' })]).steps[1]!.delayMs).toBe(400)
    expect(steps([lead, member({ at: '+0.2s' })]).steps[1]!.delayMs).toBe(800)
    expect(steps([lead, member({ at: 'after-0.2s' })]).steps[1]!.delayMs).toBe(400)
  })

  it('lets at: win over a positional delay, warning that the delay is ignored', () => {
    const { steps: out, warnings } = steps([
      member({ name: 'a', duration: '600ms' }),
      member({ name: 'b', delay: '9s', at: '+100ms' }),
    ])
    expect(out[1]).toMatchObject({ delayMs: 700, sequenced: true })
    expect(warnings).toEqual([expect.stringContaining('the delay is ignored')])
  })

  it('prefers the positional duration over the cascaded one when measuring the end', () => {
    const out = steps([
      member({ name: 'a', duration: '200ms', cascadeDuration: '600ms' }),
      member({ at: 'after' }),
    ])
    expect(out.steps[1]!.delayMs).toBe(200)
  })

  it('measures a repeated, gapped predecessor over its whole playback', () => {
    const out = steps([
      member({ name: 'a', cascadeDuration: '400ms', repeat: '3', repeatDelay: 100 }),
      member({ at: 'after' }),
      member({ at: 'with' }),
    ])
    expect(out.steps.map((step) => step.delayMs)).toEqual([0, 1400, 1400])
  })

  it('refuses at:after following an implicit infinite loop but still allows at:with', () => {
    const loop = member({ name: 'pulse', repeat: memberRepeat(undefined, true, true), cascadeDuration: '1s' })
    const after = steps([loop, member({ name: 'b', at: 'after', delay: '50ms' })])
    expect(after.steps[1]).toMatchObject({ delayMs: 50, sequenced: false })
    expect(after.warnings).toEqual([
      expect.stringContaining('positional delay (50ms)'),
      expect.stringContaining('repeat:infinite'),
    ])
    expect(steps([loop, member({ name: 'b', at: 'with+10ms' })]).steps[1]).toMatchObject({
      delayMs: 10,
      sequenced: true,
    })
  })

  it('refuses at:after when the previous duration is unreadable', () => {
    const out = steps([member({ name: 'a', cascadeDuration: undefined }), member({ name: 'b', at: 'after' })])
    expect(out.steps[1]!.sequenced).toBe(false)
    expect(out.warnings).toEqual([expect.stringContaining('no readable duration')])
  })
})

describe('compileTargets — the sequencer sees the full list before the target split', () => {
  const registry = catalogRegistry()

  it('anchors a targeted segment to the untargeted segment before it', () => {
    const { targets, warnings } = compileTargets(parse('fade-up 600ms, count-up 400ms target:h1 at:-200ms'), registry, 'time')
    expect(warnings).toEqual([])
    expect(targets.map((t) => t.selector)).toEqual(['', 'h1'])
    expect(targets[1]!.plan.jsEffects[0]!.sequencedDelayMs).toBe(400)
  })

  it('anchors at:after to the end of the refused-then-kept repeat and its gap', () => {
    const source = 'fade-up 600ms repeat:3 repeat-delay:100ms, count-up 400ms target:h1 at:after'
    const { targets } = compileTargets(parse(source), registry, 'time')
    expect(targets[1]!.plan.jsEffects[0]!.sequencedDelayMs).toBe(2000)
  })

  it('measures the end from the repeat that survived refusal, not the one authored', () => {
    // Pinned timelines drop repeat:infinite, so the sequencer must not see it either.
    const { targets, warnings } = compileTargets(
      parse('fade-up 600ms repeat:infinite, count-up 400ms at:after'),
      registry,
      'pin',
    )
    expect(warnings).toEqual([expect.stringContaining('Dropping the repeat')])
    expect(targets[0]!.plan.jsEffects[0]!.sequencedDelayMs).toBe(600)
  })

  it('refuses the same at:after on a clock timeline, where the loop survives', () => {
    const { targets, warnings } = compileTargets(
      parse('fade-up 600ms repeat:infinite, count-up 400ms at:after'),
      registry,
      'time',
    )
    expect(warnings).toEqual([expect.stringContaining('so it never ends')])
    expect(targets[0]!.plan.jsEffects[0]!.sequencedDelayMs).toBeUndefined()
  })
})

describe('playbackSpanMs', () => {
  it('counts one gap between each neighbouring pair of plays', () => {
    expect(playbackSpanMs(400, 1)).toBe(400)
    expect(playbackSpanMs(400, 3)).toBe(1200)
    expect(playbackSpanMs(400, 3, 100)).toBe(1400)
    expect(playbackSpanMs(400, 2.5)).toBe(1000)
  })
})

describe('resolveRepeatGap', () => {
  const base: RepeatGapInput = {
    name: 'glow-pulse',
    repeat: '3',
    repeatDelay: 150,
    timeline: 'time',
    keyframeTrack: true,
    support: true,
  }
  const ask = (overrides: Partial<RepeatGapInput> = {}) => resolveRepeatGap({ ...base, ...overrides })

  it('keeps the gap on a whole repeat above one, or infinite, with support', () => {
    expect(ask()).toEqual({ repeatDelay: 150, warnings: [] })
    expect(ask({ repeat: 'infinite' })).toEqual({ repeatDelay: 150, warnings: [] })
  })

  it('refuses refused repeats and gaps with the eligibility sentence', () => {
    for (const repeat of [undefined, '1', '0', '2.5']) {
      const out = ask({ repeat })
      expect(out.repeatDelay).toBeUndefined()
      expect(out.warnings).toEqual([expect.stringContaining('explicit whole repeat count above one')])
    }
    expect(ask({ timeline: 'view' }).repeatDelay).toBeUndefined()
    expect(ask({ keyframeTrack: false }).warnings).toHaveLength(1)
  })

  it('names the browser when an eligible gap lacks timing support', () => {
    const out = ask({ support: false })
    expect(out.repeatDelay).toBeUndefined()
    expect(out.warnings).toEqual(['"glow-pulse" ignores repeat-delay: this browser lacks the required animation timing support'])
  })

  it('drops the gap silently under reduced motion', () => {
    expect(ask({ support: 'reduced' })).toEqual({ repeatDelay: undefined, warnings: [] })
  })
})

describe('gapRemap', () => {
  it('has nothing to hold for one play or fewer', () => {
    expect(gapRemap(400, 1, false, 100)).toBeUndefined()
    expect(gapRemap(400, 0.5, true, 100)).toBeUndefined()
  })

  it('trims one gap from a finite run and holds after each iteration', () => {
    expect(gapRemap(400, 3, false, 100)).toEqual({
      duration: 500,
      iterationStart: 0,
      iterations: 2.8,
      holdStartPct: 0,
      holdEndPct: 80,
    })
  })

  it('splits the gap into equal half-holds for alternate runs', () => {
    expect(gapRemap(400, 3, true, 100)).toEqual({
      duration: 500,
      iterationStart: 0.1,
      iterations: 2.8,
      holdStartPct: 10,
      holdEndPct: 90,
    })
  })

  it('stays infinite for an infinite run', () => {
    expect(gapRemap(400, Infinity, false, 100)!.iterations).toBe(Infinity)
  })
})

describe('sampleElapsed', () => {
  const at = (shape: Parameters<typeof sampleElapsed>[0], t: number) => sampleElapsed(shape, t)

  it('rests at the start with no plays and at the end with no duration', () => {
    expect(at({ durationMs: 400, count: 0 }, 100)).toEqual({ iteration: 0, progress: 0 })
    expect(at({ durationMs: 0, count: 3 }, 100)).toEqual({ iteration: 0, progress: 1 })
  })

  it('clamps negative time to the start', () => {
    expect(at({ durationMs: 400, count: 1 }, -50)).toEqual({ iteration: 0, progress: 0 })
  })

  it('samples a single play and holds its end', () => {
    const shape = { durationMs: 400, count: 1 }
    expect(at(shape, 100).progress).toBe(0.25)
    expect(at(shape, 400).progress).toBe(1)
    expect(at(shape, 9000)).toEqual({ iteration: 0, progress: 1 })
  })

  it('holds each iteration at its own end through a gap, restarting at zero', () => {
    const shape = { durationMs: 400, count: 3, gapMs: 100 }
    expect(at(shape, 450)).toEqual({ iteration: 0, progress: 1 })
    expect(at(shape, 500)).toEqual({ iteration: 1, progress: 0 })
    expect(at(shape, 1400)).toEqual({ iteration: 2, progress: 1 })
  })

  it('reverses odd iterations with yoyo, including at the boundaries', () => {
    const shape = { durationMs: 400, count: 3, gapMs: 100, yoyo: true }
    expect([0, 200, 400, 450, 500, 700, 900, 950, 1000, 1400, 5000].map((t) => at(shape, t).progress)).toEqual([
      0, 0.5, 1, 1, 1, 0.5, 0, 0, 0, 1, 1,
    ])
  })

  it('ends a yoyo with an even count reversed, back at the start', () => {
    const shape = { durationMs: 400, count: 2, yoyo: true }
    expect(at(shape, 800)).toEqual({ iteration: 1, progress: 0 })
  })

  it('ends a fractional count part-way through its last iteration', () => {
    expect(at({ durationMs: 400, count: 2.5 }, 900).progress).toBe(0.25)
    expect(at({ durationMs: 400, count: 2.5 }, 1000)).toEqual({ iteration: 2, progress: 0.5 })
    expect(at({ durationMs: 400, count: 0.5 }, 100).progress).toBe(0.25)
    expect(at({ durationMs: 400, count: 0.5 }, 5000)).toEqual({ iteration: 0, progress: 0.5 })
  })

  it('never settles for an infinite count', () => {
    const shape = { durationMs: 100, count: Infinity, yoyo: true }
    expect(at(shape, 125).progress).toBe(0.75)
    expect(at(shape, 250)).toEqual({ iteration: 2, progress: 0.5 })
    expect(at({ durationMs: 100, count: Infinity }, 125).progress).toBe(0.25)
  })

  /** The WAAPI effect `gapRemap` describes, evaluated the way the browser would. */
  function remapped(remap: GapRemap, alternate: boolean, t: number): number {
    const end = remap.iterationStart + remap.iterations
    const position = Math.min(remap.iterationStart + t / remap.duration, end)
    const iteration = Math.floor(position)
    const local = position - iteration
    const start = remap.holdStartPct / 100
    const stop = remap.holdEndPct / 100
    const ramp = Math.min(Math.max((local - start) / (stop - start), 0), 1)
    return alternate && iteration % 2 === 1 ? 1 - ramp : ramp
  }

  it.each([false, true])('agrees with the remapped WAAPI timing (alternate: %s)', (alternate) => {
    const remap = gapRemap(400, 3, alternate, 100)!
    const shape = { durationMs: 400, count: 3, gapMs: 100, yoyo: alternate }
    for (const t of [0, 100, 200, 420, 475, 520, 700, 880, 940, 1020, 1200, 1390, 2000]) {
      expect(at(shape, t).progress).toBeCloseTo(remapped(remap, alternate, t), 9)
    }
  })
})
