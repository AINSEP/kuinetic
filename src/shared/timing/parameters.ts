import type { ParameterSchema, ParamSpec, Timeline } from '../types.js'

export const TRIGGER_DELAY_PARAM: ParameterSchema = {
  delay: { type: 'time', default: '0ms', cssProperty: '--kui-delay' },
}

export const CSS_TIMING_PARAMETERS: ParameterSchema = {
  duration: { type: 'time', default: '600ms', cssProperty: '--kui-duration' },
  ...TRIGGER_DELAY_PARAM,
  ease: { type: 'easing', default: 'ease-out', cssProperty: '--kui-ease' },
  stagger: { type: 'time', default: '0ms', cssProperty: '--kui-stagger' },
}

export const TIMELINE_AGNOSTIC: Timeline[] = ['time', 'view', 'scroll', 'pin']

export const AUTOPLAY_PARAM: ParamSpec = { type: 'time', default: '0s', cssProperty: '--kui-autoplay' }

export const HOVER_PARAM: ParamSpec = {
  type: 'keyword',
  default: 'pause',
  keywords: ['pause', 'none'],
  cssProperty: '--kui-hover',
}

export const TIME_SCALE_ATTR = 'data-kui-time-scale'
