import { SCOPE_PARAM } from '../target.js'
import type { ParameterSchema } from '../types.js'
import { widgetDescriptor } from './widget.js'
import type { PresetDescriptor } from '../motion/descriptors.js'

/**
 * The lightbox's gallery choices: which item a click opens, where next/prev/Home/End land and which
 * arrows are disabled. The viewer, its media and its focus stay web; counts and indices are inputs.
 */

export const LIGHTBOX_PRESET_DESCRIPTORS: readonly PresetDescriptor[] = [
  { name: 'lightbox', primitive: 'lightbox', params: { media: 'image' } },
  // A video row has never shown captions; `caption:figcaption` opts one in.
  { name: 'video-lightbox', primitive: 'lightbox', params: { media: 'video', caption: 'none' } },
]

/** Which triggers become items (`valid[i]`) and where the clicked one (`clicked`, -1 if none) lands. */
export interface GalleryOpening {
  readonly kept: readonly number[]
  readonly initial: number
}

/**
 * The triggers that still make an item, in order, and the clicked trigger's place among them.
 * `initial` is -1 when the clicked trigger is itself no item, so its link navigates normally.
 *
 * @complexity O(n) time and space.
 */
export function galleryOpening(valid: readonly boolean[], clicked: number): GalleryOpening {
  const kept: number[] = []
  let initial = -1
  valid.forEach((ok, index) => {
    if (!ok) return
    if (index === clicked) initial = kept.length
    kept.push(index)
  })
  return { kept, initial }
}

/** The index `delta` steps from `index` of `count`, wrapping when `loop`; null at an end otherwise. */
export function galleryStep(index: number, delta: number, count: number, loop: boolean): number | null {
  const candidate = index + delta
  if (!loop && (candidate < 0 || candidate >= count)) return null
  return (candidate + count) % count
}

/** What a key does: the index it lands on, and whether the viewer re-renders (and takes focus). */
export interface GalleryKeyMove {
  readonly index: number
  readonly render: boolean
}

/**
 * A gallery key's move, or null for a key (or a one-item gallery) it leaves alone. An arrow blocked
 * at a non-looping end is handled but does not render.
 */
export function galleryKeyMove(key: string, index: number, count: number, loop: boolean): GalleryKeyMove | null {
  if (count < 2) return null
  if (key === 'Home') return { index: 0, render: true }
  if (key === 'End') return { index: count - 1, render: true }
  if (key !== 'ArrowLeft' && key !== 'ArrowRight') return null
  const next = galleryStep(index, key === 'ArrowLeft' ? -1 : 1, count, loop)
  return next === null ? { index, render: false } : { index: next, render: true }
}

/** Which arrows are disabled at `index` of `count`. Looping never disables one. */
export function galleryArrows(index: number, count: number, loop: boolean): { previous: boolean; next: boolean } {
  return { previous: !loop && index === 0, next: !loop && index === count - 1 }
}

/** The "n of m" counter text. */
export function galleryCounter(index: number, count: number): string {
  return `${index + 1} of ${count}`
}

export const DEFAULT_DURATION_MS = 280

export const DEFAULT_SCALE = '0.965'

export const DEFAULT_EASE = 'cubic-bezier(0.22, 1, 0.36, 1)'

const TRIGGERS_CHANNEL = 'lightbox:triggers'

const paramsSchema: ParameterSchema = {
  media: { type: 'keyword', default: 'image', cssProperty: '--kui-lightbox-media', keywords: ['image', 'video', 'mixed'] },
  target: { type: 'text', default: '', cssProperty: '--kui-target' },
  scope: SCOPE_PARAM,
  scale: { type: 'number', default: DEFAULT_SCALE, cssProperty: '--kui-from-scale', finite: true, minimum: 0 },
  duration: { type: 'time', default: `${DEFAULT_DURATION_MS}ms`, cssProperty: '--kui-lightbox-duration' },
  ease: { type: 'easing', default: DEFAULT_EASE, cssProperty: '--kui-lightbox-ease' },
  loop: { type: 'keyword', default: 'true', cssProperty: '--kui-lightbox-loop', keywords: ['true', 'false'] },
  flight: { type: 'keyword', default: 'false', keywords: ['true', 'false'], cssProperty: '--kui-lightbox-flight' },
  open: { type: 'keyword', default: '', keywords: ['wipe', 'pop'], cssProperty: '--kui-lightbox-open' },
  aspect: { type: 'keyword', default: '', cssProperty: '--kui-lightbox-aspect', keywords: ['wide', 'tall', 'square'] },
  caption: { type: 'keyword', default: 'figcaption', cssProperty: '--kui-lightbox-caption', keywords: ['figcaption', 'alt', 'title', 'none'] },
  arrows: { type: 'keyword', default: 'bottom-right', cssProperty: '--kui-lightbox-arrows',
    keywords: ['bottom-right', 'bottom-left', 'bottom', 'bottom-apart', 'top-right', 'top-left', 'sides'] },
  'arrow-gap': { type: 'length', default: '', cssProperty: '--kui-lightbox-arrow-gap' },
}

export const LIGHTBOX_DESCRIPTOR = widgetDescriptor('lightbox', { channels: [TRIGGERS_CHANNEL], parameters: paramsSchema, perfClass: 'paint' })
