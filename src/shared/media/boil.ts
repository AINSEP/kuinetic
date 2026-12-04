import type { JavascriptPrimitiveDescriptor } from '../motion/descriptors.js'
import { CHANNEL } from '../types.js'

/**
 * Line-boil cadence as numbers: how many drawings the ring holds, which one comes next, how often
 * it advances and how far the displacement map reaches. Timers, visibility and the SVG filter stay
 * in web.
 */

/** A short ring of drawings, reused the way cel animation reuses them. */
const DRAWINGS = 6

/** The noise seed after `seed`: 1 to 6, then back to 1. */
export function nextBoilSeed(seed: number): number {
  return seed % DRAWINGS + 1
}

/** Milliseconds between two redraws at `fps` frames per second. */
export function boilIntervalMs(fps: number): number {
  return 1000 / fps
}

/** The displacement scale for `amount` px: the map centres on 0.5, so a line travels half each way. */
export function boilScale(amount: number): number {
  return amount * 2
}

/** One filter per setting, so every host with the same `amount` and `fps` repaints on one tick. */
export function boilFilterId(amount: number, fps: number): string {
  return `kui-line-boil-${amount}-${fps}`
}

export const LINE_BOIL_DESCRIPTOR: JavascriptPrimitiveDescriptor = {
  id: 'line-boil',
  channels: [CHANNEL.filter],
  parameters: {
    amount: { type: 'number', default: '3', cssProperty: '', finite: true, minimum: 0, maximum: 40 },
    fps: { type: 'number', default: '10', cssProperty: '', finite: true, minimum: 1, maximum: 30 },
  },
  timelines: ['time'],
  activations: ['load', 'enter', 'manual'],
  defaultActivation: 'load',
  reducedMotion: 'disable',
  perfClass: 'continuous',
}
