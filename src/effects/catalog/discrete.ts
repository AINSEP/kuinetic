import type { Preset, Primitive, Renderer } from '../../core/types.js'
import type { Registry } from '../../core/registry.js'
import {
  DISCRETE_PRESET_DESCRIPTORS,
  DISCRETE_PRIMITIVE_DESCRIPTORS,
  DISCRETE_PROPERTIES,
  DISCRETE_VISIBLE_PROPERTIES,
  discreteClipFor,
} from '../../shared/motion/discrete.js'
import type { PrimitiveDescriptor } from '../../shared/motion/descriptors.js'
import { ALL_TIMING_TOKENS, stylesheetTimingPrepare } from '../shared.js'
import { presetFromDescriptor } from './descriptor-bindings.js'
import { cloneParameters } from '../../core/descriptor-bindings.js'

/**
 * `@starting-style` discrete-open family (catalog section J).
 *
 * Six names that animate an element *into and out of the DOM* — `display: none`, a closed
 * `<dialog>`, or a non-open popover — which nothing else in the catalog can do. Every CSS-rendered
 * entrance in `core.ts` needs the element already laid out and visible-but-hidden (opacity 0,
 * scaled down, ...) for `on:enter`'s IntersectionObserver to ever measure it; an element that is
 * actually removed from layout never intersects and the animation is stranded
 * (`docs/implementation-outline-gsap-remainder.md`'s six-preset trap). `@starting-style` plus
 * `transition-behavior: allow-discrete` sidesteps the observer entirely: the transition fires the
 * instant the browser resolves the element's style, and `allow-discrete` keeps `display`/`overlay`
 * in the transitioned property list so the element stays rendered until the transition finishes.
 *
 * Same shape as `interaction.ts`'s hover family and for the same reason: this is a static
 * stylesheet transition, not a compiled `animation-*` track, so a near-no-op JS primitive exists
 * purely to parse the name, channel-conflict it, and mirror positional timing onto the namespaced
 * `--kui-<id>-duration/-delay/-ease` properties the stylesheet reads (`stylesheetTimingPrepare`,
 * see `effects/shared.ts`). `pushTrack` only runs for `css-keyframes` primitives
 * (`core/compile.ts`), so this renderer choice is what keeps these six from emitting any
 * `animation-*` declaration at all.
 *
 * **Cannot be deferred to an activation.** There is no `transition-play-state` to hold a
 * `@starting-style` transition paused behind `on:enter`/`on:click` the way `style-plan.ts` holds
 * every `css-keyframes` entrance behind `animation-play-state: paused`. So every primitive here
 * declares `supportedActivations: ['manual']` and `defaultActivation: 'manual'` — an author who
 * writes `on:enter` anyway gets a named warning (`animator.ts`'s `resolveActivation` ->
 * `activation.ts`'s `warnAboutActivation`) instead of a silent no-op, and the transition still
 * fires on its own the moment the element's `display`/`[data-open]`/`:popover-open`/`[open]` state
 * changes — "never a silent no-op" is the rule the rest of the grammar keeps
 * (`breakpoints.ts`'s gate rejection, `parse.ts`'s unknown-parameter warning).
 *
 * **No cloak needed.** `Preset.cloak` exists because a JS-installed from-state paints at the rest
 * state for one frame before `start()` runs. These declare their from-state in CSS
 * (`@starting-style`), so there is nothing for the runtime to install and nothing to flash.
 *
 * Channels: the visible properties (`opacity`/`scale`/`translate`) exactly as the rest of the
 * catalog, plus a new `discrete` channel for `display`/`overlay` — nothing else in the catalog
 * writes either property, and `channels.ts`'s `discrete` entry (`test/support/channel-properties.ts`)
 * is what keeps `Preset.transitions` declaring them from tripping the "transitions a property
 * outside its own channels" self-consistency check (`css-composition-invariants.test.ts`).
 *
 * `discrete.css` supplies the three rules per name: the open/rest state (plus the compiled
 * `--kui-transition` merge and `transition-behavior: allow-discrete`, a longhand the shared
 * `transition:` shorthand rule in `base.css` cannot see because it has lower specificity — see that
 * rule's own comment), the `@starting-style` from-state, and the closed state
 * (`:not(:popover-open):not([open]):not([data-open])`, deliberately unguarded — see that file's
 * header for why the closed rule must never sit behind `@supports`).
 */

/** Every primitive here honours all three timing tokens, so this reason is never actually shown. */
const PINNED_REASON = 'discrete.css pins that value on this effect'

/**
 * One `every:` step of the `*-open` family: flip the host between open and closed through whatever
 * mechanism it already has, so the `@starting-style` transition runs. `[popover]` toggles the
 * popover; `<dialog>` shows or closes (modeless `show`, never `showModal`, so a loop does not trap
 * focus); `<details>` toggles `open`; anything else toggles `data-open`. Not undone by `reset()`.
 */
function cycleDialog(dialog: HTMLDialogElement): void {
  const open = dialog.hasAttribute('open')
  const native = open ? dialog.close : dialog.show
  if (typeof native === 'function') native.call(dialog)
  else dialog.toggleAttribute('open')
}

export function cycleOpen(el: Element): void {
  if (el.hasAttribute('popover') && typeof (el as HTMLElement).togglePopover === 'function') {
    ;(el as HTMLElement).togglePopover()
  } else if (el.localName === 'dialog') cycleDialog(el as HTMLDialogElement)
  else el.toggleAttribute(el.localName === 'details' ? 'open' : 'data-open')
}

function discretePrimitive(descriptor: PrimitiveDescriptor): Primitive {
  const { id } = descriptor
  return {
    id,
    renderer: 'javascript' as Renderer,
    channels: [...descriptor.channels],
    parameters: cloneParameters(descriptor.parameters),
    supportedTimelines: [...descriptor.timelines!],
    supportedActivations: [...descriptor.activations!],
    defaultActivation: 'manual',
    perfClass: descriptor.perfClass!,
    // Not 'disable': an open/close transition on a menu or panel is a brief, functional state
    // change, not a vestibular trigger the way parallax or an infinite ambient loop is — same
    // reasoning `hoverPrimitive` gives interaction.ts's family.
    reducedMotion: descriptor.reducedMotion!,
    cycle: cycleOpen,
    prepare: stylesheetTimingPrepare(id, { honours: ALL_TIMING_TOKENS, because: PINNED_REASON }),
  }
}

/**
 * `fade-open` is the one member with a variant: `shape:circle` or `shape:inset` opens along a
 * clip-path as well as fading, the two ends of which the shared descriptor decides.
 */
const FADE_OPEN_VARIANT: Pick<Primitive, 'variantFor'> = {
  variantFor(spec) {
    const clip = discreteClipFor(spec.params.shape)
    if (!clip) return {}
    const { start, end } = clip
    return {
      channels: ['clip'],
      transitions: [{ property: 'clip-path' }],
      params: { ...spec.params, 'clip-start': start, 'clip-end': end },
      schema: {
        'clip-start': { type: 'keyword', default: start, keywords: [start], cssProperty: '--kui-open-clip-start' },
        'clip-end': { type: 'keyword', default: end, keywords: [end], cssProperty: '--kui-open-clip-end' },
      },
    }
  },
}

export const DISCRETE_PRIMITIVES: Primitive[] = DISCRETE_PRIMITIVE_DESCRIPTORS.map((descriptor) => {
  const primitive = discretePrimitive(descriptor)
  return descriptor.id === 'fade-open' ? { ...primitive, ...FADE_OPEN_VARIANT } : primitive
})

export const DISCRETE_PRESETS: Preset[] = DISCRETE_PRESET_DESCRIPTORS.map((descriptor) => ({
  ...presetFromDescriptor(descriptor),
  transitions: [...DISCRETE_VISIBLE_PROPERTIES[descriptor.name]!, ...DISCRETE_PROPERTIES].map((property) => ({ property })),
}))

/**
 * Register the `@starting-style` discrete-open catalog (section J).
 *
 * @param registry - Registry to populate.
 * @returns The same registry, for chaining.
 * @complexity O(n) time in registered primitives and presets.
 * @overallScore 100
 */
export function registerDiscrete(registry: Registry): Registry {
  return registry.registerPrimitives(DISCRETE_PRIMITIVES).registerPresets(DISCRETE_PRESETS)
}
