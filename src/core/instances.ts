import { createCssControl } from './control.js'
import { isInfiniteRepeat } from './repeat.js'
import { gapRemap } from '../shared/timing/playback.js'
import { timeScaleOf } from './time-scale.js'
import type { StyleLedger } from './owned-styles.js'
import type { Cleanup, EffectInstance } from './types.js'

/**
 * Instance constructors for the two renderers.
 *
 * The animator holds only `EffectInstance`s, so it gates a pinned section exactly the way it gates
 * a fade — one code path, one set of guarantees.
 */

function animationsOf(el: Element): Animation[] {
  const getAnimations = (el as Element & { getAnimations?: () => Animation[] }).getAnimations
  return typeof getAnimations === 'function' ? getAnimations.call(el) : []
}

/**
 * Select only CSS animation handles emitted by the compiled kUInetic plan.
 *
 * @param el - Element carrying both library and possibly consumer animations.
 * @param names - Exact keyframe names emitted by the compiler.
 * @returns Owned CSS animation handles, excluding transitions and consumer animations.
 * @complexity O(a) time in animations affecting the element; O(a) space.
 * @overallScore 100
 */
function ownedAnimationsOf(el: Element, names: ReadonlySet<string>): Animation[] {
  return animationsOf(el).filter((animation) => {
    const name = (animation as Animation & { animationName?: unknown }).animationName
    return typeof name === 'string' && names.has(name)
  })
}

/**
 * Read the computed `animation-name`, forcing a synchronous style recalc as a side effect.
 *
 * A call site that only cares about the flush still has to consume a call's return value to
 * satisfy `no-unused-expressions` — a bare `getComputedStyle(el).animationName` statement is a
 * member access, not a call, so it is rejected as a no-op the linter cannot tell is intentional.
 *
 * @param el - Element whose computed style is read.
 * @returns The computed `animation-name`. Callers needing only the flush may ignore it.
 * @complexity O(1) time, O(1) space.
 * @overallScore 100
 */
function flushComputedAnimationName(el: Element): string {
  return getComputedStyle(el).animationName
}

/**
 * Force a CSS-triggered animation to genuinely restart from its beginning.
 *
 * An `animation-name` write is only a browser-level restart signal if the declared value actually
 * differs from what the element already carries. `reset()`+reinstall writes the identical value
 * (same effect, same params), so the animation's start-time reference never moves and a finished
 * animation stays finished forever, no matter which JS object wrote the declaration or how many
 * times. Clearing the property and forcing a style read before restoring it gives the browser two
 * genuinely different declared states across two recalcs, which is what actually resets that
 * reference. A computed-style read is enough to flush the pending recalc — nothing here depends on
 * geometry, so a full layout read is unnecessary.
 *
 * @param el - Element whose `animation-name` is being restarted.
 * @param ledger - Ledger owning the write, so a later `restore()` still unwinds correctly.
 * @complexity O(1) time, O(1) space.
 * @overallScore 100
 */
function restartCssAnimation(el: Element, ledger: StyleLedger): void {
  const name = (el as HTMLElement).style.getPropertyValue('animation-name')
  ledger.set('animation-name', 'none')
  flushComputedAnimationName(el)
  ledger.set('animation-name', name)
}

/**
 * Settle an instance's completion once every animation it just started has ended.
 *
 * A module-level helper rather than a closure inside `createCssInstance` only so that function
 * stays under the function-length ceiling; `settle` is passed as a thunk
 * because the instance replaces its own resolver on every activation, and capturing the current
 * one here would settle a promise two replays out of date.
 *
 * @param animations - Owned handles started by this activation. An empty list settles at once —
 *   there is nothing to wait for, and leaving it open strands `data-kui-state` on "running".
 * @param settle - Reads the instance's *current* resolver each time it is called.
 * @complexity O(a) time in animations; O(a) space for the composed promise.
 * @overallScore 100
 */
function watchCompletion(animations: Animation[], settle: () => void): void {
  if (animations.length === 0) {
    settle()
    return
  }
  // Cancellation resolves rather than rejects, so callers are not forced into try/catch for the
  // ordinary case of an effect being torn down.
  void Promise.all(animations.map((a) => a.finished.catch(() => undefined))).then(() => settle())
}

/**
 * Open the CSS play-state gate and return the owned handles now running.
 *
 * @complexity O(a) in owned animations; O(a) space for the handles.
 * @overallScore 100
 */
function startCssAnimations(
  el: Element,
  ledger: StyleLedger,
  ownedNames: ReadonlySet<string>,
  restart: boolean,
): Animation[] {
  if (restart) {
    restartCssAnimation(el, ledger)
    ledger.set('animation-play-state', 'running')
    const animations = ownedAnimationsOf(el, ownedNames)
    // First activation uses the CSS gate rather than drive(). An unscaled activation must not
    // overwrite an authored control rate on an animation that already exists.
    const scale = timeScaleOf(el)
    if (scale !== 1) {
      for (const animation of animations) animation.playbackRate = scale
    }
    return animations
  }
  const animations = ownedAnimationsOf(el, ownedNames)
  const stale = animations.filter((animation) => animation.playState === 'finished')
  if (stale.length > 0) {
    for (const animation of stale) animation.reverse()
  } else {
    ledger.set('animation-play-state', 'running')
  }
  return animations
}

/**
 * Wrap a CSS-rendered effect.
 *
 * Gating is `animation-play-state` rather than a class toggle: `animation-fill-mode: both`
 * already holds the from-state, so there is no flash between compilation and activation.
 *
 * Repeat activation of the same instance and a fresh instance's first activation both can meet a
 * browser-level animation already sitting `finished`. A second `activate()` on a click-gated
 * toggle (a card flip) reverses playback, while an unpaired remote trigger or split hover uses
 * the same forward restart as a first activation. For a toggle, reversing playback is
 * the correct repeat — the property write only matters on the paused-to-running edge, so writing
 * the same value again is a no-op the browser silently ignores, which is what made two-state
 * effects look permanently stuck. A fresh instance's *first* activation meeting a `finished`
 * animation instead means the browser never actually tore down the previous one (see
 * `restartCssAnimation`) — replay wants that to run forward from the start, not reverse, so it
 * gets the restart path instead of `.reverse()`.
 *
 * @param el - Element carrying the compiled animation.
 * @param ledger - Ledger owning the play-state write.
 * @param animationNames - Exact keyframe names emitted by the compiled plan.
 * @param mode - `true` for scrub, `restart` for forward replay, or `remote-click` to defer the animation until first use.
 * @param repeatDelays - Gaps in milliseconds at opted-in animation-name positions.
 * @returns A lifecycle handle over the element's owned CSS animations.
 * @complexity O(a) per call in the number of running animations; O(1) space.
 * @overallScore 100
 */
// Closure over one element's playback state (`finished`, `settle`, `activatedBefore`); the body is
// a handful of small named operations sharing that state, not one long procedure. Completion and gap timing
// each own their state rather than threading mutable fields through the playback operations.
// Keep the existing positional call signature used by renderers outside core.
export function createCssInstance(
  el: Element,
  ledger: StyleLedger,
  animationNames: readonly string[],
  ...[mode = false, repeatDelays]: [
    mode?: boolean | 'restart' | 'remote-click' | 'latch',
    repeatDelays?: ReadonlyMap<number, number>,
  ]
): EffectInstance {
  const scrubbed = mode === true
  // An idle remote replay keeps the element at its ordinary resting style.
  const waitingName = mode === 'remote-click' ? (el as HTMLElement).style.animationName : undefined
  if (waitingName !== undefined) ledger.set('animation-name', 'none')
  const ownedNames = new Set(animationNames)
  const completion = createCssCompletion()
  let activatedBefore = false
  const latch = createLatch()
  const applyRepeatDelays = createRepeatDelayApplier(el, repeatDelays)
  if (repeatDelays) applyRepeatDelays(ownedAnimationsOf(el, ownedNames))

  function drive(rate: number): void {
    // A scrubbed effect (`timeline: pin`) has no playhead to drive: its frame is a pure function
    // of `--kui-progress` through the compiled negative `animation-delay`. Playing it in either
    // direction would hand it to the document timeline on top of the seek — the same trap
    // `activate()` guards against below. Re-arming `finished` for a run that will never happen
    // would also strand `data-kui-state`, so bail before touching either.
    if (scrubbed) return
    const animations = ownedAnimationsOf(el, ownedNames)
    completion.rearm()
    driveCssAnimations(animations, el, ledger, rate)
    completion.watch(animations)
  }

  function activate(): void {
    completion.rearm()
    // A scrubbed effect (`timeline: pin`) has no notion of starting. Its frame is a pure
    // function of `--kui-progress` via the compiled negative `animation-delay`, so writing
    // `running` here would not "begin" it — it would hand it to the document timeline and let
    // it play forward in wall-clock time on top of the seek. It is also already at its correct
    // first frame the moment the declaration lands, so there is nothing to restart. Settle
    // `finished` immediately: a scrub never completes in the time sense, and leaving the
    // promise open would strand `data-kui-state` on "running" for the life of the page.
    if (scrubbed) {
      completion.settle()
      return
    }
    // A fresh instance's first activation always forces a restart, unconditionally — by the
    // time this runs, `reset()`'s ledger.restore() has already cleared and reinstall has
    // already rewritten `animation-name`, so the animation this instance is *replacing* may no
    // longer be observable as "finished" (or at all) via `getAnimations()`. Re-deriving
    // staleness from browser state here is unreliable; whether this is a fresh instance is
    // already known structurally (`activatedBefore`), so drive the branch off that instead.
    // Forcing the restart on a genuinely first-ever install (no prior animation at all) is
    // harmless — `restartCssAnimation` just clears a not-yet-existing declaration and
    // reapplies it once. The restart only re-triggers the animation itself — the compiled
    // declaration still starts `animation-play-state: paused` (the gate), so this still needs
    // its own explicit running write, same as the plain no-stale case below.
    if (!activatedBefore && waitingName !== undefined) ledger.set('animation-name', waitingName)
    const animations = startCssAnimations(el, ledger, ownedNames, !activatedBefore || typeof mode === 'string')
    applyRepeatDelays(animations)
    activatedBefore = true
    if (mode === 'latch') latch.hold(animations)
    completion.watch(animations)
  }

  return cssInstanceHandle(el, ledger, ownedNames, {
    activate,
    drive,
    completion,
    clearLatch: latch.clear,
    wasActivated: () => activatedBefore,
  })
}

/** A latched run keeps its last frame once finished, until the next run replaces it or it is cleared. */
function createLatch(): { hold(animations: Animation[]): void; clear(): void } {
  let run: Animation[] | undefined
  return {
    hold(animations) {
      run = animations
      for (const animation of animations) {
        void animation.finished.then(() => {
          if (run === animations) animation.pause()
        }, () => {})
      }
    },
    clear() {
      run = undefined
    },
  }
}

/**
 * Drive the owned animations in one direction from wherever they currently sit.
 *
 * This is what an exit half of a paired activation (`on="pointerenter/pointerleave"`) is built
 * on, and it is deliberately *not* `Animation.reverse()`. `reverse()` flips whatever the current
 * playback rate happens to be, so it means "turn around" — correct for the click-toggle in
 * `activate()` below, and wrong here, where two `pointerleave`s in a row must both mean "play
 * out" rather than the second one playing back in. Setting the rate absolutely makes an exit
 * idempotent, which is what an author gets when a pointer skims the edge of an element.
 *
 * `animation-fill-mode: both` is already on the compiled declaration, so a run that reaches time
 * 0 holds the from-state rather than snapping to the element's rest state — the exit lands
 * exactly where the entrance began.
 *
 * Driving *plays*, so the ledger has to be told. It is the one place that can be: the scrubbed
 * bail-out below is the guard that keeps a `timeline: pin` instance out of here, and a
 * play-state write is exactly what a scrub must never get.
 *
 * @complexity O(a) time in the element's owned animations; O(1) space.
 * @overallScore 100
 */
function driveCssAnimations(animations: Animation[], el: Element, ledger: StyleLedger, rate: number): void {
  for (const animation of animations) {
    animation.playbackRate = rate * timeScaleOf(el)
    animation.play()
  }
  // The ledger's copy of the play state has to move with the playhead, and this call moves it.
  // Without this write, `control().pause()` followed by an exit — a paused element that a
  // pointer then leaves, which is `deactivate()`'s whole job — left the inline declaration
  // saying `paused` while the animations were running. The next `pause()` then wrote `paused`
  // over `paused`: no computed-value change, so nothing to re-apply, and the browser ignored it.
  // The element could not be paused again for the rest of its life. `createCssControl.reverse()`
  // has always written this for the same reason; it was only ever missing on the route the
  // animator actually takes. Pre-dates the reversal work — an exit has played through here
  // since paired activations shipped.
  ledger.set('animation-play-state', 'running')
}

// Keep the lifecycle surface separate from how playback and completion advance.
function cssInstanceHandle(
  el: Element,
  ledger: StyleLedger,
  ownedNames: ReadonlySet<string>,
  playback: {
    activate(): void
    drive(rate: number): void
    completion: ReturnType<typeof createCssCompletion>
    clearLatch(): void
    wasActivated(): boolean
  },
): EffectInstance {
  return {
    // Attached unconditionally, including for a scrubbed instance. Whether control is *allowed*
    // here is a policy question about the element's timeline, not a capability question about this
    // instance — a scrubbed animation has a perfectly real playhead, it just belongs to the
    // scroller. Keeping that decision in one place (`InstanceState.progressDriven`, read by
    // `control.ts`) beats splitting it across both files and letting them drift.
    control: createCssControl(() => ownedAnimationsOf(el, ownedNames), ledger),
    activate: playback.activate,
    play() {
      playback.drive(1)
    },
    reverse() {
      playback.drive(-1)
    },
    cancel() {
      playback.clearLatch()
      for (const animation of ownedAnimationsOf(el, ownedNames)) animation.cancel()
      playback.completion.settle()
    },
    finish() {
      for (const animation of ownedAnimationsOf(el, ownedNames)) animation.finish()
      playback.completion.settle()
    },
    get finished() {
      return playback.completion.finished
    },
    get cadenceFinished() {
      return playback.completion.cadenceFinished
    },
    destroy() {
      playback.clearLatch()
      // Let CSS discard the old playhead before a synchronous reset/process writes the same
      // animation name back. The style ledger restores the author's declaration after teardown.
      if (playback.wasActivated()) {
        ledger.set('animation-name', 'none')
        flushComputedAnimationName(el)
      }
      playback.completion.settle()
    },
  }
}

// Completion always follows the latest activation, including when an older WAAPI run settles.
function createCssCompletion() {
  let resolveRun: (() => void) | undefined
  let finished = newRun()
  let cadenceTracks: Animation[] = []

  function newRun(): Promise<void> {
    return new Promise((resolve) => {
      resolveRun = resolve
    })
  }
  function settle(): void {
    resolveRun?.()
  }

  return {
    rearm() {
      finished = newRun()
    },
    settle,
    watch(animations: Animation[]) {
      cadenceTracks = animations
      watchCompletion(animations, settle)
    },
    get finished() {
      return finished
    },
    get cadenceFinished() {
      const finite = cadenceTracks.filter((animation) => Number.isFinite(animation.effect?.getComputedTiming?.().endTime))
      return finite.length === 0 ? null : new Promise<void>((resolve) => watchCompletion(finite, resolve))
    },
  }
}

function createRepeatDelayApplier(el: Element, repeatDelays?: ReadonlyMap<number, number>) {
  const gaps = repeatDelays && { tracks: repeatDelays, timed: new WeakSet<Animation>() }
  return (animations: Animation[]): void => {
    if (!gaps || animations.every((animation) => gaps.timed.has(animation))) return
    // The computed list keeps gated-off slots as `none`. Match each same-name occurrence in CSS
    // composite order so a gap cannot migrate to a sibling track even when they share keyframes.
    const names = flushComputedAnimationName(el).split(',').map((name) => name.trim())
    const indices = new Map<string, number>()
    for (const animation of animations) {
      const name = (animation as CSSAnimation).animationName
      const index = names.indexOf(name, indices.get(name) ?? 0)
      indices.set(name, index + 1)
      const gap = gaps.tracks.get(index)
      if (gap === undefined || gaps.timed.has(animation)) continue
      const effect = animation.effect as KeyframeEffect | null
      if (!effect) continue
      const { duration, iterations, direction } = effect.getTiming() as Required<EffectTiming>
      if (typeof duration !== 'number') continue

      // Remap effect progress without touching the CSS keyframes or their segment easing; the
      // numbers come from shared, the WAAPI write stays here.
      const remap = gapRemap(duration, iterations, direction === 'alternate', gap)
      if (!remap) continue
      effect.updateTiming({
        duration: remap.duration,
        iterationStart: remap.iterationStart,
        iterations: remap.iterations,
        easing: `linear(0 0% ${remap.holdStartPct}%, 1 ${remap.holdEndPct}% 100%)`,
      })
      gaps.timed.add(animation)
    }
  }
}

/**
 * What a *finite* JS primitive's setup returns instead of a bare teardown.
 *
 * A continuous primitive — a drag handler, a pin, an ambient loop — has no end, so it returns a
 * plain `Cleanup` and keeps the immediately-resolved `finished` every caller composing
 * `Promise.all` over an element's instances already relies on. Only an effect that genuinely
 * completes needs to say so, and only that effect pays for it.
 */
export interface TimedSetup {
  cleanup: Cleanup
  /**
   * Resolves when the effect's own work is done. A setup that loops forever should hand over a
   * promise that never resolves — the same contract an `animation-iteration-count: infinite` CSS
   * effect already has, since its `Animation.finished` never resolves either.
   */
  finished: Promise<void>
  /** Jump to the end state, for `EffectInstance.finish()`. */
  finish?: () => void
}

/**
 * What a setup returns when its effect genuinely never ends — a pin, a scroll progress track, a
 * media scrub, a drag handler.
 *
 * This exists because a bare `Cleanup` is ambiguous, and the ambiguity matters. Ten setups in the
 * catalog return one meaning *"there was nothing to do"* — no words to cycle, no fine pointer to
 * follow, a stage that could not be built — and for those, "no completion pending" is the honest
 * report. A pin returns the same shape meaning *"this will still be running an hour from now"*.
 * Reading the two as one thing is what made the fix for D9 regress the other ten; saying which you
 * are is cheap and the only thing that actually distinguishes them.
 */
export interface ContinuousSetup {
  cleanup: Cleanup
  continuous: true
}

/**
 * Mark a teardown as belonging to an effect that never ends.
 *
 * Wrap only the return that means the effect actually started something perpetual — leave an early
 * "nothing to do" bail-out as a bare `Cleanup`, which is what keeps the two distinguishable.
 *
 * @param cleanup - The effect's own teardown.
 * @complexity O(1) time and space.
 * @overallScore 100
 */
export function continuousSetup(cleanup: Cleanup): ContinuousSetup {
  return { cleanup, continuous: true }
}

/** A deferred setup's return: a teardown, optionally with a completion or a never-ends marker. */
export type SetupResult = Cleanup | TimedSetup | ContinuousSetup

function cleanupOf(result: SetupResult | undefined): Cleanup | undefined {
  if (result === undefined) return undefined
  return typeof result === 'function' ? result : result.cleanup
}

/**
 * Turn setup-that-also-starts into a properly gated instance.
 *
 * Most JS primitives are naturally written as "wire it up and go" — subscribe to the scheduler,
 * attach listeners, write the first style. Deferring that whole body until `activate()` is what
 * makes them obey `on:enter`, `on:click`, `manual`, and `reducedMotion: 'disable'` without each
 * primitive having to implement gating itself.
 *
 * @param setup - Runs on activation; returns its own teardown, optionally with its completion.
 * @returns An instance that does nothing until activated.
 * @complexity O(1) beyond the setup itself.
 * @overallScore 100
 */
export function deferredInstance(setup: () => SetupResult): EffectInstance {
  let running: SetupResult | undefined
  let settle: (() => void) | undefined
  let finished = Promise.resolve()
  let finite = false

  const teardown = (): void => {
    cleanupOf(running)?.()
    running = undefined
    settle?.()
  }

  return createJsInstance({
    activate() {
      // A replay starts from a clean slate. A run that ended on its own — a `count-up` reaching its
      // target, a `split-text` finishing its stagger — left `running` holding a teardown nobody
      // called, and overwriting it below would orphan that teardown: the count's accessible layers
      // would be installed a second time on top of the first, and the split's original children
      // would never come back. Cancelling already clears this, so the ordinary path is a no-op.
      if (running !== undefined) teardown()
      running = setup()
      finite = typeof running === 'object' && 'finished' in running
      if (typeof running === 'function' || 'continuous' in running) return
      // Installed here rather than at construction because whether this effect finishes at all is
      // only knowable once its setup has actually started it.
      const work = running.finished
      finished = new Promise((resolve) => {
        settle = resolve
      })
      const resolve = settle
      void work.then(() => resolve?.())
    },
    cancel: teardown,
    finish() {
      // Only a `TimedSetup` can jump to an end state; a continuous effect has none to jump to.
      if (typeof running === 'object' && 'finish' in running) running.finish?.()
      settle?.()
    },
    destroy: teardown,
    finished: () => finished,
    // Only an explicit marker counts. A bare `Cleanup` deliberately does not — see
    // `ContinuousSetup` above for why the two cannot be told apart by shape.
    continuous: () => typeof running === 'object' && 'continuous' in running,
    finite: () => finite,
  })
}

/**
 * Wrap a `(el, params, ctx) => SetupResult`-shaped setup function as a deferred
 * `Primitive['prepare']`.
 *
 * Every JS primitive's `prepare` is `deferredInstance(() => setup(...args))` — this names that
 * composition once instead of re-deriving it at each of the library's fourteen call sites.
 *
 * @complexity O(1) time and space beyond the wrapped call.
 * @overallScore 100
 */
export function deferPrepare<Args extends unknown[]>(
  setup: (...args: Args) => SetupResult,
): (...args: Args) => EffectInstance {
  return (...args: Args) => deferredInstance(() => setup(...args))
}

export interface JsInstanceHooks {
  /** Start the effect. Never called before the animator's gate opens. */
  activate(): void
  cancel?(): void
  finish?(): void
  /** Release listeners, observers, subscriptions, and inserted nodes. */
  destroy: Cleanup
  /**
   * Resolve when the effect completes. Continuous effects may simply never resolve.
   *
   * Read on every access rather than captured once, so a setup that only learns its own completion
   * at activation time can swap in a real promise — the animator and `play()` both read
   * `finished` after `activate()`, never before.
   */
  finished?(): Promise<void>
  /**
   * Whether this effect never ends. Read on every access, for the same reason as `finished`: a
   * deferred setup only learns which kind it is once it has run. See `EffectInstance.continuous`.
   */
  continuous?(): boolean
  /** Whether the last run produced a real completion. See `EffectInstance.finite`. */
  finite?(): boolean
}

/**
 * Build a JS-rendered instance from a primitive's hooks, filling in the optional operations.
 *
 * Keeps primitives free of lifecycle boilerplate while still guaranteeing the animator every
 * operation it needs.
 *
 * @complexity O(1) time and space.
 * @overallScore 100
 */
export function createJsInstance(hooks: JsInstanceHooks): EffectInstance {
  let active = false
  /**
   * Which run the `active` flag currently describes, so a promise settling late cannot clear a
   * flag that now belongs to a newer run — a cancel resolves the old `finished` a microtask after
   * the re-activation that replaced it.
   */
  let run = 0
  return {
    activate() {
      if (active) return
      // Flipped only once `hooks.activate()` returns, not before it runs: `Animator.activate()`
      // now catches a throw from here (see animator.ts) and may retry a later explicit
      // `activate()` call on the same instance. Marking `active` first meant a throwing setup
      // left this instance permanently stuck "active" with nothing actually running — every
      // future `activate()` call became a silent no-op via the guard above, with no way back in.
      hooks.activate()
      active = true
      const id = ++run
      // A continuous effect has no end, so its guard is meant to be permanent: nothing will ever
      // resolve, and re-running a pin's or a drag handler's setup on top of itself is exactly what
      // the guard is for.
      if (hooks.continuous?.()) return
      // A timed effect's run is over when its own promise resolves, and nothing else was telling
      // this wrapper so. `cancel()` and `destroy()` cleared `active`; natural completion did not,
      // which left every finite JS effect — `count-up`, `split-text`, `scramble` — startable
      // exactly once. A second `on:click` reached the guard above and returned silently while the
      // animator, reading only the already-resolved `finished`, reported a fresh start and an
      // immediate finish.
      //
      // Read after `hooks.activate()` returns, never before: a deferred setup only learns which
      // promise is its own once it has run. See `JsInstanceHooks.finished`.
      void (hooks.finished?.() ?? Promise.resolve()).then(() => {
        if (id === run) active = false
      })
    },
    cancel() {
      hooks.cancel?.()
      active = false
    },
    finish() {
      hooks.finish?.()
    },
    get finished() {
      return hooks.finished?.() ?? Promise.resolve()
    },
    get continuous() {
      return hooks.continuous?.() ?? false
    },
    get finite() {
      return hooks.finite?.()
    },
    destroy() {
      active = false
      hooks.destroy()
    },
  }
}

/**
 * Run `fn` on the next frame, falling back to a 16ms timer where there is no animation frame.
 *
 * @returns A handle that cancels the pending call.
 * @complexity O(1) time and space.
 * @overallScore 100
 */
function nextFrame(win: Window, fn: () => void): { cancel: () => void } {
  if (typeof win.requestAnimationFrame === 'function') {
    const id = win.requestAnimationFrame(fn)
    return { cancel: () => win.cancelAnimationFrame?.(id) }
  }
  const id = setTimeout(fn, 16)
  return { cancel: () => clearTimeout(id) }
}

/**
 * Replay a finite JS instance `repeat:` times, or forever.
 *
 * Each iteration is `inner.activate()` again: `deferredInstance` re-runs a finished setup from a
 * clean slate, so replay needs no new mechanism, only a loop. The next iteration is scheduled on
 * the next animation frame, never a microtask, so a run that completes instantly cannot starve the
 * event loop. The loop stops when `inner.finite` is not `true` — a setup that bailed out with a
 * bare cleanup is indistinguishable by shape from a real run, and looping it would spin.
 *
 * Rejected: inferring repeatability at runtime for every JS instance — the compile-time warning
 * would then lie for continuous effects. Repeatability is declared on the primitive instead.
 *
 * @param inner - The instance to replay.
 * @param repeat - The validated `repeat:` value: a positive whole number or `infinite`.
 * @param win - Window supplying `requestAnimationFrame`.
 * @complexity O(1) time and space per iteration.
 * @overallScore 100
 */
export function repeatedInstance(inner: EffectInstance, repeat: string, win: Window): EffectInstance {
  const total = isInfiniteRepeat(repeat) ? Infinity : Number(repeat)
  const loop = createRepeatLoop(inner, total, win)
  return {
    activate: loop.activate,
    cancel: () => { loop.stop(); inner.cancel() },
    finish: () => { loop.stop(); inner.finish() },
    destroy: () => { loop.stop(); inner.destroy() },
    get finished() {
      return loop.finished
    },
    get cadenceFinished() {
      return inner.setupOnly || (total === Infinity && inner.finite === true) ? null : loop.finished
    },
    get continuous() {
      return inner.continuous
    },
    get finite() {
      return inner.finite
    },
    replaceOnActivate: inner.replaceOnActivate,
  }
}

// Keep frame scheduling and its cancellation generation together, apart from the wrapper's getters.
function createRepeatLoop(inner: EffectInstance, total: number, win: Window) {
  let generation = 0
  let stopped = true
  let pending: { cancel: () => void } | undefined
  let finished = Promise.resolve()
  let settle: (() => void) | undefined

  const halt = (): void => {
    generation++
    pending?.cancel()
    pending = undefined
  }
  const stop = (): void => {
    stopped = true
    halt()
    settle?.()
  }

  const run = (done: number, gen: number): void => {
    inner.activate()
    void inner.finished.then(() => {
      if (gen !== generation || stopped) return
      if (inner.finite !== true || done + 1 >= total) return stop()
      pending = nextFrame(win, () => {
        pending = undefined
        if (gen === generation && !stopped) run(done + 1, gen)
      })
    })
  }

  return {
    activate() {
      // A second activation while looping restarts the count, like a re-click does today.
      halt()
      if (!stopped) inner.cancel()
      settle?.()
      stopped = false
      finished = new Promise<void>((resolve) => {
        settle = resolve
      })
      run(0, generation)
    },
    stop,
    get finished() {
      return finished
    },
  }
}
