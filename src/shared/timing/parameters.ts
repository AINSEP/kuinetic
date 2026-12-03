import type { ParameterSchema, ParamSpec, Timeline } from '../types.js'

/**
 * Shared `delay` schema for primitives that wait for a trigger before playing.
 *
 * Positional delays arrive through `params.timing`. Named delays reach a primitive only when
 * its schema declares `delay`. Parameter resolution fills in defaults, so `0ms` lets omitted
 * delays add no wait.
 *
 * Primitives that install listeners or observers at load also use this when playback starts
 * later in response to a trigger, such as a hover, an attribute change, or a reorder.
 */
export const TRIGGER_DELAY_PARAM: ParameterSchema = {
  delay: { type: 'time', default: '0ms', cssProperty: '--kui-delay' },
}

export const CSS_TIMING_PARAMETERS: ParameterSchema = {
  duration: { type: 'time', default: '600ms', cssProperty: '--kui-duration' },
  ...TRIGGER_DELAY_PARAM,
  ease: { type: 'easing', default: 'ease-out', cssProperty: '--kui-ease' },
  stagger: { type: 'time', default: '0ms', cssProperty: '--kui-stagger' },
}

/**
 * Accept every timeline for primitives that run independently of the composed timeline.
 * The compiler intersects timeline support across an element's primitives. The exhaustive list
 * lets an independent effect such as `background-media` coexist with a view-driven `parallax`.
 */
export const TIMELINE_AGNOSTIC: Timeline[] = ['time', 'view', 'scroll', 'pin']

export const AUTOPLAY_PARAM: ParamSpec = { type: 'time', default: '0s', cssProperty: '--kui-autoplay' }

export const HOVER_PARAM: ParamSpec = {
  type: 'keyword',
  default: 'pause',
  keywords: ['pause', 'none'],
  cssProperty: '--kui-hover',
}

export const TIME_SCALE_ATTR = 'data-kui-time-scale'
