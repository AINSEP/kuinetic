import type { ParameterSchema } from '../types.js'
import type { PresetDescriptor, PrimitiveDescriptor } from '../motion/descriptors.js'
import { LAYOUT_TIMING_PARAMETERS } from './flip.js'

/**
 * Where a sliding indicator lands, on numbers a host measured: the followed target's left and
 * width, and the indicator's own untransformed layout slot.
 */

/**
 * The left edge of the indicator's untransformed layout slot. With an offset parent it is that
 * parent's box plus its border plus the indicator's own offset, none of which a transform moves;
 * without one, the live left minus the shift this effect itself applied.
 *
 * Never the live rect alone: it includes the in-flight FLIP, so a second move during a slide would
 * add the delta again and the bar would overshoot on every click.
 */
export function indicatorOrigin(
  parent: { left: number; clientLeft: number } | null,
  offsetLeft: number,
  liveLeft: number,
  currentShift: number,
): number {
  return parent ? parent.left + parent.clientLeft + offsetLeft : liveLeft - currentShift
}

/** The indicator's resting writes for one target: its width and the `translate` that reaches it. */
export function indicatorPlacement(
  target: { left: number; width: number },
  origin: number,
): { shift: number; width: string; translate: string } {
  const shift = target.left - origin
  return { shift, width: `${target.width}px`, translate: `${shift}px 0` }
}

export const INDICATOR_PARAMETERS = {
  follow: { type: 'text', default: '', cssProperty: '--kui-follow' },
  attribute: { type: 'text', default: 'aria-selected', cssProperty: '--kui-attribute' },
} as const satisfies ParameterSchema

/** One element that follows a moving target: FLIP with a snapshot of one. */
export const FLIP_INDICATOR_DESCRIPTOR: PrimitiveDescriptor = {
  id: 'flip-indicator',
  // The bar's landing spot (`translate`) and its `width`, matched to the selected tab.
  channels: ['translate', 'width'],
  parameters: { ...LAYOUT_TIMING_PARAMETERS, ...INDICATOR_PARAMETERS },
  timelines: ['time'],
  activations: ['load', 'manual', 'click'],
  perfClass: 'layout',
  reducedMotion: 'disable',
}

export const TAB_INDICATOR_PRESET: PresetDescriptor = {
  name: 'tab-indicator-slide',
  primitive: 'flip-indicator',
  params: { duration: '300ms' },
  phase: 'state',
}
