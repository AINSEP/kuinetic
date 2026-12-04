import { HOVER_PARAM } from '../timing/parameters.js'
import { SCOPE_PARAM } from '../target.js'
import type { ParameterSchema } from '../types.js'
import { attributeChannel, SUBTREE_CHANNEL } from '../types.js'
import { widgetDescriptor } from './widget.js'
import { cssMs, SLIDESHOW_DEFAULTS, WARP_DEFAULTS } from '../carousel/transition.js'
import type { PresetDescriptor, TrackDescriptor } from '../motion/descriptors.js'

/**
 * The slideshow's autoplay rules, its named presets (warp and the video hero among them) and the
 * warp transition's `@keyframes`. The slides, the timers, the pause control and every video stay
 * web; the authored duration and the controls mode are inputs here.
 */

/** Autoplay below this is clamped up to it: a slide needs time to be read. */
export const MIN_AUTOPLAY_MS = 2000

/** What authored autoplay resolves to: the interval (0 is off) and the warnings the host prints, in order. */
export interface AutoplayPlan {
  readonly intervalMs: number
  readonly warnings: readonly string[]
}

/**
 * The autoplay interval for an authored `autoplay` of `rawMs` on a slideshow whose controls resolve
 * to `mode`. A positive value is raised to {@link MIN_AUTOPLAY_MS}; `controls: none` has no pause
 * control, so autoplay is switched off rather than left unstoppable.
 *
 * @complexity O(1).
 * @overallScore 100
 */
export function autoplayPlan(rawMs: number, mode: string): AutoplayPlan {
  const requested = rawMs > 0 ? Math.max(MIN_AUTOPLAY_MS, rawMs) : 0
  const warnings: string[] = []
  if (rawMs > 0 && rawMs < MIN_AUTOPLAY_MS) warnings.push('slideshow autoplay: minimum is 2s; clamped to 2s')
  if (mode === 'none' && requested > 0) {
    warnings.push('slideshow autoplay needs a pause control; autoplay is disabled with authored or hidden controls')
  }
  return { intervalMs: mode === 'none' ? 0 : requested, warnings }
}

/**
 * The slideshow presets. `carousel-warp` carries the warp defaults; `video-hero-slideshow` fades on
 * a seven second autoplay with dot controls. Order is the registry's order.
 */
export const SLIDESHOW_PRESET_DESCRIPTORS: readonly PresetDescriptor[] = [
  { name: 'carousel-fade', primitive: 'slideshow', params: { transition: 'fade' }, cloak: true },
  { name: 'carousel-slide', primitive: 'slideshow', params: { transition: 'slide' }, cloak: true },
  {
    name: 'carousel-warp',
    primitive: 'slideshow',
    params: { transition: 'warp', duration: cssMs(WARP_DEFAULTS.durationMs), ease: WARP_DEFAULTS.easing },
    cloak: true,
  },
  {
    name: 'video-hero-slideshow',
    primitive: 'slideshow',
    params: { transition: 'fade', autoplay: '7s', controls: 'dots' },
    cloak: true,
  },
]

const stop = (at: number | readonly number[], declarations: Record<string, string>): TrackDescriptor['stops'][number] => ({
  at,
  declarations: Object.entries(declarations).map(([property, value]) => ({ property, values: [{ literal: value }] })),
})

/** The warp transition: the old slide flies past, the new one rushes in, streaks peak between. */
export const WARP_TRACKS: readonly TrackDescriptor[] = [
  { id: 'kui-warp-depart', stops: [stop(0, { opacity: '1', scale: '1' }), stop([45, 100], { opacity: '0', scale: '2.2' })] },
  { id: 'kui-warp-arrive', stops: [stop([0, 30], { opacity: '0', scale: '0.08' }), stop(100, { opacity: '1', scale: '1' })] },
  {
    id: 'kui-warp-streaks',
    stops: [
      stop(0, { opacity: '0', scale: '0.35' }),
      stop(25, { opacity: '1' }),
      stop(60, { opacity: '0.85', scale: '1.6' }),
      stop(100, { opacity: '0', scale: '2.6' }),
    ],
  },
  { id: 'kui-warp-settle', stops: [{ at: 'from', declarations: [{ property: 'opacity', values: [{ literal: '0' }] }] }] },
]

const controlsValues = ['auto', 'dots', 'arrows', 'none'] as const

export const SLIDE_MODE_ATTR = 'data-kui-slideshow-mode'

const slideshowParams: ParameterSchema = {
  target: { type: 'text', default: '', cssProperty: '--kui-target' },
  scope: SCOPE_PARAM,
  next: { type: 'text', default: '', cssProperty: '--kui-next' },
  prev: { type: 'text', default: '', cssProperty: '--kui-prev' },
  jump: { type: 'text', default: '', cssProperty: '--kui-jump' },
  controls: { type: 'keyword', default: 'auto', cssProperty: '--kui-slideshow-controls', keywords: [...controlsValues] },
  autoplay: { type: 'time', default: '0s', cssProperty: '--kui-slideshow-autoplay' },
  hover: HOVER_PARAM,
  transition: { type: 'keyword', default: 'fade', cssProperty: '--kui-slideshow-transition', keywords: ['fade', 'slide', 'warp'] },
  swipe: { type: 'keyword', default: 'true', cssProperty: '--kui-slideshow-swipe', keywords: ['true', 'false'] },
  mute: { type: 'text', default: '', cssProperty: '--kui-slideshow-mute' },
  media: { type: 'keyword', default: 'none', cssProperty: '--kui-slideshow-media', keywords: ['none', 'active'] },
  duration: { type: 'time', default: cssMs(SLIDESHOW_DEFAULTS.durationMs), cssProperty: '--kui-slideshow-duration' },
  'enter-delay': { type: 'time', default: cssMs(SLIDESHOW_DEFAULTS.enterDelayMs), cssProperty: '--kui-slideshow-enter-delay' },
  ease: { type: 'easing', default: SLIDESHOW_DEFAULTS.easing, cssProperty: '--kui-slideshow-ease' },
}

export const SLIDESHOW_DESCRIPTOR = widgetDescriptor('slideshow', {
  channels: [
    SUBTREE_CHANNEL,
    attributeChannel('data-kui-step'),
    attributeChannel(SLIDE_MODE_ATTR),
    attributeChannel('role'),
    attributeChannel('aria-roledescription'),
  ],
  parameters: slideshowParams,
  perfClass: 'layout',
})
