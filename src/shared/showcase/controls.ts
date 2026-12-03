import type { PresetDescriptor } from '../motion/descriptors.js'

/**
 * The showcase controls' descriptors and pure models: device frame, hotspots, scroll story, slow-mo
 * and the YouTube poster. DOM, popovers, observers, animations and iframes stay web; rects, rates
 * and step indices are inputs.
 */

export const DEVICE_FRAME_PRESET_DESCRIPTORS: readonly PresetDescriptor[] = [
  { name: 'device-frame', primitive: 'device-frame' },
]
export const HOTSPOTS_PRESET_DESCRIPTORS: readonly PresetDescriptor[] = [
  { name: 'hotspots', primitive: 'hotspots' },
]
export const SCROLL_STORY_PRESET_DESCRIPTORS: readonly PresetDescriptor[] = [
  { name: 'scroll-story', primitive: 'scroll-story', phase: 'idle' },
]
export const SLOW_MO_PRESET_DESCRIPTORS: readonly PresetDescriptor[] = [
  { name: 'slow-mo', primitive: 'slow-mo' },
]
export const YOUTUBE_PRESET_DESCRIPTORS: readonly PresetDescriptor[] = [
  { name: 'youtube', primitive: 'youtube' },
]

export const DEVICE_FRAME_KINDS = ['browser', 'phone', 'tablet', 'laptop'] as const
export const HOTSPOT_MARKERS = ['number', 'dot'] as const

/**
 * A hotspot's accessible name. A numbered marker shows "1", so the name must contain "1" (WCAG 2.5.3
 * label in name); a note with no heading falls back to "Note n", which already carries the number.
 */
export function hotspotLabel(heading: string | undefined, index: number, marker: string): string {
  const text = heading?.trim()
  if (!text) return `Note ${index + 1}`
  return marker === 'number' ? `${index + 1}: ${text}` : text
}

/** Gap kept between a fallback-positioned note and its button or the viewport edge. */
export const HOTSPOT_GAP = 8

export interface HotspotBox {
  left: number
  top: number
  bottom: number
  width: number
  height: number
}

/**
 * Where a note sits without CSS anchor positioning: above its button when it fits, else below,
 * centred on the button and clamped inside the viewport.
 */
export function hotspotNoteSpot(button: HotspotBox, note: HotspotBox, viewport: { width: number; height: number }): { top: number; left: number } {
  const clamp = (value: number, size: number, limit: number): number =>
    Math.max(HOTSPOT_GAP, Math.min(value, Math.max(HOTSPOT_GAP, limit - size - HOTSPOT_GAP)))
  const above = button.top - note.height - HOTSPOT_GAP
  const top = above >= HOTSPOT_GAP ? above : button.bottom + HOTSPOT_GAP
  const left = button.left + button.width / 2 - note.width / 2
  return { top: clamp(top, note.height, viewport.height), left: clamp(left, note.width, viewport.width) }
}

/** The step a story shows: the section index, with -1 (before the first section) mapped to the first. */
export function storyStep(sectionIndex: number): number {
  return sectionIndex === -1 ? 0 : sectionIndex
}

/**
 * What a story does with the video at `index`: only the active step's clip may play, and only when
 * the story is not held (reduced motion, or off screen). Playing still needs the clip to autoplay.
 */
export function storyVideoAction(index: number, activeIndex: number, hold: boolean): 'pause' | 'play-if-autoplay' {
  return index !== activeIndex || hold ? 'pause' : 'play-if-autoplay'
}

export const SLOW_MO_DEFAULT_RATE = 0.25
export const SLOW_MO_RATE_RANGE = { minimum: 0.05, maximum: 1 } as const

export function slowMoLabel(rate: number): string {
  return `Slow motion ${rate}×`
}

/** The rate a slowed animation runs at: `scale`, keeping the direction (a paused 0 counts as forward). */
export function slowedRate(current: number, scale: number): number {
  return Math.sign(current || 1) * scale
}

/**
 * The rate to hand back for an animation slow-mo rescaled from `prior`, or null to leave it: any
 * magnitude but `scale` means an absolute rate was set since, which is kept. The sign stays
 * (hover in/out drives ±scale while slowed).
 */
export function restoredRate(current: number, prior: number, scale: number): number | null {
  if (Math.abs(Math.abs(current) - scale) > 1e-9) return null
  return Math.sign(current) * Math.abs(prior)
}

export const YOUTUBE_DEFAULT_TITLE = 'YouTube video'

export function youtubePosterUrl(id: string): string {
  return `https://img.youtube.com/vi/${id}/maxresdefault.jpg`
}

export function youtubePlayerUrl(id: string): string {
  return `https://www.youtube.com/embed/${id}?autoplay=1`
}
