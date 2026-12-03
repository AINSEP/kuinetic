import type { Preset, Primitive } from '../../core/types.js'
import type { Registry } from '../../core/registry.js'
import { FORMS_PRESET_DESCRIPTORS } from '../../shared/forms/descriptors.js'
import { presetFromDescriptor } from '../catalog/descriptor-bindings.js'
import {
  FOCUS_RING_PRIMITIVE,
  NATIVE_STATE_PRIMITIVE,
  RADIO_FILL_PRIMITIVE,
  RANGE_FILL_PRIMITIVE,
  STEP_PROGRESS_PRIMITIVE,
  STRENGTH_METER_PRIMITIVE,
  SUBMIT_FLOW_PRIMITIVE,
  TOGGLE_MORPH_PRIMITIVE,
  VALIDATE_CHECK_PRIMITIVE,
  VALIDATE_SHAKE_PRIMITIVE,
} from './primitives.js'

export * from './primitives.js'

export const FORMS_PRIMITIVES: Primitive[] = [
  NATIVE_STATE_PRIMITIVE,
  FOCUS_RING_PRIMITIVE,
  VALIDATE_SHAKE_PRIMITIVE,
  VALIDATE_CHECK_PRIMITIVE,
  STRENGTH_METER_PRIMITIVE,
  TOGGLE_MORPH_PRIMITIVE,
  RADIO_FILL_PRIMITIVE,
  RANGE_FILL_PRIMITIVE,
  STEP_PROGRESS_PRIMITIVE,
  SUBMIT_FLOW_PRIMITIVE,
]

// `requiresOwnSubtree: true` on eight of these twelve — every one of `forms.css`'s 44 reaching
// selectors, per the plan's own count, sits behind one of these names. Each keys on a sibling
// `<label>`/`<input>` or a `.kui-*` child the CSS assumes exists beside or under the fx element;
// `target:` relocating just the fx stamp would compile those rules to silence. `focus-ring-grow`,
// `validate-shake`, `validate-check` and `range-fill` are not on the list — their CSS only ever
// touches the fx element's own box.
//
// Phase (see `EffectPhase`, `core/channels.ts`): nine of these twelve hold their channels only
// while a native control state is true, which is `state` — the textbook case the value exists for.
// Nine, not the seven whose primitive is literally named `native-state`, because the fact is "held
// by a condition the visitor drives, changing only when they act again," and `strength-meter`/
// `range-fill`/`submit-to-spinner-to-check`/`step-progress`/`carousel` fit that exactly even though
// their condition is JS-published (an attribute or stage) rather than a browser pseudo-class:
// - `label-float`, `input-underline-grow`, `checkbox-draw`, `radio-fill`, `toggle-morph` transition
//   between two normal declarations scoped to `:focus`/`:checked`/`:not(:placeholder-shown)`
//   (forms.css) — released the instant the visitor blurs/unchecks, same shape as `lift`.
// - `strength-meter` re-derives `data-kui-strength-level` on every `input` event and forms.css
//   transitions opacity/background off it — the attribute is the condition, typed keystrokes are
//   what changes it.
// - `range-fill` republishes `--kui-fill` on every `input` event the same way; the gradient is
//   `background`, held at whatever the slider currently reads.
// - `submit-to-spinner-to-check`/`step-progress`/`carousel` swap children via `data-kui-stage`/
//   `data-kui-step(-state)`, held at the current stage/index until the next click moves it — the
//   same "rests at a value until changed again" shape `gestures/index.ts` established for
//   `draggable`'s rest position, just driven by a click-state-machine instead of a spring.
//
// `focus-ring-grow` and `validate-check` are deliberately **not** `entrance` despite looking like
// one (a CSS-keyframes draw from a start to an end): both keyframe blocks close with an explicit
// `to` (`box-shadow` at full ring width; `stroke-dashoffset: 0`, forms.css), so — per `EffectPhase`'s
// own doc and `compile.ts`'s `phaseOf` — they pin the channel via `animation-fill-mode: both`
// instead of releasing it, and neither is authored with an un-fire (no `focus/blur` pairing, no
// second click). `test/composition-phase.test.ts` asserts, catalog-wide, that every `phase:
// 'entrance'` preset's keyframe block has no closing step — declaring either of these `entrance`
// would fail that invariant, correctly, since it would silently clobber a composed hover rather
// than the loud drop an unphased claim still produces today. `validate-shake` is the same shape one
// level plainer: its keyframe returns `translate` to identity and holds it there, a transient pulse
// with no persisted value at all — the architecture notes name `shake` and `focus-ring` by name as
// feedback primitives that "match none of the four phases," and that holds at preset granularity
// too. All three are left unphased on purpose; this is not an oversight.
/** Names whose stylesheet rules reach siblings or children, so `target:` must not relocate them. */
const OWN_SUBTREE: ReadonlySet<string> = new Set([
  'label-float',
  'input-underline-grow',
  'strength-meter',
  'toggle-morph',
  'checkbox-draw',
  'radio-fill',
  'submit-to-spinner-to-check',
  'step-progress',
])

/*
 * `carousel` is `step-progress` under a second name with `scope:self` (see `shared/forms/descriptors.ts`),
 * and it is the one name here with no `requiresOwnSubtree`: that flag means "this name's shipped CSS
 * reaches past the element", and `forms.css` keys its stepper rules on the *name* `step-progress`.
 * Under `carousel` the library ships no CSS at all; the page styles its own slides off
 * `data-kui-step-state`. Carrying the flag would silently refuse a `target:` that works fine.
 */
export const FORMS_PRESETS: Preset[] = FORMS_PRESET_DESCRIPTORS.map((descriptor) => {
  // `requiresOwnSubtree` between the descriptor's own fields and `phase`: the compile fingerprint
  // serialises the row, so the order the hand-written rows used is part of what must not change.
  const { phase, ...row } = presetFromDescriptor(descriptor)
  return { ...row, ...(OWN_SUBTREE.has(descriptor.name) ? { requiresOwnSubtree: true } : {}), ...(phase ? { phase } : {}) }
})

/**
 * Register the forms catalog.
 *
 * @param registry - Registry to populate.
 * @returns The same registry, for chaining.
 * @complexity O(n) time in the number of primitives and presets.
 * @overallScore 100
 */
export function registerForms(registry: Registry): Registry {
  return registry.registerPrimitives(FORMS_PRIMITIVES).registerPresets(FORMS_PRESETS)
}
