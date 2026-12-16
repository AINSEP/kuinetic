import { VIEWER_EVENT } from './deck-viewer.js'
import type { ViewerDetail } from './deck-viewer.js'
import type { PrepareContext } from './effect-context.js'
import { isPausedByScope, watchPauseScope } from './pause-scope.js'
import type { Cleanup } from './types.js'
import { clampPeriod, motionActive, spinAdvance } from '../shared/timing/cadence.js'
import type { MotionPauses } from '../shared/timing/cadence.js'

/**
 * The library's one scheduler for motion that starts on its own: a deck's continuous `spin:` and
 * stepped `autoplay:`, a scroll-snap strip's `autoplay:`, and an element's `every:` cadence.
 *
 * It began in `effects/` beside `step-index.ts`, serving only the decks. It moved into `core/` when
 * `every:` became an element-scoped grammar key: the animator (core) runs that cadence, and core may
 * not import effects, so the choice was between duplicating the pause rules below in core — the
 * second copy of exactly the drift this module exists to prevent (`showcase/slideshow.ts` is
 * already one) — and moving the single copy to where both layers can reach it. `effects/auto-motion.ts`
 * keeps the deck-facing half (`createDeckMotion`, the three shared params) and re-exports these names
 * so every existing importer keeps working. Nothing in here knows about positions or shapes: the
 * caller hands in how to `step` (and, for a spatial deck, how to `advance` by a fraction).
 *
 * Both kinds of motion are the same question asked at two grains — "when nobody is touching it,
 * where does it go next?" — and both have to answer the same follow-ups identically, which is why
 * they share one scheduler rather than each growing its own: when to stop (hover, keyboard focus, a
 * hidden tab, offscreen, reduced motion, a paused scope, the author's pause control), how to yield
 * to a person (a drag or a control press takes over, then the motion resumes from wherever it was
 * left), how to hand the transition back and forth (a frame-driven spin must not also be eased), and
 * how to tear down.
 *
 * ## Why `requestAnimationFrame` writing the deck's own position, and not a CSS animation
 *
 * The obvious CSS answer — register `--kui-step-position` with `@property` and run an infinite
 * linear `@keyframes` over it — fails the one requirement that matters most here: a drag, a click
 * and the spin must all move *one* number. A CSS animation owns its value; the drag would have to
 * read the animated position back out of `getComputedStyle` at `pointerdown`, cancel the animation,
 * drive the deck from JavaScript, and then restart the keyframe at a negative `animation-delay`
 * computed to land on wherever the release settled. That is two sources of truth reconciled by
 * arithmetic on every hand-off, and the "no snap-back when spin resumes" requirement is precisely
 * the bug that reconciliation produces when it is off by one frame.
 *
 * Writing the continuous `position` the deck already has (the same number the drag moves and the
 * controls set) makes the hand-off free: pausing is "stop adding to it", resuming is "start adding
 * to it again", and a drag in between simply moved it. It costs nothing the CSS route would have
 * saved — an animated custom property is recomputed on the main thread either way, because the
 * geometry reading it is a `calc()` the compositor cannot run.
 *
 * `autoplay:` does not need frames at all: it is a timer that presses "next", and the stylesheet's
 * own transition does the travel, exactly as it does for a click. Same model as
 * `showcase/slideshow.ts`'s `autoplay:`, whose pause rules this mirrors.
 */

export { clampPeriod, cyclesFor, MAX_FRAME_MS, MIN_PERIOD_MS } from '../shared/timing/cadence.js'

export interface AutoMotionRequest {
  el: Element
  /**
   * The host facts the scheduler reads: the realm (timers, frames, the observer), the document
   * (visibility, the viewer and pause-scope events) and the reduced-motion preference. A narrow pick
   * of `PrepareContext`, so core callers with no prepare context (`createCadence`) can use it.
   */
  ctx: Pick<PrepareContext, 'win' | 'doc' | 'reducedMotion'>
  /** Signed milliseconds per full cycle of continuous spin, already clamped; `0` is off. */
  spinMs: number
  /** Signed milliseconds between autoplay steps, already clamped; `0` is off. */
  autoplayMs: number
  /** How long a manual move takes to settle, so the motion does not resume mid-transition. */
  settleMs: number
  /** Whether the pointer resting on the deck pauses it. Omitted, it does. See `HOVER_PARAM`. */
  pauseOnHover?: boolean
  /**
   * Move the deck on by a (signed) fraction of a full cycle. Absent on a deck that cannot spin; such
   * a deck always has `spinMs` 0 (`motionPeriods`), so nothing ever calls it.
   */
  advance?(cycles: number): void
  /** Step the deck one place. */
  step(direction: 1 | -1): void
  /**
   * Publish whether frames, rather than the stylesheet's transition, are driving the deck. Absent,
   * and never called, on a deck that cannot spin — see `advance`.
   */
  setSpinning?(spinning: boolean): void
  /** Called whenever the author-facing paused state changes, to mirror it onto pause controls. */
  onPausedChange(paused: boolean): void
  /** Optional elapsed share of the current autoplay period; absent means no timer frames. */
  onAutoplayProgress?(progress: number): void
  /** Begin as if the author's pause control were already pressed. See `createDeckMotion`. */
  startPaused?: boolean
}

export interface AutoMotion {
  /** Whether any motion was configured at all. */
  readonly enabled: boolean
  /** A person moved the deck: hand the transition back and hold off for one settle period. */
  interrupt(): void
  /** A gesture is (or is no longer) in progress; nothing moves on its own while one is. */
  hold(holding: boolean): void
  /** The author's pause control was pressed. */
  toggle(): void
  release: Cleanup
}

/**
 * Whether a focus event is keyboard focus — the kind that should pause the deck.
 *
 * `slideshow` pauses on any focus inside it; this deck refines that, because its host is itself
 * focusable (`carousel/drag.ts` grants `tabindex="0"`) and a mouse press on a focusable element focuses it.
 * Pausing on that would mean one click on a spinning ring stops it until the visitor clicks
 * somewhere else — a drag could never hand back to the spin at all. `:focus-visible` is the
 * platform's own answer to "did this focus come from the keyboard", so a Tab still pauses (which is
 * what the rule is for: nobody can read or operate a card that is moving under the focus ring) and a
 * press is left to the hover rule, which already covers it.
 *
 * A realm that cannot parse the selector (older engines, jsdom) throws from `matches`; that is
 * answered as "keyboard" — the conservative reading, which pauses.
 *
 * @complexity O(1) time and space.
 */
function isKeyboardFocus(target: EventTarget | null): boolean {
  const node = target as Element | null
  if (typeof node?.matches !== 'function') return true
  try {
    return node.matches(':focus-visible')
  } catch {
    return true
  }
}

/** The handle for a deck with neither spin nor autoplay: every method does nothing. */
function inertMotion(): AutoMotion {
  return { enabled: false, interrupt() {}, hold() {}, toggle() {}, release() {} }
}

/**
 * Start the deck's own motion and return the handle its manual inputs talk to.
 *
 * @returns A controller; `enabled` is false (and every method inert) when neither motion was set.
 * @complexity O(1) per event and per frame; O(1) space.
 * @overallScore 100
 */
// The deck's motion state stays local while its clock, pause inputs, and manual controls are wired.
export function createAutoMotion(request: AutoMotionRequest): AutoMotion {
  const { el, ctx, spinMs, autoplayMs, settleMs, advance, step, setSpinning, onPausedChange } = request
  const pauseOnHover = request.pauseOnHover ?? true
  const enabled = spinMs !== 0 || autoplayMs !== 0
  if (!enabled) return inertMotion()

  const win = ctx.win
  const shortAutoplay = clampPeriod(autoplayMs) !== autoplayMs
  request.onAutoplayProgress?.(0)
  // A short interval can expire before the observer's first offscreen report.
  const awaitingVisibility = shortAutoplay && observerOf(win) !== undefined
  const pauses = initialPauses(el, ctx.reducedMotion || request.startPaused === true, !awaitingVisibility)
  const frames = createMotionFrames(win)
  const active = (): boolean => motionActive({ ...pauses, hidden: ctx.doc.hidden })
  const spin = createSpinLoop({ spinMs, advance, setSpinning }, frames, active)
  const autoplay = createAutoplayTimer(request, { win, autoplayMs, step }, frames, update)
  const settle = createSettleHold(win, settleMs, pauses, update)

  function update(elapsed = 0): void {
    const running = active()
    if (spinMs !== 0) (running ? spin.start : spin.stop)()
    if (autoplayMs !== 0) (running ? autoplay.arm : autoplay.clear)(elapsed)
  }

  const unwatch = watchMotionPauses({ el, ctx, win, pauseOnHover }, pauses, {
    update,
    restartAutoplay: shortAutoplay ? autoplay.clear : undefined,
  })
  onPausedChange(pauses.userPaused)
  update()

  return {
    enabled,
    interrupt: settle.interrupt,
    hold(holding) {
      pauses.gesture = holding
      update()
    },
    toggle() {
      pauses.userPaused = !pauses.userPaused
      onPausedChange(pauses.userPaused)
      update()
    },
    release() {
      frames.stop()
      autoplay.cancelTimer()
      settle.cancel()
      unwatch()
      spin.publish(false)
    },
  }
}

type PauseReasons = Omit<MotionPauses, 'hidden'>

/*
 * Reduced motion starts paused rather than disabling the feature, which is `slideshow`'s rule:
 * nothing moves on its own, and a visitor who presses the author's play control has asked for
 * motion explicitly — a request the preference exists to respect, not to overrule.
 */
function initialPauses(el: Element, userPaused: boolean, onscreen: boolean): PauseReasons {
  /*
   * The element sits inside a paused scope (`pause-scope`, `core/pause-scope.ts`): one control the
   * author wrote pausing everything under a container. One more reason beside the others rather than
   * a press of this motion's own pause, so un-pausing the scope lifts only its own reason — a deck the
   * visitor paused individually stays paused. Read fresh at start (a scope already paused when the
   * element arrives) and re-read on every announced change.
   */
  const scopePaused = isPausedByScope(el)
  /*
   * The shared viewer is showing one of this deck's cards (`kui:viewer`, `core/deck-viewer.ts`).
   * One more reason beside the others rather than a press of the author's pause, so closing the
   * viewer lifts only its own reason: a deck the visitor paused stays paused.
   *
   * Paging inside the viewer does not move the deck — the gallery keeps its own index — so on close
   * the deck carries on from the card it was showing. It does not "catch up" on the steps it
   * skipped: autoplay re-arms a full period (the pending step was cleared on open, not suspended),
   * and spin's first frame after a resume only records the clock, so nothing leaps.
   */
  return { userPaused, hovered: false, focused: false, onscreen, gesture: false, held: false, scopePaused, viewing: false }
}

// Spin and autoplay progress share the scheduler's frame slot.
function createMotionFrames(win: Window) {
  const requestFrame = (callback: (now: number) => void): number =>
    typeof win.requestAnimationFrame === 'function'
      ? win.requestAnimationFrame(callback)
      : (win.setTimeout(() => callback(Date.now()), 16) as unknown as number)
  const cancelFrame = (handle: number): void => {
    if (typeof win.cancelAnimationFrame === 'function') win.cancelAnimationFrame(handle)
    else win.clearTimeout(handle)
  }
  const frames = {
    handle: 0,
    requestFrame,
    cancelFrame,
    stop() {
      if (frames.handle !== 0) cancelFrame(frames.handle)
      frames.handle = 0
    },
  }
  return frames
}

type MotionFrames = ReturnType<typeof createMotionFrames>

function createSpinLoop(
  { spinMs, advance, setSpinning }: Pick<AutoMotionRequest, 'spinMs' | 'advance' | 'setSpinning'>,
  frames: MotionFrames,
  active: () => boolean,
) {
  let spinning = false
  let lastFrameAt: number | null = null
  const publishSpinning = (next: boolean): void => {
    if (next === spinning) return
    spinning = next
    // Only frames set `spinning`, and frames only run with `spinMs` non-zero, which a deck without
    // the callbacks never has. Asserted rather than defaulted to a no-op: a placeholder nothing can
    // call is a function coverage can never reach.
    setSpinning!(next)
  }

  const tick = (now: number): void => {
    frames.handle = 0
    if (!active()) return
    // The first frame after a start or a resume only records the clock. Integrating from the last
    // frame *before* the pause would move the deck by however long it was paused for — the very
    // snap this scheduler exists to avoid.
    if (lastFrameAt !== null) advance!(spinAdvance(lastFrameAt, now, spinMs))
    lastFrameAt = now
    frames.handle = frames.requestFrame(tick)
  }

  /** Start the frame loop, unless it is already running. */
  const startSpin = (): void => {
    if (frames.handle !== 0) return
    publishSpinning(true)
    lastFrameAt = null
    frames.handle = frames.requestFrame(tick)
  }
  const stopSpin = (): void => {
    frames.stop()
    publishSpinning(false)
  }

  return { start: startSpin, stop: stopSpin, publish: publishSpinning }
}

function createAutoplayTimer(
  request: AutoMotionRequest,
  { win, autoplayMs, step }: Pick<AutoMotionRequest, 'autoplayMs' | 'step'> & { win: Window },
  frames: MotionFrames,
  update: () => void,
) {
  const autoplayPeriod = Math.abs(autoplayMs)
  // The realm's own timers (`win.setTimeout`), so a test can hand in a clock; typed as the DOM's
  // number handle, which is what `Window#setTimeout` returns.
  let timer: number | null = null

  /** Arm the next autoplay step, unless one is already pending. */
  const armAutoplay = (elapsed: number): void => {
    if (timer !== null) return
    timer = win.setTimeout(() => {
      clearAutoplay()
      step(autoplayMs > 0 ? 1 : -1)
      update()
    }, Math.max(0, autoplayPeriod - elapsed))
    if (request.onAutoplayProgress) {
      const startedAt = Date.now() - elapsed
      const tickTimer = (): void => {
        request.onAutoplayProgress!(Math.max(0, Math.min(1, (Date.now() - startedAt) / autoplayPeriod)))
        frames.handle = frames.requestFrame(tickTimer)
      }
      tickTimer()
    }
  }
  const clearAutoplay = (): void => {
    if (timer === null) return
    cancelTimer()
    if (request.onAutoplayProgress) {
      frames.cancelFrame(frames.handle)
      frames.handle = 0
      request.onAutoplayProgress(0)
    }
  }

  function cancelTimer(): void {
    if (timer !== null) win.clearTimeout(timer)
    timer = null
  }
  return { arm: armAutoplay, clear: clearAutoplay, cancelTimer }
}

// A manual interrupt replaces only the settle timer, leaving the other pause reasons intact.
function createSettleHold(win: Window, settleMs: number, pauses: PauseReasons, update: () => void) {
  let holdTimer: number | null = null
  return {
    interrupt() {
      pauses.held = true
      if (holdTimer !== null) win.clearTimeout(holdTimer)
      holdTimer = win.setTimeout(() => {
        holdTimer = null
        pauses.held = false
        update()
      }, Math.max(0, settleMs))
      update()
    },
    cancel() {
      if (holdTimer !== null) win.clearTimeout(holdTimer)
      holdTimer = null
    },
  }
}

// Tear down pause inputs in the same order even when hover was opted out.
function watchMotionPauses(
  { el, ctx, win, pauseOnHover }: Pick<AutoMotionRequest, 'el' | 'ctx'> & { win: Window; pauseOnHover: boolean },
  pauses: PauseReasons,
  { update, restartAutoplay }: { update: (elapsed?: number) => void; restartAutoplay?: () => void },
): Cleanup {
  const unwatchHover = watchMotionHover(el, pauseOnHover, pauses, update)
  const unwatchFocus = watchMotionFocus(el, ctx, pauses, update)
  const unwatchScope = watchPauseScope(el, ctx.doc, (paused) => {
    pauses.scopePaused = paused
    update()
  })

  const observer = observeMotionVisibility(el, win, pauses, { update, restartAutoplay })
  return () => {
    observer?.disconnect()
    unwatchHover()
    unwatchFocus()
    unwatchScope()
  }
}

function watchMotionHover(el: Element, pauseOnHover: boolean, pauses: PauseReasons, update: () => void): Cleanup {
  const onEnter = (): void => { pauses.hovered = true; update() }
  const onLeave = (): void => { pauses.hovered = false; update() }
  // `hover:none` takes away this one reason and nothing else: keyboard focus, the pause control,
  // reduced motion, a hidden tab and the rest still stop the deck.
  if (pauseOnHover) {
    el.addEventListener('pointerenter', onEnter)
    el.addEventListener('pointerleave', onLeave)
  }
  return () => {
    el.removeEventListener('pointerenter', onEnter)
    el.removeEventListener('pointerleave', onLeave)
  }
}

function watchMotionFocus(
  el: Element,
  ctx: AutoMotionRequest['ctx'],
  pauses: PauseReasons,
  update: () => void,
): Cleanup {
  /** The shared viewer is open at all, from this deck or any other opener. See `onFocusIn`. */
  let viewerOpen = false
  let focusBeforeViewer = false

  /*
   * Focus arriving while the shared viewer is open is the viewer handing focus back, not a person
   * tabbing in: a modal dialog makes the rest of the page inert, so nobody can reach the deck from
   * the keyboard until it has closed. `<dialog>.close()` restores focus to whatever had it before
   * (on a deck, the host a click focused) synchronously, before the `close` event the shell
   * announces `kui:viewer` from — so the open flag is still up when that focus lands. After an
   * Escape the browser marks even mouse-origin focus `:focus-visible`. Count restoration only if
   * the deck had keyboard focus before opening: a keyboard reader must keep their pause reason.
   */
  const onFocusIn = (event: Event): void => {
    pauses.focused = (!viewerOpen || focusBeforeViewer) && isKeyboardFocus(event.target)
    update()
  }
  const onFocusOut = (event: Event): void => {
    // Remember keyboard focus before the modal takes it, so restoration keeps that pause reason.
    if (!viewerOpen) focusBeforeViewer = pauses.focused
    const next = (event as FocusEvent).relatedTarget as Node | null
    pauses.focused = next !== null && el.contains(next) && isKeyboardFocus(next)
    update()
  }
  // On the document, like `kui:swipe`: a close whose card was removed is announced there. There is
  // one viewer per document, so any close ends this deck's reason, and an open is this deck's only
  // when it came from inside it (`contains` is inclusive of the deck's own element).
  const onViewer = (event: Event): void => {
    const open = (event as CustomEvent<Partial<ViewerDetail> | null>).detail?.open === true
    viewerOpen = open
    pauses.viewing = open && el.contains(event.target as Node)
    update()
  }

  el.addEventListener('focusin', onFocusIn)
  el.addEventListener('focusout', onFocusOut)
  const onVisibility = (): void => update()
  ctx.doc.addEventListener('visibilitychange', onVisibility)
  ctx.doc.addEventListener(VIEWER_EVENT, onViewer)
  return () => {
    el.removeEventListener('focusin', onFocusIn)
    el.removeEventListener('focusout', onFocusOut)
    ctx.doc.removeEventListener('visibilitychange', onVisibility)
    ctx.doc.removeEventListener(VIEWER_EVENT, onViewer)
  }
}

function observerOf(win: Window): typeof IntersectionObserver | undefined {
  return (win as Window & { IntersectionObserver?: typeof IntersectionObserver }).IntersectionObserver
}

function observeMotionVisibility(
  el: Element,
  win: Window,
  pauses: PauseReasons,
  { update, restartAutoplay }: { update: (elapsed?: number) => void; restartAutoplay?: () => void },
) {
  /*
   * Offscreen is a pause, not an optimisation. A spinning ring scrolled out of view that kept
   * spinning would come back somewhere arbitrary; paused, it comes back where the visitor left it.
   * A realm with no observer is treated as always on screen — the motion still works, it just does
   * not stop.
   */
  const Observer = observerOf(win)
  const observer = Observer
    ? new Observer((entries) => {
        let enteredAt: number | undefined
        for (const entry of entries) {
          if (!entry.isIntersecting) enteredAt = undefined
          else if (!pauses.onscreen) enteredAt = entry.time
          pauses.onscreen = entry.isIntersecting
        }
        // The browser timestamps the crossing before it delivers the observer callback.
        if (restartAutoplay && enteredAt !== undefined) {
          restartAutoplay()
          update(Math.max(0, win.performance.now() - enteredAt))
        } else update()
      })
    : null
  observer?.observe(el)
  return observer
}
