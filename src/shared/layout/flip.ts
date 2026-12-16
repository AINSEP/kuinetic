import type { ParameterSchema } from '../types.js'
import type { PresetDescriptor, PrimitiveDescriptor } from '../motion/descriptors.js'
import { SUBTREE_CHANNEL } from '../types.js'

/**
 * FLIP arithmetic and the layout catalog rows, on numbers a host measured.
 *
 * A box is four plain numbers; reading `getBoundingClientRect`, running Web Animations and moving
 * DOM nodes stay web. Everything here is a decision about those numbers.
 */

export interface Box {
  x: number
  y: number
  width: number
  height: number
}

/** The inverse transform that puts a moved element back where it was. */
export interface FlipDelta {
  dx: number
  dy: number
  sx: number
  sy: number
}

/** Sub-pixel differences are layout noise, not motion. Animating them wastes a compositor layer. */
const EPSILON = 0.5

/** A box with no area at all: nothing to invert from or to. */
export function isEmptyBox(box: Box): boolean {
  return box.width === 0 && box.height === 0
}

/**
 * The inverse transform for one element, or `null` when it has not visibly moved.
 *
 * Size only becomes a scale when asked for, and a zero-size destination keeps scale 1.
 */
export function deltaFor(first: Box, last: Box, scale: boolean): FlipDelta | null {
  'worklet'
  const dx = first.x - last.x
  const dy = first.y - last.y
  const sx = scale && last.width > 0 ? first.width / last.width : 1
  const sy = scale && last.height > 0 ? first.height / last.height : 1

  const still =
    Math.abs(dx) < EPSILON &&
    Math.abs(dy) < EPSILON &&
    Math.abs(sx - 1) < 0.001 &&
    Math.abs(sy - 1) < 0.001
  return still ? null : { dx, dy, sx, sy }
}

/** The invert and play keyframes of one delta, on the individual `translate`/`scale` properties. */
export function inverseKeyframes({ dx, dy, sx, sy }: FlipDelta): [
  { translate: string; scale: string },
  { translate: string; scale: string },
] {
  return [
    { translate: `${dx}px ${dy}px`, scale: `${sx} ${sy}` },
    { translate: '0px 0px', scale: '1 1' },
  ]
}

/** Project each box through its parent's current FLIP instead of applying the scale twice. */
export function nestedFrame(first: Box, last: Box, progress: number): Box {
  'worklet'
  return {
    x: last.x + (first.x - last.x) * (1 - progress),
    y: last.y + (first.y - last.y) * (1 - progress),
    width: last.width + (first.width - last.width) * (1 - progress),
    height: last.height + (first.height - last.height) * (1 - progress),
  }
}

/** One nested element's local transform, corrected for what its parent's own FLIP already applies. */
export type RelativeFrame = {
  transformOrigin: string
  translate: string
  scale: string
}

export function relativeFrame(box: Box, last: Box, parent: Box, parentLast: Box): RelativeFrame {
  const sx = parent.width / parentLast.width
  const sy = parent.height / parentLast.height
  return {
    transformOrigin: '0px 0px',
    translate: `${(box.x - parent.x) / sx - (last.x - parentLast.x)}px ${(box.y - parent.y) / sy - (last.y - parentLast.y)}px`,
    scale: `${box.width / last.width / sx} ${box.height / last.height / sy}`,
  }
}

/** A scroll offset along both axes. */
export interface ScrollOffset {
  x: number
  y: number
}

/** Boxes in a frame's scrolled-content coordinates, given the frame's viewport box and scroll. */
export function frameBox(box: Box, origin: Box, scrollLeft: number, scrollTop: number): Box {
  return { ...box, x: box.x - origin.x + scrollLeft, y: box.y - origin.y + scrollTop }
}

/** The total scroll across a chain of scrollers. */
export function sumScroll(offsets: readonly ScrollOffset[]): ScrollOffset {
  let x = 0
  let y = 0
  for (const offset of offsets) {
    x += offset.x
    y += offset.y
  }
  return { x, y }
}

/**
 * A viewport box with scrolling taken out: the chain's scroll plus the host's own, which is zero
 * for the host itself.
 */
export function scrollStableBox(box: Box, batch: ScrollOffset, hostScroll: ScrollOffset, isHost: boolean): Box {
  const own = isHost ? { x: 0, y: 0 } : hostScroll
  return { ...box, x: box.x + batch.x + own.x, y: box.y + batch.y + own.y }
}

/** An old box moved from one scroll total to another when the scroll chain changed. */
export function rebaseBox(box: Box, from: ScrollOffset, to: ScrollOffset): Box {
  return { ...box, x: box.x - from.x + to.x, y: box.y - from.y + to.y }
}

/** Whether two chains hold the same items in the same order. */
export function sameChain<T>(a: readonly T[], b: readonly T[]): boolean {
  return a.length === b.length && a.every((item, i) => item === b[i])
}

/**
 * An order of `count` positions for a demonstration shuffle: Fisher-Yates from the end, rotated by
 * one when it comes out unchanged so two or more items always move. `random` is injected, in
 * [0, 1).
 */
export function shuffledOrder(count: number, random: () => number): number[] {
  const order = Array.from({ length: count }, (_, i) => i)
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    const held = order[i] as number
    order[i] = order[j] as number
    order[j] = held
  }
  if (order.length > 1 && order.every((value, i) => value === i)) order.push(order.shift() as number)
  return order
}

/** What `flip-container` claims on its host, and the warning an unsupported pairing earns. */
export function flipVariantPlan(
  nested: boolean,
  leaving: boolean,
): { channels: string[] | undefined; warning: string | undefined } {
  const warning =
    nested && leaving ? 'leave:fade requires direct children; remove nested:true to enable departures.' : undefined
  let channels: string[] | undefined
  if (nested) channels = ['transform-origin', SUBTREE_CHANNEL]
  else if (leaving) channels = ['position', SUBTREE_CHANNEL]
  return { channels, warning }
}

/** The timing every layout primitive takes: how long, how late, on what curve. */
export const LAYOUT_TIMING_PARAMETERS = {
  duration: { type: 'time', default: '400ms', cssProperty: '--kui-duration' },
  delay: { type: 'time', default: '0ms', cssProperty: '--kui-delay' },
  ease: { type: 'easing', default: 'ease-out', cssProperty: '--kui-ease' },
} as const satisfies ParameterSchema

export const FLIP_CONTAINER_PARAMETERS = {
  controls: { type: 'text', default: '', cssProperty: '' },
  by: { type: 'text', default: '', cssProperty: '' },
  attribute: { type: 'text', default: '', cssProperty: '--kui-flip-attribute' },
  leave: { type: 'keyword', default: 'none', keywords: ['none', 'fade'], cssProperty: '--kui-flip-leave' },
  nested: { type: 'keyword', default: 'false', keywords: ['true', 'false'], cssProperty: '--kui-flip-nested' },
  scale: { type: 'keyword', default: 'false', cssProperty: '--kui-flip-scale', keywords: ['true', 'false'] },
} as const satisfies ParameterSchema

/**
 * Reorder, filter, sort, shuffle, grid to list, masonry and expand-to-modal are one primitive:
 * what differs is why the children moved, and the engine neither knows nor needs to.
 */
export const FLIP_CONTAINER_DESCRIPTOR: PrimitiveDescriptor = {
  id: 'flip-container',
  channels: ['translate', 'scale'],
  parameters: { ...LAYOUT_TIMING_PARAMETERS, ...FLIP_CONTAINER_PARAMETERS },
  timelines: ['time'],
  activations: ['load', 'manual', 'click'],
  perfClass: 'layout',
  reducedMotion: 'disable',
}

export const FLIP_PRESETS: readonly PresetDescriptor[] = [
  { name: 'flip-reorder', primitive: 'flip-container' },
  { name: 'flip-filter', primitive: 'flip-container' },
  { name: 'flip-sort', primitive: 'flip-container' },
  { name: 'flip-shuffle', primitive: 'flip-container' },
  // Cards changing aspect between layouts need their size interpolated, not just their position.
  { name: 'grid-to-list', primitive: 'flip-container', params: { scale: 'true' } },
  { name: 'masonry-reflow', primitive: 'flip-container' },
  { name: 'expand-to-modal', primitive: 'flip-container', params: { scale: 'true', duration: '500ms' } },
]
