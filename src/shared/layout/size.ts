import type { ParameterSchema } from '../types.js'
import type { PresetDescriptor, PrimitiveDescriptor } from '../motion/descriptors.js'
import type { Box } from './flip.js'
import { LAYOUT_TIMING_PARAMETERS } from './flip.js'

/**
 * Size tweening and departure geometry, on numbers a host measured.
 *
 * `scrollHeight`, rects and `getComputedStyle` are inputs. Reading them, observing resizes, running
 * Web Animations and writing inline styles stay web.
 */

export type SizeAxis = 'width' | 'height'

/** The axis an `auto-height` host animates: `height` unless the author asked for `width`. */
export function sizeAxisFor(widthRequested: boolean): SizeAxis {
  return widthRequested ? 'width' : 'height'
}

/** The two endpoints of a size tween, in pixels. */
export function sizeEndpoints(from: number, to: number): { from: number; to: number } {
  return { from, to }
}

/** The keyframe pair of a size tween on one axis. */
export function sizeKeyframes(axis: SizeAxis, endpoints: { from: number; to: number }): [Record<string, string>, Record<string, string>] {
  return [{ [axis]: `${endpoints.from}px` }, { [axis]: `${endpoints.to}px` }]
}

/**
 * `'backwards'` only when there is a delay to fill, so the undelayed path stays exactly as it was:
 * the stylesheet has already repainted at the destination, and an unfilled delay would show the
 * panel already open for the wait.
 */
export function sizeFill(delayMs: number): 'backwards' | 'none' {
  return delayMs > 0 ? 'backwards' : 'none'
}

/** What `auto-height` claims on its host and what its `width` form adds. */
export function autoHeightVariantPlan(axis: SizeAxis | string | undefined): {
  channels: string[]
  closed: boolean
} {
  return axis === 'width' ? { channels: ['width', 'white-space'], closed: true } : { channels: ['height'], closed: false }
}

/** The `closed[width]` choice a width host adds: collapse to zero, or to its natural size. */
export const AUTO_HEIGHT_CLOSED_SCHEMA = {
  'closed[width]': {
    type: 'keyword',
    default: '0',
    keywords: ['0', 'auto'],
    cssProperty: '--kui-auto-height-closed',
  },
} as const satisfies ParameterSchema

export const AUTO_HEIGHT_PARAMETERS = {
  attribute: { type: 'text', default: 'data-open', cssProperty: '--kui-attribute' },
  axis: { type: 'keyword', default: 'height', keywords: ['height', 'width'], cssProperty: '--kui-size-axis' },
} as const satisfies ParameterSchema

/** The accordion mechanism: animate a measured dimension when a watched attribute changes. */
export const AUTO_HEIGHT_DESCRIPTOR: PrimitiveDescriptor = {
  id: 'auto-height',
  // Only width hosts claim white-space and prevent text reflow while the box changes.
  channels: ['overflow'],
  parameters: { ...LAYOUT_TIMING_PARAMETERS, ...AUTO_HEIGHT_PARAMETERS },
  timelines: ['time'],
  activations: ['load', 'manual', 'click'],
  perfClass: 'layout',
  reducedMotion: 'disable',
}

/** Where an exiting child is pinned inside its host, from the viewport boxes that were measured. */
export function departurePin(
  box: Box,
  origin: { left: number; top: number },
  host: { clientLeft: number; clientTop: number; scrollLeft: number; scrollTop: number },
): { left: string; top: string } {
  return {
    left: `${box.x - origin.left - host.clientLeft + host.scrollLeft}px`,
    top: `${box.y - origin.top - host.clientTop + host.scrollTop}px`,
  }
}

/** The pixel size an exiting child is frozen at. */
export function departureSize(box: Box): { width: string; height: string } {
  return { width: `${box.width}px`, height: `${box.height}px` }
}

/**
 * A box moved by the translate a running FLIP has applied, read from a computed `translate` value.
 * A missing, `none` or non-numeric part counts as zero.
 */
export function interruptedBox(box: Box, translate: string): Box {
  const [x, y] = translate.split(/\s+/).map(Number.parseFloat)
  return { ...box, x: box.x + (x || 0), y: box.y + (y || 0) }
}

export const ACCORDION_HEIGHT_PRESET: PresetDescriptor = { name: 'accordion-height', primitive: 'auto-height' }
