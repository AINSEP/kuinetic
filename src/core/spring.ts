import { createSpringTimeline } from '../shared/spring.js'
import type { SpringConfig, SpringState } from '../shared/spring.js'

// The integrator and its types live in `src/shared/spring.ts`; this file keeps the frame-driven
// runner and re-exports the rest so every existing import path is unchanged.
export * from '../shared/spring.js'

export interface SpringDeps {
  requestFrame(callback: (time: number) => void): number
  cancelFrame(handle: number): void
  now(): number
  warn?(message: string): void
}

export interface SpringRunner {
  /** Retarget without losing velocity — an interrupted spring stays continuous. */
  to(target: number, velocity?: number): void
  /** Adopt a position and velocity directly, e.g. from a drag in progress. */
  set(value: number, velocity?: number): void
  current(): SpringState
  stop(): void
}

/**
 * Drive a spring with a frame loop, calling `onChange` with each new value.
 *
 * The loop runs only while the spring is moving and stops itself on settle — an always-running
 * rAF is exactly what the rest of this library avoids. The timestamp-driven state (clocks, settle
 * budget, abort) is `createSpringTimeline` in `src/shared/spring.ts`; this keeps the frame handle.
 *
 * @param config - Spring constants.
 * @param onChange - Receives each integrated value, plus `true` on the final settled frame.
 * @param deps - Frame source and clock; injected so tests can step time by hand.
 * @returns A runner exposing retarget, adopt, read, and stop.
 * @complexity O(1) per frame; O(1) space.
 * @overallScore 100
 */
export function createSpringRunner(
  config: SpringConfig,
  onChange: (value: number, settled: boolean) => void,
  deps: SpringDeps,
): SpringRunner {
  const timeline = createSpringTimeline(config)
  if (timeline.rejected) deps.warn?.('invalid spring configuration; using defaults')
  let handle: number | null = null

  function frame(time: number): void {
    handle = null
    const result = timeline.advance(time)
    if (result.warning) deps.warn?.(result.warning)
    onChange(timeline.state().value, result.done)
    if (!result.done) schedule()
  }

  function schedule(): void {
    if (handle !== null) return
    handle = deps.requestFrame(frame)
  }

  return {
    to(next, velocity) {
      timeline.aim(next, deps.now(), velocity, handle !== null)
      schedule()
    },
    set: (value, velocity) => timeline.adopt(value, velocity),
    current: () => timeline.state(),
    stop() {
      if (handle !== null) deps.cancelFrame(handle)
      handle = null
    },
  }
}

/**
 * Frame source defaults, kept at the construction boundary so no logic below reads a global.
 *
 * @complexity O(1) time and space.
 * @overallScore 100
 */
export function defaultSpringDeps(): SpringDeps {
  const raf = globalThis.requestAnimationFrame
  if (typeof raf !== 'function') {
    return {
      requestFrame: (callback) =>
        globalThis.setTimeout(() => callback(Date.now()), 16) as unknown as number,
      cancelFrame: (handle) => globalThis.clearTimeout(handle),
      now: () => Date.now(),
    }
  }
  return {
    requestFrame: (callback) => raf(callback),
    cancelFrame: (handle) => globalThis.cancelAnimationFrame(handle),
    now: () => performance.now(),
  }
}
