import type { JavascriptPrimitiveDescriptor, PresetDescriptor } from '../motion/descriptors.js'
import { TRIGGER_DELAY_PARAM } from '../timing/parameters.js'
import { SUBTREE_CHANNEL } from '../types.js'
import type { ParameterSchema } from '../types.js'
import { MAX_COUNT_DECIMALS } from './format.js'

const DURATION_PROPERTY = '--kui-duration'

const countParams: ParameterSchema = {
  duration: { type: 'time', default: '1600ms', cssProperty: DURATION_PROPERTY },
  ...TRIGGER_DELAY_PARAM,
  ease: { type: 'easing', default: '', cssProperty: '--kui-ease' },
  from: { type: 'number', default: '0', cssProperty: '--kui-from' },
  to: { type: 'number', default: '100', cssProperty: '--kui-to' },
  decimals: {
    type: 'number',
    default: '',
    cssProperty: '--kui-decimals',
    integer: true,
    minimum: 0,
    maximum: MAX_COUNT_DECIMALS,
  },
  format: {
    type: 'keyword',
    default: 'number',
    cssProperty: '--kui-format',
    keywords: ['number', 'currency', 'percent', 'compact'],
  },
  currency: { type: 'text', default: 'USD', cssProperty: '--kui-currency' },
}

const odometerParams: ParameterSchema = {
  attribute: { type: 'text', default: '', cssProperty: '--kui-odometer-attribute' },
  duration: { type: 'time', default: '1600ms', cssProperty: DURATION_PROPERTY },
  ...TRIGGER_DELAY_PARAM,
  from: { type: 'number', default: '0', cssProperty: '--kui-from' },
  to: { type: 'number', default: '100', cssProperty: '--kui-to' },
}

const countLifecycle = {
  channels: ['content', SUBTREE_CHANNEL],
  timelines: ['time'],
  activations: ['load', 'enter', 'hover', 'focus', 'click', 'manual'],
  reducedMotion: 'shorten',
} as const

export const COUNT_DESCRIPTOR: JavascriptPrimitiveDescriptor = {
  id: 'count',
  ...countLifecycle,
  parameters: countParams,
  defaultActivation: 'enter',
  perfClass: 'dom-transform',
}

export const ODOMETER_DESCRIPTOR: JavascriptPrimitiveDescriptor = {
  id: 'count-odometer',
  ...countLifecycle,
  parameters: odometerParams,
  defaultActivation: 'enter',
  perfClass: 'layout',
}

export const NUMBER_TOKENS_DESCRIPTOR: JavascriptPrimitiveDescriptor = {
  id: 'number-tokens',
  ...countLifecycle,
  parameters: {
    attribute: { type: 'text', default: 'data-value', cssProperty: '--kui-number-attribute' },
    duration: { type: 'time', default: '400ms', cssProperty: DURATION_PROPERTY },
    ...TRIGGER_DELAY_PARAM,
    ease: { type: 'easing', default: 'ease-out', cssProperty: '--kui-ease' },
  },
  defaultActivation: 'load',
  perfClass: 'layout',
}

export const COUNT_PRESET_DESCRIPTORS: readonly PresetDescriptor[] = [
  { name: 'number-formatting', primitive: 'number-tokens' },
  { name: 'count-up', primitive: 'count', params: { from: '0', to: '100' }, cloak: true },
  { name: 'count-down', primitive: 'count', params: { from: '100', to: '0' }, cloak: true },
  {
    name: 'count-currency',
    primitive: 'count',
    params: { from: '0', to: '4820', format: 'currency', currency: 'USD' },
    cloak: true,
  },
  {
    name: 'count-percent',
    primitive: 'count',
    params: { from: '0', to: '0.82', format: 'percent' },
    cloak: true,
  },
  {
    name: 'count-compact',
    primitive: 'count',
    params: { from: '0', to: '128400', format: 'compact' },
    cloak: true,
  },
  { name: 'odometer-roll', primitive: 'count-odometer', params: { from: '0', to: '4820' }, cloak: true },
]
