import type { ParamSpec } from '../types.js'

export const DECK_LIGHTBOX_PARAM: ParamSpec = {
  type: 'keyword',
  default: 'false',
  cssProperty: '--kui-deck-lightbox',
  keywords: ['true', 'false'],
}

export const DECK_CONTROLS_PARAM: ParamSpec = {
  type: 'keyword', default: 'none', cssProperty: '--kui-controls',
  keywords: ['none', 'dots', 'arrows', 'auto', 'thumbs', 'pause'],
}

export const GLIDE_ATTR = 'data-kui-deck-glide'
