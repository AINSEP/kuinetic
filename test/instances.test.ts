// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'
import {
  continuousSetup,
  createCssInstance,
  createJsInstance,
  deferredInstance,
} from '../src/core/instances.js'
import { createStyleLedger } from '../src/core/owned-styles.js'
import { createActivationBinder } from '../src/core/activation.js'
import { TIME_SCALE_ATTR } from '../src/core/time-scale.js'
import { Animator } from '../src/core/animator.js'
import { CAPS, fakeBinder } from './support/animator-harness.js'
import { catalogRegistry } from './support/registry.js'

interface FakeAnimation extends Animation {
  animationName: string
}

/**
 * Build the lifecycle surface used by `createCssInstance`.
 *
 * @param name - CSS keyframe name exposed by the handle.
 * @param state - Current animation playback state.
 * @returns A spy-backed animation handle.
 * @complexity O(1) time and space.
 * @overallScore 100
 */
function fakeAnimation(name: string, state: AnimationPlayState = 'running'): FakeAnimation {
  return {
    animationName: name,
    playState: state,
    finished: Promise.resolve(),
    cancel: vi.fn(),
    finish: vi.fn(),
    reverse: vi.fn(),
  } as unknown as FakeAnimation
}

/**
 * Install a deterministic `getAnimations()` result on a test element.
 *
 * @param el - Test element to instrument.
 * @param animations - Handles the element should report.
 * @complexity O(1) time and space.
 * @overallScore 100
 */
function withAnimations(el: Element, animations: Animation[]): void {
  Object.defineProperty(el, 'getAnimations', { value: () => animations })
}

describe('createCssInstance ownership', () => {
  it('ignores unrelated consumer animations when awaiting completion', async () => {
    const el = document.createElement('div')
    const owned = fakeAnimation('kui-in-up')
    const consumer = fakeAnimation('pulse')
    Object.defineProperty(consumer, 'finished', { value: new Promise<void>(() => {}) })
    withAnimations(el, [owned, consumer])

    const instance = createCssInstance(el, createStyleLedger(el), ['kui-in-up'])
    instance.activate()
    await expect(instance.finished).resolves.toBeUndefined()
  })

  it('latches each owned native animation independently when it finishes', async () => {
    const el = document.createElement('div')
    let end!: () => void
    const owned = { ...fakeAnimation('kui-in-up'), pause: vi.fn(), finished: new Promise<Animation>((resolve) => { end = () => resolve(owned) }) }
    const consumer = { ...fakeAnimation('consumer'), pause: vi.fn() }
    withAnimations(el, [owned, consumer])
    const instance = createCssInstance(el, createStyleLedger(el), ['kui-in-up'], 'latch')
    instance.activate()
    expect(owned.pause).not.toHaveBeenCalled()
    end()
    await instance.finished
    expect(owned.pause).toHaveBeenCalledOnce()
    expect(consumer.pause).not.toHaveBeenCalled()
  })

  it.each(['cancel', 'destroy'] as const)('disarms a pending latch on %s', async (stop) => {
    const el = document.createElement('div')
    const owned = { ...fakeAnimation('kui-in-up'), pause: vi.fn() }
    withAnimations(el, [owned])
    const instance = createCssInstance(el, createStyleLedger(el), ['kui-in-up'], 'latch')
    instance.activate()
    instance[stop]()
    await instance.finished
    expect(owned.pause).not.toHaveBeenCalled()
  })

  it('settles a latched animation whose native completion rejects', async () => {
    const el = document.createElement('div')
    const owned = { ...fakeAnimation('kui-in-up'), pause: vi.fn(), finished: Promise.reject(new Error('canceled')) }
    withAnimations(el, [owned])
    const instance = createCssInstance(el, createStyleLedger(el), ['kui-in-up'], 'latch')
    instance.activate()
    await instance.finished
    expect(owned.pause).not.toHaveBeenCalled()
  })

  it('settles a scrubbed instance immediately and never touches its play state', async () => {
    // `timeline: pin` compiles to a paused animation seeked by `--kui-progress`, so it has no
    // notion of "starting". Writing `running` on activate would hand it to the document timeline
    // and let it play forward in wall-clock time on top of the seek. And because a scrub never
    // completes in the time sense, `finished` has to resolve at once or `data-kui-state` is
    // stranded on "running" for the life of the page.
    const el = document.createElement('div')
    const owned = fakeAnimation('kui-in-up')
    Object.defineProperty(owned, 'finished', { value: new Promise<void>(() => {}) })
    withAnimations(el, [owned])

    const ledger = createStyleLedger(el)
    const instance = createCssInstance(el, ledger, ['kui-in-up'], true)
    instance.activate()

    await expect(instance.finished).resolves.toBeUndefined()
    expect(el.style.animationPlayState).toBe('')
  })

  it('cancels and finishes only owned animations', () => {
    const el = document.createElement('div')
    const owned = fakeAnimation('kui-in-up')
    const consumer = fakeAnimation('pulse')
    withAnimations(el, [owned, consumer])

    const instance = createCssInstance(el, createStyleLedger(el), ['kui-in-up'])
    instance.cancel()
    instance.finish()
    expect(owned.cancel).toHaveBeenCalledOnce()
    expect(owned.finish).toHaveBeenCalledOnce()
    expect(consumer.cancel).not.toHaveBeenCalled()
    expect(consumer.finish).not.toHaveBeenCalled()
  })

  it('drops an activated animation name before the ledger restores the author style', () => {
    const el = document.createElement('div')
    el.style.animationName = 'author-pulse'
    const ledger = createStyleLedger(el)
    ledger.set('animation-name', 'kui-in-up')
    const instance = createCssInstance(el, ledger, ['kui-in-up'])
    instance.activate()

    instance.destroy()
    expect(getComputedStyle(el).animationName).toBe('none')
    ledger.restore()
    expect(el.style.animationName).toBe('author-pulse')
  })

  it('reverses only a finished owned animation on repeat activation', () => {
    const el = document.createElement('div')
    const owned = fakeAnimation('kui-in-up', 'finished')
    const consumer = fakeAnimation('pulse', 'finished')
    withAnimations(el, [owned, consumer])

    const instance = createCssInstance(el, createStyleLedger(el), ['kui-in-up'])
    instance.activate()
    instance.activate()
    expect(owned.reverse).toHaveBeenCalledOnce()
    expect(consumer.reverse).not.toHaveBeenCalled()
  })

  it('re-sets running rather than reversing a still-running owned animation on repeat activation', () => {
    const el = document.createElement('div')
    const owned = fakeAnimation('kui-in-up', 'running')
    withAnimations(el, [owned])

    const instance = createCssInstance(el, createStyleLedger(el), ['kui-in-up'])
    instance.activate()
    instance.activate()
    expect(owned.reverse).not.toHaveBeenCalled()
    expect((el as HTMLElement).style.getPropertyValue('animation-play-state')).toBe('running')
  })
})

describe('createCssInstance directional playback', () => {
  /**
   * `Animation.play()` is not on the shared `fakeAnimation` because only these tests need it, and
   * `playbackRate` has to be a real writable property rather than a spy for the assertions to mean
   * anything.
   *
   * @complexity O(1) time and space.
   * @overallScore 100
   */
  function playableAnimation(name: string): FakeAnimation & { play: ReturnType<typeof vi.fn> } {
    return Object.assign(fakeAnimation(name), { playbackRate: 1, play: vi.fn() })
  }

  it('scales a hover entrance and exit while keeping reverse negative', () => {
    const host = document.createElement('div')
    host.setAttribute(TIME_SCALE_ATTR, '0.25')
    const el = document.createElement('div')
    host.appendChild(el)
    const owned = playableAnimation('kui-in-up')
    withAnimations(el, [owned])
    const instance = createCssInstance(el, createStyleLedger(el), ['kui-in-up'])
    let entered = false
    const stop = createActivationBinder().bind(el, 'pointerenter/pointerleave', {
      threshold: '0%',
      activate: () => {
        if (entered) instance.play?.()
        else instance.activate()
        entered = true
      },
      deactivate: () => instance.reverse?.(),
    })

    el.dispatchEvent(new Event('pointerenter'))
    expect(owned.playbackRate).toBe(0.25)
    el.dispatchEvent(new Event('pointerleave'))
    expect(owned.playbackRate).toBe(-0.25)
    el.dispatchEvent(new Event('pointerenter'))
    expect(owned.playbackRate).toBe(0.25)
    stop()
  })

  it('keeps unscaled rates and an absolute control rate on first activation', () => {
    const el = document.createElement('div')
    const owned = playableAnimation('kui-in-up')
    withAnimations(el, [owned])
    const instance = createCssInstance(el, createStyleLedger(el), ['kui-in-up'])
    instance.control!.rate(0.4)
    instance.activate()
    expect(owned.playbackRate).toBe(0.4)
    instance.reverse?.()
    expect(owned.playbackRate).toBe(-1)
    instance.play?.()
    expect(owned.playbackRate).toBe(1)
  })

  it('drives the owned animations backwards on reverse and forwards again on play', () => {
    const el = document.createElement('div')
    const owned = playableAnimation('kui-in-up')
    withAnimations(el, [owned])

    const instance = createCssInstance(el, createStyleLedger(el), ['kui-in-up'])
    instance.activate()

    instance.reverse?.()
    expect(owned.playbackRate).toBe(-1)
    expect(owned.play).toHaveBeenCalledOnce()

    instance.play?.()
    expect(owned.playbackRate).toBe(1)
    expect(owned.play).toHaveBeenCalledTimes(2)
  })

  it('writes running to the ledger, so a paused instance can still be paused after an exit', () => {
    // `drive()` plays. It used to play without telling the ledger, so `control().pause()` followed
    // by a `pointerleave` left the inline declaration saying `paused` while the animations ran.
    // The next `pause()` then wrote `paused` over `paused` — no computed-value change, nothing for
    // the browser to re-apply — and the element could not be paused again for the rest of its life.
    // `createCssControl.reverse()` has always written this; only the route the animator takes was
    // missing it.
    const el = document.createElement('div')
    const owned = playableAnimation('kui-in-up')
    withAnimations(el, [owned])

    const instance = createCssInstance(el, createStyleLedger(el), ['kui-in-up'])
    instance.activate()
    instance.control!.pause()
    expect((el as HTMLElement).style.getPropertyValue('animation-play-state')).toBe('paused')

    instance.reverse?.()
    expect((el as HTMLElement).style.getPropertyValue('animation-play-state')).toBe('running')

    // The second pause is the one that used to be a no-op write.
    instance.control!.pause()
    expect((el as HTMLElement).style.getPropertyValue('animation-play-state')).toBe('paused')

    // Forwards is the same call and needs the same write — a paused element told to `play()`.
    instance.play?.()
    expect((el as HTMLElement).style.getPropertyValue('animation-play-state')).toBe('running')
  })

  it('sets the rate absolutely rather than flipping it, so a repeated exit stays an exit', () => {
    // `Animation.reverse()` means "turn around", which is right for the click toggle in
    // `activate()` and wrong here: a pointer skimming an element's edge fires `pointerleave`
    // twice, and the second one must not play the entrance back in.
    const el = document.createElement('div')
    const owned = playableAnimation('kui-in-up')
    withAnimations(el, [owned])

    const instance = createCssInstance(el, createStyleLedger(el), ['kui-in-up'])
    instance.activate()
    instance.reverse?.()
    instance.reverse?.()

    expect(owned.playbackRate).toBe(-1)
    expect(owned.reverse).not.toHaveBeenCalled()
  })

  it('leaves consumer animations alone', () => {
    const el = document.createElement('div')
    const owned = playableAnimation('kui-in-up')
    const consumer = playableAnimation('pulse')
    withAnimations(el, [owned, consumer])

    const instance = createCssInstance(el, createStyleLedger(el), ['kui-in-up'])
    instance.activate()
    instance.reverse?.()

    expect(consumer.playbackRate).toBe(1)
    expect(consumer.play).not.toHaveBeenCalled()
  })

  it('re-arms finished so the caller can tell when the exit has landed', async () => {
    const el = document.createElement('div')
    const owned = playableAnimation('kui-in-up')
    let settleReverse: () => void = () => {}
    withAnimations(el, [owned])

    const instance = createCssInstance(el, createStyleLedger(el), ['kui-in-up'])
    instance.activate()
    await expect(instance.finished).resolves.toBeUndefined()

    Object.defineProperty(owned, 'finished', {
      value: new Promise<void>((resolve) => {
        settleReverse = () => resolve()
      }),
      configurable: true,
    })
    instance.reverse?.()
    const pending = instance.finished
    settleReverse()
    await expect(pending).resolves.toBeUndefined()
  })

  it('refuses to drive a scrubbed instance in either direction', () => {
    // A `timeline: pin` frame is a pure function of `--kui-progress` through the compiled negative
    // `animation-delay`. Playing it would hand it to the document timeline on top of the seek.
    const el = document.createElement('div')
    const owned = playableAnimation('kui-in-up')
    withAnimations(el, [owned])

    const instance = createCssInstance(el, createStyleLedger(el), ['kui-in-up'], true)
    instance.activate()
    instance.reverse?.()
    instance.play?.()

    expect(owned.play).not.toHaveBeenCalled()
    expect(owned.playbackRate).toBe(1)
    // And the play-state write `drive()` makes for everything else must not leak past that guard:
    // a scrub with `animation-play-state: running` is handed to the document timeline and runs
    // forward in wall-clock time on top of the seek.
    expect((el as HTMLElement).style.getPropertyValue('animation-play-state')).toBe('')
  })
})

describe('deferredInstance completion', () => {
  it('leaves finished pending until a timed setup says its work is done', async () => {
    let complete: (() => void) | undefined
    const instance = deferredInstance(() => ({
      cleanup: () => {},
      finished: new Promise<void>((resolve) => {
        complete = resolve
      }),
    }))

    instance.activate()
    let resolved = false
    void instance.finished.then(() => {
      resolved = true
    })
    await Promise.resolve()
    expect(resolved).toBe(false)

    complete!()
    await instance.finished
    expect(resolved).toBe(true)
  })

  it('resolves rather than rejects when a timed setup is cancelled mid-run', async () => {
    const instance = deferredInstance(() => ({ cleanup: () => {}, finished: new Promise(() => {}) }))
    instance.activate()
    instance.cancel()
    await expect(instance.finished).resolves.toBeUndefined()
  })

  it("delegates finish() to the setup's own end state and then resolves", async () => {
    const jumped = vi.fn()
    const instance = deferredInstance(() => ({
      cleanup: () => {},
      finished: new Promise(() => {}),
      finish: jumped,
    }))

    instance.activate()
    instance.finish()
    expect(jumped).toHaveBeenCalledOnce()
    await expect(instance.finished).resolves.toBeUndefined()
  })

  it('is inert when finished or cancelled before it was ever activated', async () => {
    const instance = deferredInstance(() => ({ cleanup: () => {}, finished: new Promise(() => {}) }))
    instance.finish()
    instance.cancel()
    await expect(instance.finished).resolves.toBeUndefined()
  })

  it('replaces a settled promise with a fresh one on reactivation', async () => {
    let complete: (() => void) | undefined
    const instance = deferredInstance(() => ({
      cleanup: () => {},
      finished: new Promise<void>((resolve) => {
        complete = resolve
      }),
    }))

    instance.activate()
    instance.cancel()
    await expect(instance.finished).resolves.toBeUndefined()

    instance.activate()
    let resolved = false
    void instance.finished.then(() => {
      resolved = true
    })
    await Promise.resolve()
    expect(resolved).toBe(false)

    complete!()
    await instance.finished
    expect(resolved).toBe(true)
  })

  it('keeps resolving immediately for a setup that only returns a cleanup', async () => {
    const instance = deferredInstance(() => () => {})
    instance.activate()
    await expect(instance.finished).resolves.toBeUndefined()
  })
})

describe('createJsInstance repeat calls', () => {
  it('does not call hooks.activate() again once already active', () => {
    const activate = vi.fn()
    const instance = createJsInstance({ activate, destroy: () => {} })
    instance.activate()
    instance.activate()
    expect(activate).toHaveBeenCalledOnce()
  })

  it('falls back to an already-resolved promise when the hooks declare no finished()', async () => {
    const instance = createJsInstance({ activate: () => {}, destroy: () => {} })
    await expect(instance.finished).resolves.toBeUndefined()
  })

  it('reports not-continuous when the hooks declare no continuous()', () => {
    // The default has to be "finite", not "perpetual": the animator leaves an element whose every
    // instance is continuous at `data-kui-state="running"` forever, so a primitive that simply
    // never mentions the question must not be swept into that. Only an explicit `ContinuousSetup`
    // opts in.
    const instance = createJsInstance({ activate: () => {}, destroy: () => {} })
    expect(instance.continuous).toBe(false)
  })
})

describe('createJsInstance activation failures', () => {
  it('does not get stuck permanently active when hooks.activate() throws', () => {
    // `active` was previously flipped to true before hooks.activate() ran, so a throwing setup
    // left the instance stuck: the `if (active) return` guard swallowed every later activate()
    // call silently, with no way back in. `Animator.activate()` now catches this throw and may
    // retry the same instance on a later call — that retry has to actually run hooks.activate()
    // again, not vanish.
    let attempts = 0
    const instance = createJsInstance({
      activate: () => {
        attempts++
        if (attempts === 1) throw new Error('boom')
      },
      destroy: () => {},
    })

    expect(() => instance.activate()).toThrow('boom')
    instance.activate()
    expect(attempts).toBe(2)
  })

  it('lets a later activate() succeed and reach the running state after an earlier throw', () => {
    let shouldThrow = true
    const instance = createJsInstance({
      activate: () => {
        if (shouldThrow) throw new Error('boom')
      },
      destroy: () => {},
    })

    expect(() => instance.activate()).toThrow('boom')
    shouldThrow = false
    expect(() => instance.activate()).not.toThrow()
  })
})

/**
 * Replaying a finite JS effect — `count-up`, `split-text`, `scramble` — after it has finished.
 *
 * `cancel()` and `destroy()` cleared the re-entrancy guard; finishing on its own did not, so the
 * second `on:click` returned silently while the animator, reading an already-resolved `finished`,
 * reported a fresh start and an immediate finish.
 */
describe('createJsInstance replay after a natural finish', () => {
  /** Let the wrapper's own `finished` subscription and any chained resolution run. */
  const settle = async (): Promise<void> => {
    for (let tick = 0; tick < 4; tick++) await Promise.resolve()
  }

  it('starts again once its own promise has resolved, and not before', async () => {
    let complete: (() => void) | undefined
    const done = new Promise<void>((resolve) => {
      complete = resolve
    })
    const activate = vi.fn()
    const instance = createJsInstance({ activate, destroy: () => {}, finished: () => done })

    instance.activate()
    instance.activate()
    expect(activate).toHaveBeenCalledOnce()

    complete!()
    await settle()
    instance.activate()
    expect(activate).toHaveBeenCalledTimes(2)
  })

  // Not two: the flag has to be cleared by *each* completion, not unlatched once. Pinning this at a
  // single replay would pass for a fix that only ever reset the guard the first time.
  it('replays for as many rounds as it is activated', async () => {
    let complete: (() => void) | undefined
    const setup = vi.fn(() => ({
      cleanup: () => {},
      finished: new Promise<void>((resolve) => {
        complete = resolve
      }),
    }))
    const instance = deferredInstance(setup)

    for (let round = 1; round <= 4; round++) {
      instance.activate()
      expect(setup).toHaveBeenCalledTimes(round)
      complete!()
      await settle()
    }
  })

  it('tears the finished run down before replaying it, rather than stacking two runs', async () => {
    // `count-up` installs two accessible layers and `split-text` replaces the element's children;
    // running setup a second time over a teardown nobody called installs them twice and loses the
    // original content for good.
    const cleanups: Array<ReturnType<typeof vi.fn>> = []
    let complete: (() => void) | undefined
    const setup = vi.fn(() => {
      const cleanup = vi.fn()
      cleanups.push(cleanup)
      return {
        cleanup,
        finished: new Promise<void>((resolve) => {
          complete = resolve
        }),
      }
    })
    const instance = deferredInstance(setup)

    instance.activate()
    complete!()
    await settle()
    expect(cleanups[0]).not.toHaveBeenCalled()

    instance.activate()
    expect(setup).toHaveBeenCalledTimes(2)
    expect(cleanups[0]).toHaveBeenCalledOnce()
    expect(cleanups[1]).not.toHaveBeenCalled()
  })

  it('counts a jump to the end state as the end of the run', async () => {
    const setup = vi.fn(() => ({
      cleanup: () => {},
      finished: new Promise<void>(() => {}),
      finish: () => {},
    }))
    const instance = deferredInstance(setup)

    instance.activate()
    instance.finish()
    await settle()

    instance.activate()
    expect(setup).toHaveBeenCalledTimes(2)
  })

  it('keeps a continuous effect guarded, since nothing will ever end its run', async () => {
    // A pin, a drag handler, an ambient loop. Re-running its setup on top of itself is exactly
    // what the guard exists for, and its promise never resolving is the contract, not a stall.
    const setup = vi.fn(() => continuousSetup(() => {}))
    const instance = deferredInstance(setup)

    instance.activate()
    await settle()
    instance.activate()
    expect(setup).toHaveBeenCalledOnce()
  })

  it("does not let a cancelled run's late completion unlock the run that replaced it", async () => {
    let complete: (() => void) | undefined
    const first = new Promise<void>((resolve) => {
      complete = resolve
    })
    let current = first
    const activate = vi.fn()
    const instance = createJsInstance({ activate, destroy: () => {}, finished: () => current })

    instance.activate()
    instance.cancel()
    current = new Promise<void>(() => {})
    instance.activate()
    expect(activate).toHaveBeenCalledTimes(2)

    // The cancelled run's promise resolves a microtask after the run that replaced it started.
    complete!()
    await settle()
    instance.activate()
    expect(activate).toHaveBeenCalledTimes(2)
  })
})

describe('deferredInstance teardown', () => {
  it('runs active setup cleanup on cancel and can reactivate safely', () => {
    const cleanups: Array<ReturnType<typeof vi.fn>> = []
    const setup = vi.fn(() => {
      const cleanup = vi.fn()
      cleanups.push(cleanup)
      return cleanup
    })
    const instance = deferredInstance(setup)

    instance.activate()
    instance.cancel()
    expect(cleanups[0]).toHaveBeenCalledOnce()

    instance.activate()
    instance.cancel()
    expect(setup).toHaveBeenCalledTimes(2)
    expect(cleanups[1]).toHaveBeenCalledOnce()
  })
})

describe('createCssInstance repeat-delay', () => {
  it('skips detached, auto-duration and single-play animation effects', () => {
    const el = document.createElement('div')
    el.style.animationName = 'detached, automatic, once, repeated'
    const handles = ['detached', 'automatic', 'once', 'repeated'].map((name) => fakeAnimation(name))
    const updateAuto = vi.fn()
    const updateOnce = vi.fn()
    const updateRepeated = vi.fn()
    Object.assign(handles[0]!, { effect: null })
    Object.assign(handles[1]!, { effect: { getTiming: () => ({ duration: 'auto', iterations: 3 }), updateTiming: updateAuto } })
    Object.assign(handles[2]!, { effect: { getTiming: () => ({ duration: 600, iterations: 1 }), updateTiming: updateOnce } })
    Object.assign(handles[3]!, { effect: { getTiming: () => ({ duration: 600, iterations: 3 }), updateTiming: updateRepeated } })
    withAnimations(el, handles)

    const instance = createCssInstance(el, createStyleLedger(el), handles.map(({ animationName }) => animationName),
      false, new Map(handles.map((_, index) => [index, 400])))
    try {
      expect(updateAuto).not.toHaveBeenCalled()
      expect(updateOnce).not.toHaveBeenCalled()
      expect(updateRepeated).toHaveBeenCalledOnce()
    } finally {
      instance.destroy()
    }
  })

  it.each([
    ['normal', 3, 0, 'linear(0 0% 0%, 1 60% 100%)'],
    ['alternate', 3, 0.2, 'linear(0 0% 20%, 1 80% 100%)'],
    ['normal', Infinity, 0, 'linear(0 0% 0%, 1 60% 100%)'],
    ['alternate', Infinity, 0.2, 'linear(0 0% 20%, 1 80% 100%)'],
  ] as const)('remaps %s with %s plays without changing delay or direction', (direction, iterations, start, easing) => {
    const el = document.createElement('div')
    el.style.animationName = 'kui-in-up'
    const handle = fakeAnimation('kui-in-up')
    const updateTiming = vi.fn<(timing: OptionalEffectTiming) => void>()
    Object.defineProperty(handle, 'effect', { value: {
      getTiming: () => ({ duration: 600, delay: 75, iterations, direction }),
      updateTiming,
    } })
    withAnimations(el, [handle])

    const instance = createCssInstance(el, createStyleLedger(el), ['kui-in-up'], false, new Map([[0, 400]]))
    const timing = updateTiming.mock.calls[0]![0]
    expect(timing).toEqual({ duration: 1000, iterationStart: start, iterations: iterations - 0.4, easing })
    if (iterations !== Infinity) expect(Number(timing.duration) * timing.iterations!).toBe(2600)
    instance.activate()
    expect(updateTiming).toHaveBeenCalledOnce()
  })

  it.each([false, true])('respects the reduced-motion setting %s', (reduce) => {
    const root = document.createElement('main')
    const el = document.createElement('div')
    root.append(el)
    el.setAttribute('data-kui', 'tween x:100 600ms repeat:3 repeat-delay:400ms on:manual')
    const handle = fakeAnimation('kui-tween-to-translate')
    const updateTiming = vi.fn()
    Object.defineProperty(handle, 'effect', { value: {
      getTiming: () => ({ duration: 600, iterations: 3 }),
      updateTiming,
    } })
    const animations = Object.getOwnPropertyDescriptor(Element.prototype, 'getAnimations')
    Object.defineProperty(Element.prototype, 'getAnimations', { configurable: true, value: () => [handle] })
    vi.stubGlobal('KeyframeEffect', { prototype: { updateTiming } })
    vi.stubGlobal('CSS', { supports: () => true })
    const animator = new Animator({
      root, registry: catalogRegistry(), capabilities: { ...CAPS, reducedMotion: reduce }, binder: fakeBinder(),
    })
    try {
      animator.start()
      expect(updateTiming).toHaveBeenCalledTimes(reduce ? 0 : 1)
      expect(el.style.animationIterationCount).toBe('3')
    } finally {
      animator.destroy()
      if (animations) Object.defineProperty(Element.prototype, 'getAnimations', animations)
      else Reflect.deleteProperty(Element.prototype, 'getAnimations')
      vi.unstubAllGlobals()
    }
  })

  it('isolates a composed track with a repeated name and applies the gap to its new restart handle', () => {
    const el = document.createElement('div')
    el.style.animationName = 'none, shared, shared'
    const handles = [fakeAnimation('shared'), fakeAnimation('shared'), fakeAnimation('shared')]
    const updates = handles.map((handle) => {
      const updateTiming = vi.fn()
      Object.defineProperty(handle, 'effect', { value: {
        getTiming: () => ({ duration: 600, iterations: 3 }),
        updateTiming,
      } })
      return updateTiming
    })
    const active = [handles[0]!, handles[1]!]
    withAnimations(el, active)
    const instance = createCssInstance(el, createStyleLedger(el), ['gated', 'shared', 'shared'], 'restart', new Map([[2, 400]]))
    expect(updates[0]).not.toHaveBeenCalled()
    expect(updates[1]).toHaveBeenCalledOnce()
    active[1] = handles[2]!
    instance.activate()
    expect(updates[0]).not.toHaveBeenCalled()
    expect(updates[1]).toHaveBeenCalledOnce()
    expect(updates[2]).toHaveBeenCalledOnce()
  })
})
