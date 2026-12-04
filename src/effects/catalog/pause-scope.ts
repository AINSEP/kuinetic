import type { PrepareContext } from '../../core/effect-context.js'
import { continuousSetup, deferPrepare } from '../../core/instances.js'
import type { SetupResult } from '../../core/instances.js'
import { createAttributeLedger } from '../../core/owned-styles.js'
import type { AttributeLedger } from '../../core/owned-styles.js'
import type { Registry } from '../../core/registry.js'
import { announcePauseScope, PAUSE_SCOPE_ATTR } from '../../core/pause-scope.js'
import type { Cleanup, EffectParams, Preset, Primitive } from '../../core/types.js'
import { pauseControlState, PAUSE_SCOPE_DESCRIPTOR, PAUSE_SCOPE_PRESET_DESCRIPTORS } from '../../shared/transitions/pause.js'
import { presetFromDescriptor } from './descriptor-bindings.js'
import { bindControl, delegateControls } from '../step-index.js'
import { queryControls, resolveTarget } from '../../core/target.js'
import { withTimingContract } from '../shared.js'
import { captureChildren } from './subtree-capture.js'
import { cloneParameters } from '../../core/descriptor-bindings.js'

function animationsOf(el: Element): Animation[] {
  const getAnimations = (el as Element & { getAnimations?: Element['getAnimations'] }).getAnimations
  return typeof getAnimations === 'function' ? getAnimations.call(el, { subtree: true }) : []
}

/**
 * A script animation: one a page or the library started through `element.animate()`.
 *
 * `CSSAnimation` and `CSSTransition` carry `animationName` / `transitionProperty`; a plain
 * `Animation` carries neither. Duck-typed so it holds across realms and in a DOM with no
 * `CSSAnimation` constructor. Stylesheet motion is frozen by the `[data-kui-paused]` rule in
 * `base.css` instead, because the animator's own gate writes `animation-play-state` inline.
 */
function isScriptAnimation(animation: Animation): boolean {
  return !('animationName' in animation) && !('transitionProperty' in animation)
}

const scriptHolds = new WeakMap<Animation, number>()

function holdScripts(el: Element, doc: Document, held: Set<Animation>): void {
  for (const animation of animationsOf(el)) {
    // Scroll- and view-timeline animations follow scroll position, not the document clock.
    if (animation.timeline !== doc.timeline || !isScriptAnimation(animation)) continue
    const count = scriptHolds.get(animation) ?? 0
    if (!count && animation.playState !== 'running') continue
    if (!count) animation.pause()
    scriptHolds.set(animation, count + 1)
    held.add(animation)
  }
}

function releaseScripts(held: Set<Animation>): void {
  for (const animation of held) {
    const count = scriptHolds.get(animation)!
    if (count > 1) { scriptHolds.set(animation, count - 1); continue }
    scriptHolds.delete(animation)
    // Playing an animation that finished or was cancelled meanwhile would restart it.
    if (animation.playState === 'paused') animation.play()
  }
  held.clear()
}

function preparePauseScope(el: Element, params: EffectParams, ctx: PrepareContext): SetupResult {
  const doc = ctx.doc
  const attrs = createAttributeLedger(el)
  const controls = new Map<Element, { attrs: AttributeLedger; restore: Cleanup }>()
  const held = new Set<Animation>()
  const selector = resolveTarget(params.text('pause'), ctx, 'pause-scope pause')
  let paused = params.is('paused', 'true')

  const reflectControls = (): void => {
    if (!selector) return
    for (const node of queryControls(el, ctx, selector)) {
      const control = controls.get(node) ?? { attrs: createAttributeLedger(node), restore: captureChildren(node) }
      controls.set(node, control)
      const state = pauseControlState(paused)
      control.attrs.set('aria-pressed', state.pressed)
      control.attrs.set('aria-label', state.label)
      node.textContent = state.text
    }
  }
  const apply = (): void => {
    if (paused) {
      attrs.set(PAUSE_SCOPE_ATTR, '')
      holdScripts(el, doc, held)
    } else {
      attrs.remove(PAUSE_SCOPE_ATTR)
      releaseScripts(held)
    }
    reflectControls()
    announcePauseScope(doc, el)
  }

  const group = selector ? bindControl({ el, ctx, params, label: 'pause-scope' }, 'pause', () => {
    paused = !paused
    apply()
  }) : null
  const unbind = delegateControls({ el, ctx, groups: group ? [group] : [] })
  if (paused) apply()
  else reflectControls()

  return continuousSetup(() => {
    unbind()
    const wasPaused = paused
    paused = false
    releaseScripts(held)
    attrs.restore()
    for (const control of controls.values()) {
      control.attrs.restore()
      control.restore()
    }
    if (wasPaused) announcePauseScope(doc, el)
  })
}

/**
 * Pauses everything under a container from the author's own button.
 *
 * Writes `data-kui-paused` on the host (the stylesheet freezes every CSS animation beneath it and
 * every scheduler reads it through `isPausedByScope`), holds the subtree's script animations,
 * mirrors `aria-pressed` onto each `pause:` control, and announces each change so schedulers
 * re-evaluate. It is a control, so it keeps working under reduced motion.
 */
export const PAUSE_SCOPE_PRIMITIVE: Primitive = {
  id: PAUSE_SCOPE_DESCRIPTOR.id,
  renderer: 'javascript',
  channels: [...PAUSE_SCOPE_DESCRIPTOR.channels],
  parameters: cloneParameters(PAUSE_SCOPE_DESCRIPTOR.parameters),
  supportedTimelines: [...PAUSE_SCOPE_DESCRIPTOR.timelines!],
  supportedActivations: [...PAUSE_SCOPE_DESCRIPTOR.activations!],
  defaultActivation: 'load',
  perfClass: PAUSE_SCOPE_DESCRIPTOR.perfClass!,
  reducedMotion: PAUSE_SCOPE_DESCRIPTOR.reducedMotion!,
  prepare: withTimingContract(
    'pause-scope',
    { because: 'it is a control that holds other motion rather than defining an animation' },
    deferPrepare(preparePauseScope),
  ),
}

export const PAUSE_SCOPE_PRESETS: Preset[] = PAUSE_SCOPE_PRESET_DESCRIPTORS.map(presetFromDescriptor)

/**
 * Register the section-wide pause control.
 *
 * @param registry - Registry to populate.
 * @returns The same registry, for chaining.
 * @complexity O(1) time and space.
 */
export function registerPauseScope(registry: Registry): Registry {
  return registry.registerPrimitives([PAUSE_SCOPE_PRIMITIVE]).registerPresets(PAUSE_SCOPE_PRESETS)
}
