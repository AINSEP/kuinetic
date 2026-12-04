import { ADVANCED_TIER_CATALOG, DEFAULT_TIER_CATALOG, THREE_D_TIER_CATALOG } from '../shared/catalog/index.js'
import type { ParsedValue } from '../shared/types.js'

/** Where native diagnostics go. Same shape as the web reporter's `warn`. */
export interface Reporter {
  warn(message: string): void
}

/** The default sink: `console.warn` with a `kuinetic:` prefix. */
export const consoleReporter: Reporter = {
  warn(message) {
    console.warn(`kuinetic: ${message}`)
  },
}

let known: ReadonlySet<string> | undefined

/** Every effect name the shared catalogs declare: primitive ids and preset names. Built on first use. */
function knownEffects(): ReadonlySet<string> {
  known ??= new Set(
    [DEFAULT_TIER_CATALOG, ADVANCED_TIER_CATALOG, THREE_D_TIER_CATALOG].flatMap((tier) => [
      ...tier.primitives.map((primitive) => primitive.id),
      ...tier.presets.map((preset) => preset.name),
    ]),
  )
  return known
}

/**
 * The messages a parsed declaration owes the developer: the parser's own warnings, then one per
 * effect name the shared catalog does not know.
 */
export function diagnose(parsed: ParsedValue): string[] {
  const names = knownEffects()
  const unknown = parsed.specs.filter((spec) => !names.has(spec.name)).map((spec) => `unknown effect "${spec.name}"`)
  return [...parsed.warnings, ...unknown]
}
