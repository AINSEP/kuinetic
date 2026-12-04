import type { ParamSpec } from './types.js'

export const SCOPE_PARAM: ParamSpec = {
  type: 'keyword',
  default: '',
  cssProperty: '--kui-scope',
  keywords: ['self', 'page'],
}
