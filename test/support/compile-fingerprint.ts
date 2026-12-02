import { createHash } from 'node:crypto'
import { compileTargets } from '../../src/core/compile.js'
import { parse } from '../../src/core/parse.js'
import type { Registry } from '../../src/core/registry.js'

/**
 * Sources compiled in addition to every registered name: multi-segment shapes that exercise the
 * resolve -> gate/playback -> sequence -> partition order and the hoist scoping.
 */
export const FINGERPRINT_SOURCES: readonly string[] = [
  'fade-up 600ms, blur-in target:h1 400ms at:-200ms',
  'fade-up 400ms repeat:3, blur-in at:after',
  'glow-pulse 400ms repeat:infinite, blur-in at:after',
  'flip-card trigger:hover, parallax-scale target:video timeline:view, pop target:.yt-play',
  'fade-up 200ms distance:20px, fade-up 300ms at:after distance:45px',
  'fade-up 400ms on:enter, zoom-in 250ms at:with',
]

function replacer(_key: string, value: unknown): unknown {
  if (value instanceof Map) return { map: [...value.entries()] }
  if (value instanceof Set) return { set: [...value] }
  if (typeof value === 'function') return 'fn'
  return value
}

/**
 * One stable digest of what the compiler produces for the whole catalog, under both a time and a
 * view timeline. Any behavioural drift while code moves between `core` and `shared` changes it.
 */
export function compileFingerprint(registry: Registry): string {
  const hash = createHash('sha256')
  const sources = [...registry.names(), ...FINGERPRINT_SOURCES]
  for (const timeline of ['time', 'view'] as const) {
    for (const source of sources) {
      const document = compileTargets(parse(source), registry, timeline)
      hash.update(`${timeline}|${source}|${JSON.stringify(document, replacer)}\n`)
    }
  }
  return hash.digest('hex')
}
