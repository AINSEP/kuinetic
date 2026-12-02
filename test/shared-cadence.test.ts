import { describe, expect, it } from 'vitest'
import {
  cadenceAction,
  clampPeriod,
  cyclesFor,
  everyToMs,
  MAX_FRAME_MS,
  MIN_PERIOD_MS,
  motionActive,
  spinAdvance,
} from '../src/shared/timing/cadence.js'
import type { MotionPauses } from '../src/shared/timing/cadence.js'

describe('period rules', () => {
  it('floors to 2s, keeping sign, and zero or non-finite is off', () => {
    expect(MIN_PERIOD_MS).toBe(2000)
    expect(clampPeriod(500)).toBe(2000)
    expect(clampPeriod(-500)).toBe(-2000)
    expect(clampPeriod(5000)).toBe(5000)
    expect(clampPeriod(0)).toBe(0)
    expect(clampPeriod(Number.NaN)).toBe(0)
    expect(clampPeriod(Infinity)).toBe(0)
  })

  it('caps a frame and resumes without a leap', () => {
    expect(cyclesFor(50, 1000)).toBe(0.05)
    expect(cyclesFor(5000, 1000)).toBe(MAX_FRAME_MS / 1000)
    expect(cyclesFor(-5, 1000)).toBe(0)
    expect(spinAdvance(null, 99999, 1000)).toBe(0)
    expect(spinAdvance(100, 150, 1000)).toBe(0.05)
  })

  it('reads every: times', () => {
    expect(everyToMs('2.6s')).toBe(2600)
    expect(everyToMs(' 900ms ')).toBe(900)
    expect(Number.isNaN(everyToMs('abc'))).toBe(true)
  })
})

describe('motionActive pause and resume', () => {
  const running: MotionPauses = {
    userPaused: false, hovered: false, focused: false, onscreen: true,
    gesture: false, held: false, viewing: false, scopePaused: false, hidden: false,
  }
  it('runs when nothing pauses it', () => {
    expect(motionActive(running)).toBe(true)
  })
  it('each reason pauses alone and lifts alone', () => {
    for (const key of Object.keys(running) as Array<keyof MotionPauses>) {
      const paused = { ...running, [key]: key !== 'onscreen' }
      expect(motionActive(paused), key).toBe(false)
      expect(motionActive({ ...paused, [key]: key === 'onscreen' }), key).toBe(true)
    }
  })
  it('stays paused while a second reason holds', () => {
    expect(motionActive({ ...running, userPaused: true, hidden: true })).toBe(false)
    expect(motionActive({ ...running, hidden: true })).toBe(false)
  })
})

describe('cadenceAction', () => {
  const done = { status: 'active', done: true }
  it('activates a never-activated element, and only that', () => {
    expect(cadenceAction('ready', true, [{ status: 'ready' }])).toBe('activate')
  })
  it('skips when nothing is installed', () => {
    for (const status of [undefined, 'pending', 'failed']) {
      expect(cadenceAction(status, false, [{ status }])).toBe('skip')
    }
  })
  it('cycles hooks instead of replaying', () => {
    expect(cadenceAction('active', true, [done])).toBe('cycle')
  })
  it('replays when finite work is complete', () => {
    expect(cadenceAction('active', false, [done])).toBe('replay')
    expect(cadenceAction('active', false, [done, { status: 'failed' }, { status: 'active' }])).toBe('replay')
  })
  it('skips busy ticks, never replaying over finite work', () => {
    expect(cadenceAction('active', false, [done, { status: 'active', done: false }])).toBe('skip')
  })
  it('skips when a member is missing, ready or pending', () => {
    expect(cadenceAction('active', false, [done, { status: undefined }])).toBe('skip')
    expect(cadenceAction('active', false, [done, { status: 'ready' }])).toBe('skip')
    expect(cadenceAction('active', false, [done, { status: 'pending' }])).toBe('skip')
  })
  it('skips a declaration with no finite work', () => {
    expect(cadenceAction('active', false, [{ status: 'active' }])).toBe('skip')
  })
})
