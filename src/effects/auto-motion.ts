import { clampPeriod, createAutoMotion, MIN_PERIOD_MS } from '../core/auto-motion.js'
import type { AutoMotion, AutoMotionRequest } from '../core/auto-motion.js'
import type { PrepareContext } from '../core/effect-context.js'
import { createAttributeLedger } from '../core/owned-styles.js'
import type { AttributeLedger } from '../core/owned-styles.js'
import { resolveTarget } from '../core/target.js'
import type { Cleanup, EffectParams, ParamSpec } from '../core/types.js'
import { PAUSE_PARAMETER } from '../shared/transitions/pause.js'
import { bindControl, queryDeckControls } from './step-index.js'
import type { ControlGroup } from './step-index.js'

/*
 * The scheduler itself (`createAutoMotion`, the period floor, the pause rules) lives in
 * `core/auto-motion.ts` since the `every:` cadence needed it from the animator, which may not import
 * effects. Re-exported so every existing importer of this path keeps compiling; new core code imports
 * from core directly. What stays here is the deck-facing half: how a deck reads `autoplay:`/`spin:`/
 * `pause:`/`hover:` and reflects pause onto its control.
 */
export { clampPeriod, createAutoMotion }
export type { AutoMotion, AutoMotionRequest }

/**
 * Make the author's pause control hold every other clock-driven effect on the same host.
 *
 * Effects composed on one element (`starfield, carousel-warp autoplay:6s`) each own a separate
 * kind of motion, but a visitor sees one pause button and expects the whole element to stop
 * (WCAG 2.2.2). Compiled CSS effects are gated by `animation-play-state` on the host, which is the
 * property `control().pause()` writes, through the host's own style ledger (`ctx.style`, the same
 * ledger object the CSS instances use). Writing it here, through that ledger, reaches every such
 * effect on the host without this widget knowing which ones they are, and unwinds with them on
 * teardown. It writes nothing until a pause is first pressed, so an unpaused widget leaves the
 * other effects' own play state alone.
 *
 * @param ctx - The widget's prepare context; `ctx.style` is the host's ledger.
 * @returns A setter: `true` holds the host's other effects, `false` lets them run again.
 * @complexity O(1) time and space per call.
 */
export function createHostPlayhead(ctx: PrepareContext): (paused: boolean) => void {
  let held = false
  return (paused) => {
    if (paused === held) return
    held = paused
    ctx.style.set('animation-play-state', paused ? 'paused' : 'running')
  }
}

/*
 * Stepped motion: how long the deck rests on each slide before moving to the next. `0s` is off.
 *
 * The `slideshow` model — a timer pressing "next", with the stylesheet's own transition doing the
 * travel — and its two-second floor. Negative steps backwards. One declaration for every deck, so
 * the spelling and the default cannot drift between the spatial decks and the flat one.
 */
export { AUTOPLAY_PARAM } from '../shared/timing/parameters.js'

/*
 * A control that pauses and resumes the deck's own motion, resolved like `next:`/`prev:`/`jump:`.
 *
 * An empty authored button gets the same icon as a generated pause button. It gets
 * `aria-pressed` (true while paused) so it announces as the toggle it is. Moving content that starts
 * on its own and runs past five seconds needs a way to stop it (WCAG 2.2.2); hover and keyboard
 * focus already pause, and this is the control for everyone else.
 */
export const PAUSE_PARAM: ParamSpec = PAUSE_PARAMETER

/*
 * What the pointer resting on the deck does to its own motion: `pause` (the default) holds it still,
 * `none` lets it carry on under the pointer — for a deck that is ambient decoration rather than
 * something to read, or one so large that a resting mouse is almost always over it.
 *
 * The name and the `none` are the catalogue's existing ones: `shaders`' `hover:` likewise says what
 * hovering does, and `none` there means "nothing". Only the hover reason goes; keyboard focus, the
 * `pause:` control and reduced motion still stop the deck, so WCAG 2.2.2's "a way to pause" stands.
 */
export { HOVER_PARAM } from '../shared/timing/parameters.js'

/** What {@link createDeckMotion} needs from a deck. */
export interface DeckMotionRequest {
  el: Element
  ctx: PrepareContext
  params: EffectParams
  /** Prefix for warnings, the word an author would recognise. */
  label: string
  /** How long a manual move takes to settle, so the motion does not resume mid-transition. */
  settleMs: number
  minAutoplayMs?: number
  /** Step the deck one place. */
  step(direction: 1 | -1): void
  onAutoplayProgress?: AutoMotionRequest['onAutoplayProgress']
  generatedPause?: HTMLButtonElement
  /**
   * The continuous half, for a deck that has a continuous position to spin (`spin:`). Omitted, the
   * deck has no `spin:` parameter and only `autoplay:` is read.
   */
  spin?: Pick<AutoMotionRequest, 'advance' | 'setSpinning'>
}

/** What {@link createDeckMotion} returns. */
export interface DeckMotion {
  /** The motion handle the deck's manual inputs talk to (`interrupt`, `hold`). */
  motion: AutoMotion
  /**
   * The `pause:` control as a group for the deck's own delegated listener, or `null` when none was
   * named or there is nothing to pause. Bound by the deck, so a press on it goes through the same
   * one listener — and the same inside-first search (`core/target.ts`'s `queryControls`) — as its
   * arrows and dots. A pause button in a band header outside the ring needs no `scope:`.
   */
  pause: ControlGroup | null
  release: Cleanup
}

/**
 * The configured motion, after the floor, with the both-set conflict resolved.
 *
 * @complexity O(1) time and space.
 */
function motionPeriods(request: DeckMotionRequest): { spin: number; autoplay: number } {
  const { params, ctx, label, minAutoplayMs = MIN_PERIOD_MS } = request
  const spinRaw = request.spin ? params.ms('spin', 0) : 0
  const autoplayRaw = params.ms('autoplay', 0)
  const spin = clampPeriod(spinRaw)
  const autoplay = clampPeriod(autoplayRaw, minAutoplayMs)
  if (spin !== spinRaw) ctx.warn(`${label} spin: minimum is 2s; clamped to ${Math.abs(spin) / 1000}s`)
  if (autoplay !== autoplayRaw) {
    ctx.warn(`${label} autoplay: minimum is ${minAutoplayMs / 1000}s; clamped to ${Math.abs(autoplay) / 1000}s`)
  }
  if (spin !== 0 && autoplay !== 0) {
    ctx.warn(`${label}: spin: and autoplay: are both set; spin: wins`)
    return { spin, autoplay: 0 }
  }
  return { spin, autoplay }
}

/*
 * Elements whose deck went away paused, for a deck that takes over the same element in this task.
 *
 * Setting `data-kui` tears one effect down and installs the next synchronously, and the pause dies
 * with the old deck's closures, so without this a visitor who stopped the motion (WCAG 2.2.2) has it
 * start again because they chose another arrangement. It lives here rather than beside the poses in
 * `carousel/glide.ts` because the pause belongs to every deck on this scheduler, the flat `carousel`
 * included, and because a glide's record is skipped where it could not play and when a deck replays.
 *
 * The microtask is the expiry, as it is for those poses: an entry still here afterwards means nothing
 * replaced the deck, and a deck installed on this element later must start fresh. Reduced motion needs
 * nothing from this, since a deck starts paused under it anyway.
 */
const carriedPauses = new WeakSet<Element>()

interface PauseButton {
  users: number
  ledger: AttributeLedger
  icon?: { svg: SVGSVGElement; path: SVGPathElement }
}

const pauseButtons = new WeakMap<Element, PauseButton>()

/** Hand this element's pause to whichever deck replaces it in this task. O(1). */
function carryPause(el: Element): void {
  carriedPauses.add(el)
  queueMicrotask(() => carriedPauses.delete(el))
}

// Each deck tracks its own paused state, but shared buttons restore only after the last owner leaves.
function createPauseControlState(request: DeckMotionRequest, pauseSelector: string) {
  const { el, ctx, generatedPause } = request
  const buttons = new Map<Element, PauseButton>()
  const targets = (): Element[] => {
    if (generatedPause) return [generatedPause]
    return pauseSelector ? queryDeckControls(el, ctx, pauseSelector) : []
  }
  const startPaused = carriedPauses.delete(el) && targets().length > 0
  let paused = startPaused
  const holdHost = createHostPlayhead(ctx)
  const reflectPaused = (next: boolean): void => {
    paused = next
    holdHost(next)
    for (const node of targets()) {
      const button = pauseButtons.get(node) ?? { users: 0, ledger: createAttributeLedger(node) }
      if (node.localName === 'button' && !node.childElementCount && !node.textContent?.trim()) {
        node.insertAdjacentHTML('beforeend', '<svg data-kui-part="icon" aria-hidden="true" viewBox="0 0 12 12" width="12" height="12" fill="currentColor"><path/></svg>')
        const svg = node.lastElementChild as SVGSVGElement
        button.icon = { svg, path: svg.firstElementChild as SVGPathElement }
      }
      if (!buttons.has(node)) {
        button.users++
        buttons.set(node, button)
        pauseButtons.set(node, button)
      }
      button.ledger.set('aria-pressed', String(next))
      button.icon?.path.setAttribute('d', next
        ? 'M3 1 L11 6 L3 11 Z'
        : 'M3 1 H4 Q5 1 5 2 V10 Q5 11 4 11 H3 Q2 11 2 10 V2 Q2 1 3 1 Z M8 1 H9 Q10 1 10 2 V10 Q10 11 9 11 H8 Q7 11 7 10 V2 Q7 1 8 1 Z')
    }
  }
  const release = (): void => {
    for (const [node, button] of buttons) {
      if (--button.users > 0) continue
      button.ledger.restore()
      button.icon?.svg.remove()
      pauseButtons.delete(node)
    }
    buttons.clear()
    if (paused) carryPause(el)
  }
  return { startPaused, reflectPaused, release }
}

function bindPauseControl(request: DeckMotionRequest, selector: string, enabled: boolean, toggle: Cleanup): ControlGroup | null {
  if (!selector) return null
  const { el, ctx, params, label } = request
  if (!enabled) {
    ctx.warn(`${label} pause: has nothing to pause without ${request.spin ? 'spin: or ' : ''}autoplay:`)
    return null
  }
  // Re-resolving an already-valid selector warns nothing, so an invalid one is named once.
  return bindControl({ el, ctx, params, label }, 'pause', toggle)
}

/**
 * A deck's `autoplay:` (and, for a spatial deck, `spin:`) with its `pause:` control: the periods,
 * the floor and its warning, the scheduler, and the `aria-pressed` the control carries.
 *
 * The deck-facing half of {@link createAutoMotion}, so the spatial decks and the flat `carousel`
 * read the same parameters, warn the same way and reflect pause the same way — the only things a
 * deck supplies are how it steps and, if it spins, how it advances.
 *
 * A pause carried over from the deck this one replaced is taken up only if there is a control to lift
 * it: a deck left stopped with no way to restart it would be worse than one that moves.
 *
 * @complexity O(1) at setup plus one scoped query for a named `pause:`; O(m) per pause toggle in the
 *   matched controls.
 */
// Keep shared button ownership and pause carryover in the scheduler's own lifecycle.
export function createDeckMotion(request: DeckMotionRequest): DeckMotion {
  const { el, ctx, params, label, settleMs, step, generatedPause } = request
  const { spin, autoplay } = motionPeriods(request)
  const pauseSelector = resolveTarget(params.text('pause'), ctx, `${label} pause`)
  const pauseState = createPauseControlState(request, pauseSelector)

  const motion = createAutoMotion({
    el,
    ctx,
    spinMs: spin,
    autoplayMs: autoplay,
    settleMs,
    pauseOnHover: !params.is('hover', 'none'),
    advance: request.spin?.advance,
    step,
    setSpinning: request.spin?.setSpinning,
    onAutoplayProgress: autoplay !== 0 ? request.onAutoplayProgress : undefined,
    onPausedChange: pauseState.reflectPaused,
    startPaused: pauseState.startPaused,
  })
  const toggle = (): void => motion.toggle()
  generatedPause?.addEventListener('click', toggle)

  const pause = bindPauseControl(request, pauseSelector, motion.enabled, toggle)

  return {
    motion,
    pause,
    release() {
      motion.release()
      generatedPause?.removeEventListener('click', toggle)
      pauseState.release()
    },
  }
}
