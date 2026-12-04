import type { ParameterSchema } from '../types.js'
import { attributeChannel, SUBTREE_CHANNEL } from '../types.js'
import { widgetDescriptor } from './widget.js'
import { TIME_SCALE_ATTR } from '../timing/parameters.js'
import { SCOPE_PARAM } from '../target.js'
import type { PresetDescriptor } from '../motion/descriptors.js'

/**
 * The showcase controls' descriptors and pure models: device frame, hotspots, scroll story, slow-mo
 * and the YouTube poster. DOM, popovers, observers, animations and iframes stay web; rects, rates
 * and step indices are inputs.
 */

const DEVICE_FRAME_ID = 'device-frame'

export const DEVICE_FRAME_PRESET_DESCRIPTORS: readonly PresetDescriptor[] = [
  { name: DEVICE_FRAME_ID, primitive: DEVICE_FRAME_ID },
]
export const HOTSPOTS_PRESET_DESCRIPTORS: readonly PresetDescriptor[] = [
  { name: 'hotspots', primitive: 'hotspots' },
]
const SCROLL_STORY_ID = 'scroll-story'

export const SCROLL_STORY_PRESET_DESCRIPTORS: readonly PresetDescriptor[] = [
  { name: SCROLL_STORY_ID, primitive: SCROLL_STORY_ID, phase: 'idle' },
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

const RADIUS_UNSET = ''

const deviceFrameParams: ParameterSchema = {
  kind: {
    type: 'keyword',
    default: 'browser',
    // Declared even though no shipped rule reads this custom property back — `data-kui-device`
    // carries the value CSS actually branches on. Every `ParamSpec` needs a `cssProperty`
    // regardless of who consumes it (`core/types.ts`'s own note on the field), and JS primitives
    // reading their own keyword straight from `EffectParams` rather than `var()` is the norm, not
    // the exception — `scramble-text`'s `charset` is the field's own example of the shape.
    cssProperty: '--kui-device-kind',
    keywords: [...DEVICE_FRAME_KINDS],
  },
  color: { type: 'color', default: '#111', cssProperty: '--kui-device-color' },
  radius: { type: 'length', default: RADIUS_UNSET, cssProperty: '--kui-device-radius' },
  // Its own knob rather than a reading of `radius:`: the frame's corner and the screen's are two
  // shapes, and the derived screen value already follows `radius:` when this is left unwritten.
  'screen-radius': { type: 'length', default: RADIUS_UNSET, cssProperty: '--kui-device-screen-radius' },
}

export const DEVICE_FRAME_DESCRIPTOR = widgetDescriptor(DEVICE_FRAME_ID, {
  // Exclusive ownership of the frame chrome. Its static box-model declarations are outside
  // the channel-property audit, as they are for the existing catalog. The chrome also reaches
  // into the direct media child (`object-fit: cover` etc.); that is a `requiresOwnSubtree`
  // question, as with the other showcase widgets. The frame kind it stamps on the host is an
  // attribute it writes, so it claims that too.
  channels: ['frame', attributeChannel('data-kui-device')],
  parameters: deviceFrameParams,
  // `'layout'`: the bezel's `border`+`padding` are box-model properties added once, at
  // activation, which is a real (if one-time) layout — not the "transform/opacity only" budget
  // `'compositor'` promises, and not a repeated cost the way `'continuous'`/`'paint'` describe.
  perfClass: 'layout',
})

const hotspotsParams: ParameterSchema = {
  target: {
    type: 'text',
    default: '',
    cssProperty: '--kui-target',
  },
  marker: {
    type: 'keyword',
    default: 'number',
    keywords: [...HOTSPOT_MARKERS],
    cssProperty: '--kui-hotspot-marker',
  },
  scope: SCOPE_PARAM,
}

export const HOTSPOTS_DESCRIPTOR = widgetDescriptor('hotspots', {
  // The marker buttons it appends, placed in percent of the host, and the marker style it writes.
  channels: [SUBTREE_CHANNEL, attributeChannel('data-kui-hotspot-marker')],
  parameters: hotspotsParams,
  perfClass: 'layout',
})

export const STORY_SIDE_ATTR = 'data-kui-story-side'

const scrollStoryParams: ParameterSchema = {
  target: { type: 'text', default: '', cssProperty: '--kui-target' },
  sections: { type: 'text', default: '', cssProperty: '--kui-sections' },
  'offset-top': { type: 'length', default: '50vh', cssProperty: '--kui-offset-top' },
  side: { type: 'keyword', default: 'end', cssProperty: '--kui-side', keywords: ['start', 'end'] },
}

export const SCROLL_STORY_DESCRIPTOR = widgetDescriptor(SCROLL_STORY_ID, {
  channels: [SUBTREE_CHANNEL, attributeChannel('data-kui-step'), attributeChannel(STORY_SIDE_ATTR)],
  parameters: scrollStoryParams,
  perfClass: 'layout',
})

const slowMoParams: ParameterSchema = {
  rate: { type: 'number', default: String(SLOW_MO_DEFAULT_RATE), cssProperty: '--kui-slowmo-rate', finite: true, ...SLOW_MO_RATE_RANGE },
  controls: { type: 'keyword', default: 'button', cssProperty: '--kui-slowmo-controls', keywords: ['button', 'none'] },
}

export const SLOW_MO_DESCRIPTOR = widgetDescriptor('slow-mo', { channels: [SUBTREE_CHANNEL, attributeChannel(TIME_SCALE_ATTR)], parameters: slowMoParams, perfClass: 'compositor' })

export const YOUTUBE_DESCRIPTOR = widgetDescriptor('youtube', {
  channels: [SUBTREE_CHANNEL],
  parameters: {
    id: { type: 'text', default: '', cssProperty: '' },
    title: { type: 'text', default: YOUTUBE_DEFAULT_TITLE, cssProperty: '' },
  },
  perfClass: 'layout',
})
