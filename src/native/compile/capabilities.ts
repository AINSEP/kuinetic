import { CHANNEL } from '../../shared/types.js'
import type { ResolvedEffect } from './resolve.js'

/**
 * Which shared channels a native host can drive today. Data, not a per-effect list: a channel
 * absent here (including any a third party registers) is unsupported. Row 8 maps channels to
 * styles and flips entries on.
 */
export const NATIVE_CHANNELS: Readonly<Record<string, boolean>> = {
  [CHANNEL.opacity]: true,
  [CHANNEL.translate]: true,
  [CHANNEL.scale]: true,
  [CHANNEL.rotate]: true,
  [CHANNEL.skew]: true,
  [CHANNEL.filter]: false,
  [CHANNEL.clip]: false,
  [CHANNEL.background]: false,
  [CHANNEL.color]: false,
  [CHANNEL.stroke]: false,
  [CHANNEL.text]: false,
}

/** `var()`, `calc()` and friends: values only a browser can evaluate. */
export const CSS_EXPRESSION = /\b(?:var|calc|env|min|max|clamp)\(/i

/**
 * What stops an effect running on native, one message per cause, naming the effect and the
 * parameter (or channel). Empty means supported now.
 */
export function unsupported(effect: ResolvedEffect): string[] {
  const { spec } = effect
  const named = { duration: spec.duration, delay: spec.delay, ease: spec.easing, at: spec.at, ...spec.params }
  const problems: string[] = []
  for (const [key, value] of Object.entries(named)) {
    if (value === undefined) continue
    if (key === 'target') {
      problems.push(`"${spec.name}": parameter "target" selects with CSS ("${value}"), which is browser-only; native targets are keyed parts`)
    } else if (CSS_EXPRESSION.test(value)) {
      problems.push(`"${spec.name}": parameter "${key}" is a CSS expression ("${value}"), which native cannot evaluate`)
    }
  }
  for (const channel of effect.primitive.channels) {
    if (NATIVE_CHANNELS[channel] !== true) problems.push(`"${spec.name}": channel "${channel}" has no native mapping yet`)
  }
  return problems
}
