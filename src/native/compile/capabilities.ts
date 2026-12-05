import type { ResolvedEffect } from './resolve.js'

/** `var()`, `calc()` and friends: values only a browser can evaluate. */
export const CSS_EXPRESSION = /\b(?:var|calc|env|min|max|clamp)\(/i

/**
 * Authored browser-only values that prevent binding, independently of the renderer family.
 */
export function browserOnlyValues(effect: ResolvedEffect): string[] {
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
  return problems
}
