import type { ParameterSchema } from '../types.js'
import { CHANNEL, SUBTREE_CHANNEL } from '../types.js'
import type { PresetDescriptor, PrimitiveDescriptor, TrackDeclaration, TrackDescriptor, TrackSet, TrackStop } from '../motion/descriptors.js'

/**
 * Split-text reveals and the continuous wave and jitter loops, as data: the two JS-tier primitives'
 * schemas and channels, the eight presets that play them, the keyframes the stylesheet animates
 * each piece with, and the arithmetic for when a staggered reveal is over.
 *
 * Not here: building the spans, measuring lines and running the timers. Those are DOM and stay in
 * `effects/catalog/text-shared.ts` and `text.ts`. Typing and scrambling are `playback.ts`.
 */

const delayParam = { type: 'time', default: '0ms', cssProperty: '--kui-delay' } as const

/** Parameters of `split-text`: timing, the unit it splits into and the reveal direction. */
export const splitTextParams: ParameterSchema = {
  hold: { type: 'keyword', default: 'false', keywords: ['false', 'true'], cssProperty: '--kui-split-hold' },
  duration: { type: 'time', default: '500ms', cssProperty: '--kui-duration' },
  delay: delayParam,
  ease: { type: 'easing', default: 'ease-out', cssProperty: '--kui-ease' },
  stagger: { type: 'time', default: '30ms', cssProperty: '--kui-stagger' },
  unit: { type: 'keyword', default: 'chars', cssProperty: '--kui-unit', keywords: ['chars', 'words', 'lines'] },
  direction: {
    type: 'keyword',
    default: 'fade',
    cssProperty: '--kui-direction',
    keywords: ['fade', 'up', 'down', 'mask', 'rise-mask'],
  },
}

/**
 * Parameters of `split-text-motion`. `duration` and `ease` are deliberately not declared: the
 * stylesheet pins both for wave and jitter, so declaring them would advertise knobs it overrides.
 */
export const splitMotionParams: ParameterSchema = {
  stagger: { type: 'time', default: '40ms', cssProperty: '--kui-stagger' },
  delay: delayParam,
  motion: { type: 'keyword', default: 'wave', cssProperty: '--kui-motion', keywords: ['wave', 'jitter'] },
}

/** `content` because it rewrites the element's DOM: two of these on one element must conflict. */
export const SPLIT_TEXT_DESCRIPTOR: PrimitiveDescriptor = {
  id: 'split-text',
  channels: [CHANNEL.opacity, CHANNEL.translate, CHANNEL.clip, 'content', SUBTREE_CHANNEL],
  parameters: splitTextParams,
}
export const SPLIT_TEXT_MOTION_DESCRIPTOR: PrimitiveDescriptor = {
  id: 'split-text-motion',
  channels: [CHANNEL.translate, CHANNEL.rotate, 'content', SUBTREE_CHANNEL],
  parameters: splitMotionParams,
  perfClass: 'continuous',
}

/**
 * Per-unit gap between staggered pieces. A stagger only reads as one when `(itemCount - 1) *
 * stagger` is a real fraction of each item's duration, and a bigger unit is fewer, so each gap has
 * to be proportionally larger to cover the same ground. Defaults, not fixed values: an authored
 * `stagger:` still wins.
 */
export const CHARS_STAGGER = '30ms'
export const WORDS_STAGGER = '90ms'
export const LINES_STAGGER = '160ms'

/**
 * The eight split-text names in catalog order. The reveals cloak because their from-state is the
 * text unsplit and invisible per piece; wave and jitter start from readable text and do not.
 */
export const SPLIT_PRESET_DESCRIPTORS: readonly PresetDescriptor[] = [
  { name: 'split-chars', primitive: 'split-text', params: { unit: 'chars', direction: 'fade', stagger: CHARS_STAGGER }, cloak: true },
  { name: 'split-words', primitive: 'split-text', params: { unit: 'words', direction: 'fade', stagger: WORDS_STAGGER }, cloak: true },
  { name: 'split-lines', primitive: 'split-text', params: { unit: 'lines', direction: 'fade', stagger: LINES_STAGGER }, cloak: true },
  { name: 'text-reveal-up', primitive: 'split-text', params: { unit: 'words', direction: 'up', stagger: WORDS_STAGGER }, cloak: true },
  { name: 'text-reveal-down', primitive: 'split-text', params: { unit: 'words', direction: 'down', stagger: WORDS_STAGGER }, cloak: true },
  { name: 'text-reveal-mask', primitive: 'split-text', params: { unit: 'lines', direction: 'mask', stagger: LINES_STAGGER }, cloak: true },
  { name: 'text-wave', primitive: 'split-text-motion', params: { motion: 'wave' } },
  { name: 'text-jitter', primitive: 'split-text-motion', params: { motion: 'jitter' } },
]

const declare = (property: string, value: string): TrackDeclaration => ({ property, values: [{ literal: value }] })
const stop = (at: TrackStop['at'], ...declarations: TrackDeclaration[]): TrackStop => ({ at, declarations })

export const SPLIT_REVEAL_FADE_TRACK: TrackDescriptor = {
  id: 'kui-split-reveal-fade',
  stops: [stop('from', declare('opacity', '0'))],
}
export const SPLIT_REVEAL_UP_TRACK: TrackDescriptor = {
  id: 'kui-split-reveal-up',
  stops: [stop('from', declare('opacity', '0'), declare('translate', '0 0.6em'))],
}
export const SPLIT_REVEAL_DOWN_TRACK: TrackDescriptor = {
  id: 'kui-split-reveal-down',
  stops: [stop('from', declare('opacity', '0'), declare('translate', '0 -0.6em'))],
}
export const SPLIT_REVEAL_MASK_TRACK: TrackDescriptor = {
  id: 'kui-split-reveal-mask',
  stops: [
    stop('from', declare('opacity', '0'), declare('clip-path', 'inset(0 0 100% 0)')),
    stop('to', declare('clip-path', 'inset(0 0 0 0)')),
  ],
}
export const SPLIT_RISE_MASK_TRACK: TrackDescriptor = {
  id: 'kui-split-rise-mask',
  stops: [stop('from', declare('translate', '0 120%')), stop('to', declare('translate', '0 0'))],
}
export const SPLIT_WAVE_TRACK: TrackDescriptor = {
  id: 'kui-split-wave',
  stops: [stop([0, 100], declare('translate', '0 0')), stop(50, declare('translate', '0 -0.35em'))],
}
export const SPLIT_JITTER_TRACK: TrackDescriptor = {
  id: 'kui-split-jitter',
  stops: [
    stop('from', declare('translate', '0 0'), declare('rotate', '0deg')),
    stop('to', declare('translate', '0 0.08em'), declare('rotate', '3deg')),
  ],
}

/**
 * The split keyframes by the primitive that plays them. The stylesheet selects each by
 * `[data-kui-split-fx]` rather than by a preset, so none of these reads a parameter.
 */
export const SPLIT_TRACK_SETS: readonly TrackSet[] = [
  {
    primitive: SPLIT_TEXT_DESCRIPTOR,
    tracks: [
      SPLIT_REVEAL_FADE_TRACK,
      SPLIT_REVEAL_UP_TRACK,
      SPLIT_REVEAL_DOWN_TRACK,
      SPLIT_REVEAL_MASK_TRACK,
      SPLIT_RISE_MASK_TRACK,
    ],
  },
  { primitive: SPLIT_TEXT_MOTION_DESCRIPTOR, tracks: [SPLIT_WAVE_TRACK, SPLIT_JITTER_TRACK] },
]

/** The timing inputs of a staggered reveal, already resolved to milliseconds by the host. */
export interface SplitRevealTiming {
  readonly durationMs: number
  readonly delayMs: number
  readonly staggerMs: number
}

/**
 * Total time before every staggered item has finished its reveal keyframe: the start delay, the
 * last item's `index * stagger` delay, and its own duration.
 *
 * @param itemCount - Staggered item count; zero when there was nothing to split, in which case
 *   nothing animates and the effect is already over.
 * @complexity O(1) time and space.
 */
export function splitRevealFinishMs(timing: SplitRevealTiming, itemCount: number): number {
  if (itemCount === 0) return 0
  return timing.delayMs + (itemCount - 1) * timing.staggerMs + timing.durationMs
}
