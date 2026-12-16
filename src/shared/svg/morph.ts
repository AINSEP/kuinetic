import { attributeChannel } from '../types.js'
import type { ParameterSchema } from '../types.js'
import type { PresetDescriptor, PrimitiveDescriptor } from '../motion/descriptors.js'
import { createMorph } from '../path/morph.js'
import type { Morph } from '../path/morph.js'

/**
 * Path morphing as a loop: the shapes in order (the last returning to the first), the colour track
 * that rides along, and which pair is on screen at a given elapsed time. Path normalisation is
 * `shared/path/morph.ts`'s; resolving `#id` destinations, `path.animate` and the frame clock stay
 * web, and every length of time is an input.
 */

/** Writes the `d` attribute; nothing else in the catalog does, so a morph composes with a fade. */
export const PATH_MORPH_DESCRIPTOR: PrimitiveDescriptor = {
  id: 'path-morph',
  channels: ['path', attributeChannel('tabindex'), attributeChannel('role'), attributeChannel('aria-label')],
  parameters: {
    from: { type: 'text', default: '', cssProperty: '--kui-path-from' },
    to: { type: 'text', default: '', cssProperty: '--kui-path-to' },
    loop: { type: 'keyword', default: 'false', keywords: ['true', 'false'], cssProperty: '--kui-path-loop' },
    colors: { type: 'text', default: '', cssProperty: '--kui-path-colors' },
    label: { type: 'text', default: '', cssProperty: '' },
    duration: { type: 'time', default: '300ms', cssProperty: '--kui-duration' },
    delay: { type: 'time', default: '0ms', cssProperty: '--kui-delay' },
    ease: { type: 'easing', default: 'linear', cssProperty: '--kui-ease' },
  } as const satisfies ParameterSchema,
  timelines: ['time'],
  activations: ['hover', 'focus', 'manual', 'load'],
  perfClass: 'paint',
  reducedMotion: 'disable',
}

export const PATH_MORPH_PRESET_DESCRIPTORS: readonly PresetDescriptor[] = [
  { name: 'icon-morph', primitive: PATH_MORPH_DESCRIPTOR.id },
  { name: 'blob-morph', primitive: PATH_MORPH_DESCRIPTOR.id, params: { duration: '800ms' } },
]

/**
 * One morph per adjacent pair of `shapes`, the last back to the first (a single shape morphs to
 * itself). `reason` names the first pair that could not be normalised.
 */
export function loopMorphs(shapes: readonly string[]): { morphs?: Morph[]; reason?: string } {
  const pairs = shapes.map((shape, index) => createMorph(shape, shapes[(index + 1) % shapes.length]!))
  const failed = pairs.find((pair) => !pair.morph)
  return failed ? { reason: failed.reason } : { morphs: pairs.map((pair) => pair.morph!) }
}

/**
 * The colour track of a loop of `count` shapes: one colour per shape, listed again at the end so
 * the last shape returns to the first. No colours is a valid, empty plan; a different count is a
 * `reason`.
 */
export function loopColorFrames(value: string, count: number): { frames: string[]; reason?: string } {
  const colors = value.split('|').map((color) => color.trim()).filter(Boolean)
  if (colors.length && colors.length !== count) {
    return { frames: [], reason: 'morph colors must contain one color per shape, including the starting shape' }
  }
  return { frames: colors.length ? [...colors, colors[0]!] : [] }
}

/** Where a loop is at `elapsed` ms: the pair on screen, the eased progress through it, and the colour clock. */
export interface LoopPosition {
  readonly index: number
  readonly progress: number
  readonly colorTime: number
}

/**
 * The position of a loop of `count` shapes, each `duration` ms, after `elapsed` ms (wrapping past
 * the last shape). `ease` shapes the progress within one pair and is clamped to 0..1.
 */
export function loopPosition(
  elapsed: number,
  duration: number,
  count: number,
  ease: (t: number) => number,
): LoopPosition {
  'worklet'
  const phase = (elapsed / duration) % count
  const index = Math.floor(phase)
  const progress = Math.min(1, Math.max(0, ease(phase - index)))
  return { index, progress, colorTime: index + progress }
}
