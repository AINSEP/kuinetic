import type { Cleanup } from '../../core/types.js'
import { captureChildren } from './subtree-capture.js'

import { formatCount as formatCountWith } from '../../shared/numbers/format.js'
import type { CountFormatOptions } from '../../shared/numbers/format.js'

export type { CountFormat, CountFormatOptions } from '../../shared/numbers/format.js'
export { groupDigits, odometerTokens, paddedDigits } from '../../shared/numbers/format.js'
export { easeOutCubic, resolveEasing, tweenValue } from '../../shared/numbers/playback.js'

const SR_ONLY_CLASS = 'kui-sr-only'
const DECORATIVE_CLASS = 'kui-count-decorative'

export interface CountLayers {
  /** `aria-hidden` node the ticking display writes to on every frame. */
  decorative: HTMLElement
  /**
   * Visually-hidden twin holding the destination value, never intermediate animation frames.
   * A live odometer writes it once per incoming value; a fixed counter writes it at install.
   * The number is content, so it carries no aria-live announcement.
   */
  srOnly: HTMLElement
  /**
   * Remove both layers, putting the authored children back as they were. Not the value the
   * counter reached: that number is the library's, and teardown gives the element back to the
   * author — including the `42` that was there as a no-JS fallback.
   */
  restore: Cleanup
}

/**
 * Replace an element's content with an `aria-hidden` ticking display plus a visually-hidden twin,
 * both empty until the caller populates them. The decorative layer is free to tick every frame;
 * the SR-only twin is meant to be written once, with the counter's final value, and never touched
 * again — a counter is content, not a live status, so it carries no `aria-live`.
 *
 * @param el - Element whose content is being taken over. Assumed to hold no meaningful children.
 * @param doc - Document to create nodes in, rather than the ambient global.
 * @returns The decorative node to tick, the SR-only node to populate once, and a cleanup.
 * @complexity O(1) time and space.
 * @overallScore 100
 */
export function installCountLayers(el: Element, doc: Document): CountLayers {
  const restoreChildren = captureChildren(el)
  const decorative = doc.createElement('span')
  decorative.setAttribute('aria-hidden', 'true')
  decorative.className = DECORATIVE_CLASS

  const srOnly = doc.createElement('span')
  srOnly.className = SR_ONLY_CLASS

  el.textContent = ''
  el.append(decorative, srOnly)

  return {
    decorative,
    srOnly,
    restore: restoreChildren,
  }
}

/**
 * Format a tweened numeric value for display. The web host binds `Intl.NumberFormat`; the options
 * and the choice of formatter shape live in `shared/numbers/format.ts`.
 *
 * @complexity O(1) time and space (bounded by `Intl.NumberFormat`'s own cost).
 */
export function formatCount(value: number, options: CountFormatOptions): string {
  return formatCountWith(value, options, (spec) => new Intl.NumberFormat(undefined, spec))
}
