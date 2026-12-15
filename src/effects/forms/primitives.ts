import { inertInstance } from '../../core/types.js'
import type { Cleanup, EffectParams, Primitive, ReducedMotionPolicy } from '../../core/types.js'
import type { PrepareContext } from '../../core/effect-context.js'
import { deckLightbox } from '../../core/deck-viewer.js'
import { deferPrepare } from '../../core/instances.js'
import { effectDurationMs } from '../../core/js-params.js'
import { createDeckMotion } from '../auto-motion.js'
import { withTimingContract } from '../shared.js'
import { queryScoped, resolveTarget, scopeParam } from '../../core/target.js'
import { createDeckControls, createStepIndex, DECK_CONTROLS_ATTR, suppressSlideImageDrag } from '../step-index.js'
import { stepOnSwipe } from '../swipe-event.js'
import { rangeFill, computeStrength, nextSubmitStage } from '../../shared/forms/logic.js'
import type { SubmitStage } from '../../shared/forms/logic.js'
import {
  FOCUS_RING_DESCRIPTOR,
  NATIVE_STATE_DESCRIPTOR,
  RADIO_FILL_DESCRIPTOR,
  RANGE_FILL_DESCRIPTOR,
  STEP_PROGRESS_DESCRIPTOR,
  STRENGTH_METER_DESCRIPTOR,
  SUBMIT_FLOW_DESCRIPTOR,
  TOGGLE_MORPH_DESCRIPTOR,
  VALIDATE_CHECK_DESCRIPTOR,
  VALIDATE_SHAKE_DESCRIPTOR,
} from '../../shared/forms/descriptors.js'
import type { PrimitiveDescriptor } from '../../shared/motion/descriptors.js'
import { primitiveFromDescriptor } from '../catalog/descriptor-bindings.js'
import { cloneParameters } from '../../core/descriptor-bindings.js'

export { computeStrength, nextSubmitStage }

/**
 * Form and input primitives (catalog section O).
 *
 * Five of the twelve names — `label-float`, `input-underline-grow`, `toggle-morph`,
 * `checkbox-draw`, `radio-fill` — react to native form state (`:focus`, `:checked`,
 * `:not(:placeholder-shown)`) that the browser already tracks and already re-fires on every state
 * change in both directions. Re-deriving that with a JS listener would be strictly worse: slower,
 * one more thing to clean up, and it would still just toggle a class the browser already toggles
 * for free. The entire animation is a plain CSS `transition` scoped under the compiled
 * `[data-kui-fx~='name']` marker in forms.css. Three of the five (`label-float`,
 * `input-underline-grow`, `checkbox-draw`) are `inertInstance()` — no JS work at all.
 * `toggle-morph` and `radio-fill` need one JS write on load — see `prepareSiblingScale` — because
 * their `scale` param has to reach a sibling element that CSS custom properties can't inherit
 * across.
 *
 * The rest genuinely need JS: `strength-meter` and `range-fill` compute a value from input;
 * `submit-to-spinner-to-check` and `step-progress` are multi-stage state machines a single
 * pseudo-class cannot express.
 */

/**
 * A `javascript` primitive from its descriptor: the channels, schema and facts are shared, the
 * `prepare` hook is the web's. Every name here installs at load.
 */
function jsPrimitiveFromDescriptor(descriptor: PrimitiveDescriptor, prepare: Primitive['prepare']): Primitive {
  return {
    id: descriptor.id,
    renderer: 'javascript',
    channels: [...descriptor.channels],
    parameters: cloneParameters(descriptor.parameters),
    supportedTimelines: [...descriptor.timelines!],
    supportedActivations: [...descriptor.activations!],
    defaultActivation: 'load',
    perfClass: descriptor.perfClass!,
    reducedMotion: descriptor.reducedMotion!,
    prepare,
  }
}

// --- native-state-driven, CSS transitions only ---

/**
 * Why the native-state trio refuses all three timing tokens rather than gaining a `delay`.
 *
 * This is the `text.ts` "the stylesheet pins it" case, and it is a case to *warn* about rather
 * than to fix. Every rule these five names stand for is written out in `forms.css` with literal
 * times — `transition: translate 180ms ease-out` — because the motion lands on a sibling or a
 * pseudo-element the resolved custom properties cannot reach: a property written inline on the
 * `<input>` does not inherit across `~` to the label or the track, which is the whole reason
 * `prepareSiblingScale` exists for the one value that had to get there.
 *
 * They do have a start moment — `:checked` flips, focus lands — so a delay is not *incoherent*
 * here the way it is for a pin. It is simply not something the shipped rules can honour without
 * copying three more properties onto satellites per instance, for a knob whose most plausible use
 * ("wait 200ms before floating this label") is a worse form than not delaying at all. Saying so is
 * cheap; a `delay:` that parses and does nothing is not.
 */
const FORM_STATE_TIMING = {
  because:
    'forms.css pins its timing literally — the motion lands on a sibling that inline custom ' +
    'properties cannot reach',
}

// Native pseudo-classes drive these and the motion lands on a sibling, not on the control that
// carries the attribute, so base.css's policy layer enforces `reducedMotion: 'disable'` through its
// sibling `transition-duration` rules rather than the `animation-*` ones.
export const NATIVE_STATE_PRIMITIVE: Primitive = jsPrimitiveFromDescriptor(
  NATIVE_STATE_DESCRIPTOR,
  withTimingContract('native-state', FORM_STATE_TIMING, () => inertInstance()),
)

/**
 * A resolved param is only ever written inline onto the element carrying `data-kui-fx` (see
 * `compile.ts`'s `resolveParams`/`applyStylePlan`) — but `toggle-morph`'s `.kui-track` and
 * `radio-fill`'s `.kui-dot` are general siblings of that element, not descendants, so a custom
 * property set there never reaches them: CSS custom properties inherit down the DOM tree, not
 * across `~`. Copying the one resolved value onto the sibling's own inline style is the smallest
 * fix that keeps the rest of the native-state group free of JS.
 */
function prepareSiblingScale(cssProperty: string): (el: Element, params: EffectParams) => Cleanup {
  return (el, params) => {
    const sibling = el.nextElementSibling as HTMLElement | null
    sibling?.style.setProperty(cssProperty, String(params.num('scale', 1)))
    return () => sibling?.style.removeProperty(cssProperty)
  }
}

const siblingScalePrimitive = (descriptor: PrimitiveDescriptor, cssProperty: string): Primitive =>
  jsPrimitiveFromDescriptor(
    descriptor,
    withTimingContract(descriptor.id, FORM_STATE_TIMING, deferPrepare(prepareSiblingScale(cssProperty))),
  )

export const TOGGLE_MORPH_PRIMITIVE: Primitive = siblingScalePrimitive(TOGGLE_MORPH_DESCRIPTOR, '--kui-toggle-scale')

export const RADIO_FILL_PRIMITIVE: Primitive = siblingScalePrimitive(RADIO_FILL_DESCRIPTOR, '--kui-radio-scale')

// --- focus-ring-grow, validate-shake, validate-check: css-keyframes, activation-triggered ---

export const FOCUS_RING_PRIMITIVE: Primitive = { ...primitiveFromDescriptor(FOCUS_RING_DESCRIPTOR), defaultActivation: 'focus/blur' }

export const VALIDATE_SHAKE_PRIMITIVE: Primitive = { ...primitiveFromDescriptor(VALIDATE_SHAKE_DESCRIPTOR), defaultActivation: 'click' }

export const VALIDATE_CHECK_PRIMITIVE: Primitive = { ...primitiveFromDescriptor(VALIDATE_CHECK_DESCRIPTOR), defaultActivation: 'click' }

// --- strength-meter, range-fill: JS reads live input value ---

/**
 * Publish a password's strength level (0-4) as an attribute a sibling meter reads via
 * `[data-kui-strength-level='n'] ~ .meter`.
 *
 * @complexity O(1) per input event, dominated by `computeStrength`.
 * @overallScore 100
 */
function prepareStrengthMeter(el: Element): Cleanup {
  const input = el as HTMLInputElement
  const update = (): void => {
    el.setAttribute('data-kui-strength-level', String(computeStrength(input.value)))
  }
  input.addEventListener('input', update)
  update()
  return () => {
    input.removeEventListener('input', update)
    el.removeAttribute('data-kui-strength-level')
  }
}

/**
 * Publish a range input's fill percentage as `--kui-fill`, so a `background: linear-gradient`
 * declared once in CSS paints the filled portion of the track.
 *
 * @complexity O(1) per input event.
 * @overallScore 100
 */
function prepareRangeFill(el: Element, params: EffectParams, ctx: PrepareContext): Cleanup {
  const input = el as HTMLInputElement
  const update = (): void => {
    ctx.style.set('--kui-fill', rangeFill(Number(input.value), Number(input.min || '0'), Number(input.max || '100')))
  }
  input.addEventListener('input', update)
  update()
  return () => input.removeEventListener('input', update)
}

/*
 * `reducedMotion: 'disable'` is right for the family that publishes a value the browser then
 * transitions: base.css shortens that transition to 1ms, so refusing to activate is a complete
 * treatment — the meter still sits at its correct resting position. It is the wrong answer for a
 * primitive whose output is behaviour (`step-progress`, below), because `disable` is enforced by
 * the animator (`openGate`, `core/animator.ts`), which never calls `activate()`.
 */
export const STRENGTH_METER_PRIMITIVE = jsPrimitiveFromDescriptor(STRENGTH_METER_DESCRIPTOR, deferPrepare(prepareStrengthMeter))

export const RANGE_FILL_PRIMITIVE = jsPrimitiveFromDescriptor(RANGE_FILL_DESCRIPTOR, deferPrepare(prepareRangeFill))

// --- step-progress: click-driven state machine ---

export { nextStep, prevStep, clampStep, countSteps } from '../step-index.js'

function createStepResolver(el: Element, params: EffectParams, ctx: PrepareContext, label: string): () => Element[] {
  const selector = resolveTarget(params.text('target'), ctx, label)
  const scope = scopeParam(params, 'page')
  return () => [...(selector ? queryScoped(el, ctx, selector, scope) : el.children)]
    .filter(node => !node.closest(`[${DECK_CONTROLS_ATTR}]`))
}

function prepareStepProgress(el: Element, params: EffectParams, ctx: PrepareContext): Cleanup {
  const label = 'step-progress'
  const resolveSteps = createStepResolver(el, params, ctx, label)
  const slides = resolveSteps()
  const restoreDrag = suppressSlideImageDrag(slides)
  const stepByInput = (direction: 1 | -1): void => {
    motion.interrupt()
    if (direction > 0) index.next()
    else index.prev()
  }
  const generated = createDeckControls({
    el, params, slides,
    step: stepByInput,
    jump: at => { motion.interrupt(); index.goTo(at) },
  })
  const lightbox = params.is('lightbox')
  /*
   * `autoplay:` and `pause:` are the spatial decks' own (`auto-motion.ts`), not a second timer: the
   * same floor, the same hover / keyboard-focus / offscreen / hidden-tab / reduced-motion pauses,
   * the same `aria-pressed` on the pause control, and the same "a person takes over, then it
   * resumes". Only the step is this deck's. The index is read lazily because the motion is built
   * first — its `pause:` group has to be bound by the index's one delegated listener.
   */
  const { motion, pause, release: releaseMotion } = createDeckMotion({
    el,
    ctx,
    params,
    label,
    generatedPause: generated?.pause,
    settleMs: effectDurationMs(params, 400),
    step: (direction) => (direction > 0 ? index.next() : index.prev()),
  })
  const index = createStepIndex({
    el,
    params,
    ctx,
    resolveSteps,
    controls: pause ? [pause] : [],
    onRender: (at) => generated?.mark(at),
    onInput: () => motion.interrupt(),
    /*
     * With `lightbox:true` a click on a slide opens the viewer, so the container click cannot also
     * advance the deck: one press would both open the gallery and move the slide behind it. The
     * deck still moves on its arrows, dots, swipe and autoplay.
     */
    clickFallback: !lightbox && !generated,
  })
  const releaseViewer = deckLightbox(
    lightbox,
    { host: el, cards: resolveSteps, doc: ctx.doc, reducedMotion: ctx.reducedMotion },
    (message) => ctx.warn(`${label} ${message}`),
  )
  /*
   * A swipe on this deck, or on an element around it, steps it: left/up is next, right/down is
   * previous. Until this line every page mapped the swipe's direction onto the deck in a script of
   * its own. Here rather than in `createStepIndex`, because `slideshow` shares that index
   * and owns its touch handling through its own `swipe:` parameter. See `effects/swipe-event.ts`.
   */
  const releaseSwipe = stepOnSwipe(ctx.doc, el, stepByInput)
  return () => {
    releaseViewer()
    releaseSwipe()
    releaseMotion()
    index.release()
    generated?.release()
    restoreDrag()
  }
}

/**
 * The knobs (`steps`, `target`, the three controls, `peek`/`rest`/`main`, `autoplay`/`pause`/`hover`,
 * `lightbox`, `scope`) are declared once in `shared/forms/descriptors.ts`, with the rationale for
 * each; the `autoplay:`/`pause:`/`hover:` ones are the spatial decks' own (`auto-motion.ts`).
 */
const STEP_PROGRESS_BASE = jsPrimitiveFromDescriptor(STEP_PROGRESS_DESCRIPTOR, deferPrepare(prepareStepProgress))

/**
 * The only member of the family that is not `reducedMotion: 'disable'`, and the difference is the
 * whole widget.
 *
 * Under `disable` the animator never activates the instance, so the deferred setup never runs: no
 * control listeners, no index published, no slide marked. A visitor who asked for reduced motion
 * got a deck whose arrows and dots did nothing at all — not a calmer carousel, a broken one.
 * Reduced motion is a request to suppress animation, never to withdraw function.
 *
 * Nothing is lost by shortening instead, because this primitive animates nothing itself. It writes
 * `data-kui-step` / `--kui-step` on the container and `data-kui-step-state` / `--kui-offset` on the
 * steps; every transition or animation keyed off those belongs to the page or to forms.css, which
 * is exactly the layer base.css's `[data-kui-rm]` block reaches — including, since this changed,
 * the shipped stepper segments' own 200ms fade. The index still moves and the right slide is still
 * marked; the travel between them is what gets taken away.
 */
export const STEP_PROGRESS_PRIMITIVE: Primitive = {
  ...STEP_PROGRESS_BASE,
  reducedMotion: 'shorten' satisfies ReducedMotionPolicy,
}

// --- submit-to-spinner-to-check: three-stage state machine ---

function prepareSubmitFlow(el: Element, params: EffectParams, ctx: PrepareContext): Cleanup {
  const loadMs = params.ms('load', 1200)
  const holdMs = params.ms('hold', 1500)
  let stage: SubmitStage = 'idle'
  let handle: number | undefined

  const render = (): void => el.setAttribute('data-kui-stage', stage)
  const toIdle = (): void => {
    stage = nextSubmitStage(stage)
    render()
  }
  const toDone = (): void => {
    stage = nextSubmitStage(stage)
    render()
    handle = ctx.win.setTimeout(toIdle, holdMs)
  }
  const advance = (): void => {
    if (stage !== 'idle') return
    stage = nextSubmitStage(stage)
    render()
    handle = ctx.win.setTimeout(toDone, loadMs)
  }

  const submit = params.is('start', 'submit')
  const source = submit ? (el as HTMLButtonElement | HTMLInputElement).form : el
  const type = submit ? 'submit' : 'click'
  const start = (event: Event): void => {
    if (!submit || (event as SubmitEvent).submitter === (el as HTMLElement)) advance()
  }
  source?.addEventListener(type, start)
  render()
  return () => {
    source?.removeEventListener(type, start)
    if (handle !== undefined) ctx.win.clearTimeout(handle)
    el.removeAttribute('data-kui-stage')
  }
}

export const SUBMIT_FLOW_PRIMITIVE = jsPrimitiveFromDescriptor(SUBMIT_FLOW_DESCRIPTOR, deferPrepare(prepareSubmitFlow))
