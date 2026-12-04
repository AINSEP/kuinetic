import type {
  Cleanup,
  EffectInstance,
  EffectParams,
  Preset,
  PrepareContext,
  Primitive,
} from '../../core/types.js'
import { deferPrepare } from '../../core/instances.js'
import type { Registry } from '../../core/registry.js'
import { ALL_TIMING_TOKENS, mirrorTimingToCss } from '../shared.js'
import {
  BAR_DESCRIPTOR,
  CARD_TOGGLE_DESCRIPTOR,
  FLIP_FACE_DESCRIPTOR,
  flipTriggerEvents,
  nextFlipState,
  PAGE_REVEAL_DESCRIPTOR,
  THREE_D_PRESET_DESCRIPTORS,
  WIPE_DESCRIPTOR,
} from '../../shared/geometry/three-d/scenes.js'
import { presetFromDescriptor, primitiveFromDescriptor } from '../catalog/descriptor-bindings.js'
import { supportsFineHover } from '../catalog/interaction-shared.js'
import { prepareFlipParts } from './flip-parts.js'
import type { FlipParts } from './flip-parts.js'
import { cubeVariant } from './cube.js'
import { cloneParameters } from '../../core/descriptor-bindings.js'

/**
 * 3D, perspective, and page-transition effects — all CSS-rendered.
 *
 * Nothing here needs JavaScript: the browser interpolates `rotate`, `clip-path`, and `opacity`
 * natively, so these cost a keyframe block and a registry row each. That ratio is the whole
 * architecture, and it is why tripling the catalog does not triple the payload.
 */

/**
 * Wire a hover trigger onto a flip card, for the `trigger:` values that need one.
 *
 * `click` needs nothing here — the control is already wired by the author or `prepareFlipParts`.
 * The two latching modes do not listen for `pointerleave`: they stay where you left them.
 *
 * No-ops without fine hover. On a touch screen `pointerenter` fires from a tap, so a hover-flipped
 * card would flip on the same tap that was trying to press something inside it — the control stays
 * clickable, which is the accessible path on those devices anyway.
 *
 * Runs deferred with the same face state the prepare-time click path uses.
 *
 * @complexity O(1) time and space; one listener.
 * @overallScore 100
 */
function prepareCardToggle(el: Element, params: EffectParams, ctx: PrepareContext, parts: FlipParts): Cleanup {
  // Before any trigger branch, and before the bail-outs below: three-d.css reads
  // `--kui-card-toggle-duration`/`-delay`/`-ease`, and only the `key:value` spelling of those
  // reaches it on its own (`declarations.ts`'s `pushTrack` writes the positional tokens for `css-keyframes`
  // primitives and no others). So `flip-card 900ms` used to turn at the 700ms default while
  // `flip-card duration:900ms` worked. A `trigger:click` card has no listeners to wire and still
  // needs this, which is why it is not inside the hover branch.
  mirrorTimingToCss('card-toggle', ALL_TIMING_TOKENS, params, ctx)

  const trigger = params.text('trigger', 'click')
  const events = flipTriggerEvents(trigger)
  if (!events.enter) return () => {}
  if (!supportsFineHover(ctx.win)) return () => {}

  // `hover-toggle` alternates on each entry; `hover` and `hover-latch` both just turn it on,
  // and differ only in whether anything ever turns it back off (see `onLeave`).
  const onEnter = (): void => parts.setFace(nextFlipState(trigger, parts.isFlipped(), 'enter')!)
  const onLeave = (): void => parts.setFace(nextFlipState(trigger, parts.isFlipped(), 'leave')!)

  el.addEventListener('pointerenter', onEnter, { passive: true })
  if (events.leave) el.addEventListener('pointerleave', onLeave, { passive: true })

  return () => {
    el.removeEventListener('pointerenter', onEnter)
    el.removeEventListener('pointerleave', onLeave)
  }
}

/**
 * Prepare-time entry point for `card-toggle`: stamp/inject the card's structural parts
 * immediately, then defer the trigger wiring itself to activation exactly as before.
 *
 * The parts call moved here from inside {@link prepareCardToggle} (target:-everywhere reconcile
 * R-7) because that function runs wrapped in `deferPrepare`, which never calls it at all until
 * `activate()` does — and `activate()` is exactly what `trigger:click` bails out of reaching
 * (nothing to wire) and what the animator never calls for a `reducedMotion: 'disable'` primitive
 * once `prefers-reduced-motion` is on. Either way, a class-free card got no faces and no control:
 * invisible under reduced motion, silently unflippable on the default `trigger:click`. `prepare()`
 * itself has no such gate — it runs once per install regardless of trigger or motion preference —
 * so resolving the parts here reaches every card the primitive installs on.
 *
 * The parts' own cleanup rides `ctx.signal` rather than the returned `EffectInstance`'s teardown:
 * the two fire together (the animator aborts `ctx.signal` at the same release that would call
 * `destroy()`), and `ctx.signal` is available immediately, before the deferred instance — or
 * whether it ever activates at all — is any part of the question.
 *
 * @complexity O(1) time and space beyond {@link prepareFlipParts}'s own cost.
 * @overallScore 100
 */
function prepareCard(el: Element, params: EffectParams, ctx: PrepareContext): EffectInstance {
  const parts = prepareFlipParts(el, params, ctx)
  ctx.signal.addEventListener('abort', parts.cleanup, { once: true })
  return deferPrepare(prepareCardToggle)(el, params, ctx, parts)
}

/**
 * A two-sided card that stays on whichever face you turned it to.
 *
 * Not the same thing as `card-flip-y`, despite the names living in the same section. That is an
 * *entrance*: one keyframe, half a turn, played once, with nothing on the other side. This is a
 * component with a front and a back and a state in between, which a keyframe cannot express —
 * a one-shot animation has no way to come back.
 *
 * So it works the way `forms.css`'s native-state family and the section E icon toggles work: the
 * whole effect is a CSS transition keyed off an attribute the author already maintains. Here that
 * is `aria-pressed` on the control *inside* the card, reached with `:has()`, which means the
 * accessibility state and the visual state cannot drift apart — there is only one of them.
 *
 * `trigger:` is the one thing JS does here, and only because a hover that *latches* cannot be
 * expressed in CSS at all: `:hover` is true exactly while the pointer is inside, so it can style
 * `hover`, but the moment a card is meant to stay turned after the pointer leaves, the state has
 * to outlive the selector that set it. All three hover modes still write the same `aria-pressed`
 * the click path writes, so there remains exactly one source of truth.
 */
const CARD_TOGGLE_PRIMITIVE: Primitive = {
  id: CARD_TOGGLE_DESCRIPTOR.id,
  renderer: 'javascript',
  channels: [...CARD_TOGGLE_DESCRIPTOR.channels],
  parameters: cloneParameters(CARD_TOGGLE_DESCRIPTOR.parameters),
  supportedTimelines: [...CARD_TOGGLE_DESCRIPTOR.timelines!],
  supportedActivations: [...CARD_TOGGLE_DESCRIPTOR.activations!],
  defaultActivation: 'load',
  perfClass: CARD_TOGGLE_DESCRIPTOR.perfClass!,
  reducedMotion: CARD_TOGGLE_DESCRIPTOR.reducedMotion!,
  prepare: prepareCard,
}

export const THREE_D_PRIMITIVES: Primitive[] = [
  { ...primitiveFromDescriptor(FLIP_FACE_DESCRIPTOR), variantFor: cubeVariant },
  primitiveFromDescriptor(PAGE_REVEAL_DESCRIPTOR),
  primitiveFromDescriptor(WIPE_DESCRIPTOR),
  primitiveFromDescriptor(BAR_DESCRIPTOR),
  CARD_TOGGLE_PRIMITIVE,
]

/**
 * `card-flip-*` are deliberately not cloaked (their keyframes are `to`-only, so the paused box is
 * the ordinary card); `fold-panel` and `loading-bar` start collapsed and are. `flip-card` has no
 * keyframes: its motion is a CSS transition in three-d.css keyed off the control's aria-pressed.
 * `requiresOwnSubtree` and `establishes3d` come from `three-d.css`'s `:has(> :nth-child(2))`
 * branches and `test/target-establishes3d.test.ts`.
 */
export const THREE_D_PRESETS: Preset[] = THREE_D_PRESET_DESCRIPTORS.map((descriptor) => {
  const { name, phase, ...row } = presetFromDescriptor(descriptor)
  // `phase` sits right after `name` in a registry row, which the compile fingerprint reads in order.
  return {
    name,
    ...(phase ? { phase } : {}),
    ...row,
    ...(descriptor.requiresOwnSubtree ? { requiresOwnSubtree: true } : {}),
    ...(descriptor.establishes3d ? { establishes3d: true } : {}),
  }
})

/**
 * Register the 3D and page-transition catalog.
 *
 * @param registry - Registry to populate.
 * @returns The same registry, for chaining.
 * @complexity O(n) time in the number of primitives and presets.
 * @overallScore 100
 */
export function registerThreeD(registry: Registry): Registry {
  return registry.registerPrimitives(THREE_D_PRIMITIVES).registerPresets(THREE_D_PRESETS)
}
