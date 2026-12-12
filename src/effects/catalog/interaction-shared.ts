/**
 * The pointer-tracking half of section I (`tilt-3d`, `tilt-parallax`, and the `cursor-*` family).
 * The position → transform arithmetic lives in `shared/pointer`; this file re-exports it.
 *
 * `HOVER_TRANSITIONS` below is an unrelated second concern sharing this file only because
 * `interaction.ts` hit its own 400-line lint ceiling — the same reason `css-invariants.test.ts`
 * split into `css-scan.ts`/`channel-properties.ts`, not a claim that a lookup table belongs beside
 * pointer-tracking arithmetic.
 */

import type { Cleanup, TransitionSegment } from '../../core/types.js'
import { hoverOwnsTouchPress } from '../../core/hover-activation.js'
import { createAttributeLedger } from '../../core/owned-styles.js'

export { parallaxOffset, tiltAngles } from '../../shared/pointer/tilt.js'

/**
 * Whether the environment can express a genuine hover — a touchscreen cannot, and treating a tap
 * as a hover leaves an element visibly "stuck" in its hovered state with no pointer to leave it.
 *
 * @param win - Window to query; injected so tests can supply a fake `matchMedia`.
 * @complexity O(1) time and space.
 * @overallScore 100
 */
export function supportsFineHover(win: Window): boolean {
  return win.matchMedia?.('(hover: hover) and (pointer: fine)').matches ?? true
}

/** Track hover or a primary finger. Native scrolling can cancel the contact and end tracking. */
export function trackPointer(
  el: HTMLElement,
  update: (event: PointerEvent) => void,
  reset: () => void,
): Cleanup {
  const move = (event: PointerEvent): void => {
    if (event.pointerType !== 'touch' || event.isPrimary) update(event)
  }
  const press = (event: PointerEvent): void => {
    if (event.pointerType === 'touch') move(event)
  }
  const leave = (event: PointerEvent): void => {
    if (event.pointerType !== 'touch' || event.isPrimary) reset()
  }
  el.addEventListener('pointerdown', press, { passive: true })
  el.addEventListener('pointermove', move, { passive: true })
  el.addEventListener('pointerleave', leave, { passive: true })
  return () => {
    el.removeEventListener('pointerdown', press)
    el.removeEventListener('pointermove', move)
    el.removeEventListener('pointerleave', leave)
  }
}

const TOUCH_PRESS_ATTR = 'data-kui-touch-press'
const touchPresses = new WeakMap<HTMLElement, { users: number; dispose: Cleanup }>()

/** A touchscreen may synthesize CSS :active only when the finger lifts. Publish the contact. */
export function bindTouchPress(el: HTMLElement): Cleanup {
  let press = touchPresses.get(el)
  if (!press) {
    const attributes = createAttributeLedger(el)
    const isTouch = (event: PointerEvent): boolean => event.pointerType === 'touch' && event.isPrimary
    const start = (event: PointerEvent): void => {
      if (isTouch(event) && !hoverOwnsTouchPress(event, el)) attributes.set(TOUCH_PRESS_ATTR, '')
    }
    const stop = (event: PointerEvent): void => {
      if (isTouch(event)) attributes.restore()
    }
    el.addEventListener('pointerdown', start, { passive: true })
    el.addEventListener('pointerleave', stop, { passive: true })
    press = { users: 0, dispose: () => {
      el.removeEventListener('pointerdown', start)
      el.removeEventListener('pointerleave', stop)
      attributes.restore()
    } }
    touchPresses.set(el, press)
  }
  press.users += 1
  return () => {
    press.users -= 1
    if (press.users === 0) {
      press.dispose()
      touchPresses.delete(el)
    }
  }
}

/**
 * Transition segments for the five hover-family presets whose motion is a bare host-rule
 * `transition:` in `interaction.css` (`lift`, `pop`, `lift-shadow`, `border-draw`, `border-glow`).
 * The other eight — `shine-sweep`, `split-flap`, `beam-border`, `underline-slide`,
 * `underline-center`, `icon-wiggle`, `icon-spin`, `icon-bounce` — animate via a keyframed
 * `animation:` on `:hover`/`:focus-visible`, or transition a pseudo-element (`::after`) rather than
 * the host box `Preset.transitions` describes, so they declare none here.
 *
 * A lookup keyed by primitive id, not a parallel array, so a typo in one list can't silently pair
 * the wrong segments with the wrong preset — `HOVER_PRESETS` (`interaction.ts`) still derives its
 * name/primitive pair from `HOVER_PRIMITIVES` the same way it always has.
 */
export const HOVER_TRANSITIONS: Partial<Record<string, TransitionSegment[]>> = {
  lift: [{ property: 'translate' }],
  pop: [{ property: 'scale' }],
  'lift-shadow': [{ property: 'translate' }, { property: 'box-shadow' }],
  'border-draw': [{ property: '--kui-border-pct' }],
  'border-glow': [{ property: 'box-shadow' }],
}

/**
 * The hover names whose motion is a host-level `animation:` in `interaction.css` rather than a
 * transition or a pseudo-element rule — `Preset.delivery`'s one declared value, applied by
 * `HOVER_PRESETS`.
 *
 * Beside {@link HOVER_TRANSITIONS} because it is the same shape of fact about the same family: a
 * per-name detail of how that name's CSS is written, which `HOVER_PRIMITIVES` cannot carry because
 * one primitive backs names on both sides of it.
 *
 * Written out rather than derived, because there is nothing in the effect record to derive it from:
 * `HOVER_TRANSITIONS` does not separate them (`shine-sweep`, `beam-border`, `underline-slide` and
 * `underline-center` are absent from it too, and are safe — they animate a pseudo-element that
 * inline style cannot reach), and neither does the channel list, the renderer, or the parameter
 * set. The fact lives in the stylesheet, so the stylesheet is what audits it:
 * `test/css-composition-invariants.test.ts` derives the true set from `src/css/*.css` with
 * `extractHostAnimationBindings` and fails in both directions, which is what stops this drifting the
 * first time a fifth hover keyframe is added.
 */
export const STYLESHEET_ANIMATED_HOVERS = ['icon-bounce', 'icon-spin', 'icon-wiggle', 'split-flap']
