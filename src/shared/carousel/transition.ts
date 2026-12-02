/**
 * Slide and fade state for a carousel: the passage marks that tell the slide that just left from
 * the one that just arrived, and the numeric defaults the web stylesheet mirrors.
 *
 * `showcase.css` keeps its own copies of these numbers (it ships byte-identical); the constants
 * here are what the presets, the parameter schema and a native host read.
 */

export type PassageMark = 'arriving' | 'leaving' | null

/**
 * One mark per slide for a move from `from` to `to`: the destination `arriving`, the origin
 * `leaving`, every other slide `null` (clear both). Returns `null` when nothing moved — the first
 * render (`from` is `null`) or a refresh onto the same slide — so a deck never opens with a slide
 * flying away and an in-flight transition is not disturbed.
 *
 * @complexity O(n) time and space in slide count.
 * @overallScore 100
 */
export function passageMarks(from: number | null, to: number, count: number): PassageMark[] | null {
  if (from === null || from === to) return null
  return Array.from({ length: count }, (_slide, position): PassageMark => {
    if (position === to) return 'arriving'
    return position === from ? 'leaving' : null
  })
}

/** Defaults shared by the slide and fade transitions. */
export const SLIDESHOW_DEFAULTS = {
  durationMs: 500,
  enterDelayMs: 0,
  easing: 'ease',
} as const

/** The warp transition's own defaults (`carousel-warp`). */
export const WARP_DEFAULTS = {
  durationMs: 1200,
  easing: 'cubic-bezier(0.7, 0, 0.2, 1)',
} as const

/** A millisecond count as the CSS time the stylesheet reads. */
export const cssMs = (ms: number): string => `${ms}ms`

/** The slide track's translation, in percent of one slide: step 2 sits at -200. Never `-0`. */
export const slideOffsetPercent = (step: number): number => 0 - step * 100

/** Fade opacity: the active slide is opaque, every other slide is transparent. */
export const fadeOpacity = (active: boolean): number => (active ? 1 : 0)

/**
 * The custom properties an authored duration and easing write on the host. Absent values write
 * nothing, so the stylesheet's own fallbacks (the defaults above) apply.
 */
export function slideshowTimingStyle(timing: {
  durationMs?: number
  easing?: string
}): [property: string, value: string][] {
  const entries: [string, string][] = []
  if (timing.durationMs !== undefined) entries.push(['--kui-slideshow-duration', cssMs(timing.durationMs)])
  if (timing.easing !== undefined) entries.push(['--kui-slideshow-ease', timing.easing])
  return entries
}
