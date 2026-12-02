import type { ParameterSchema } from '../../core/types.js'
import type { TrackDescriptor, TrackSet, TrackStop, TrackValue } from '../../shared/motion/descriptors.js'
import { REVEAL_TRACKS, REVEAL_DESCRIPTOR } from '../../shared/motion/entrances.js'
import { ROTATION_TRACK_SETS } from '../../shared/motion/rotation.js'
import { SCALE_TRACK_SETS } from '../../shared/motion/scale.js'

/**
 * The web's rendering of a shared track: CSS syntax, custom-property names and gate fallbacks.
 *
 * A `TrackDescriptor` says which properties move and which parameters they read. Everything that
 * makes it a stylesheet lives here: the `var()` wrapper with the parameter's default as the
 * fallback, and the extra `--kui-gate-distance` indirection a travel distance gets so a breakpoint
 * gate can rescale it (see `breakpoints.ts`'s `gatedAnimationName`).
 */

/**
 * Custom properties that carry a travel distance or a start angle, and so read through the gate
 * indirection first: `ready-gates.css` zeroes them while an entrance waits, so a deferred flip is
 * not parked edge-on (a zero-area box that never activates) nor a deferred roll parked displaced.
 */
const GATED_PROPERTIES: ReadonlySet<string> = new Set(['--kui-distance', '--kui-from-angle'])

/** The web's inline direction: `:dir(rtl)` sets `--kui-dir` to -1 (see `base.css`). */
const INLINE_DIRECTION = 'var(--kui-dir, 1)'

function gateProperty(cssProperty: string): string {
  return cssProperty.replace('--kui-', '--kui-gate-')
}

function valueCss(value: TrackValue, parameters: ParameterSchema): string {
  if ('literal' in value) return value.literal
  if ('fn' in value) return `${value.fn}(${valueCss(value.arg, parameters)})`
  const spec = parameters[value.param]
  if (!spec) throw new Error(`track reads unknown parameter "${value.param}"`)
  const read = `var(${spec.cssProperty}, ${value.fallback ?? spec.default})`
  const gated = GATED_PROPERTIES.has(spec.cssProperty) ? `var(${gateProperty(spec.cssProperty)}, ${read})` : read
  const factors = [gated, ...(value.logical ? [INLINE_DIRECTION] : []), ...(value.negate ? ['-1'] : [])]
  return factors.length > 1 ? `calc(${factors.join(' * ')})` : gated
}

function stopCss(stop: TrackStop, parameters: ParameterSchema): string {
  const selector = typeof stop.at === 'number' ? `${stop.at}%` : stop.at
  const lines = stop.declarations.map(
    ({ property, values }) => `      ${property}: ${values.map((value) => valueCss(value, parameters)).join(' ')};`,
  )
  return `    ${selector} {\n${lines.join('\n')}\n    }`
}

/**
 * One track as a `@keyframes` block, indented the way `entrance.css` writes it inside
 * `@layer kui.effects`. A stop the track leaves out is left out here too.
 *
 * @complexity O(s * d) time in stops and declarations; O(output) space.
 * @overallScore 100
 */
export function trackKeyframesCss(track: TrackDescriptor, parameters: ParameterSchema): string {
  const stops = track.stops.map((stop) => stopCss(stop, parameters))
  return `  @keyframes ${track.id} {\n${stops.join('\n')}\n  }`
}

/**
 * Every shared track whose CSS is generated, by keyframe ident, each rendered against the
 * parameters of the primitive that plays it. `scripts/generate-preset-css.mjs` splices these into
 * `entrance.css` at the position the hand-written block used to occupy.
 */
export function generatedKeyframeBlocks(): Record<string, string> {
  const sets: readonly TrackSet[] = [{ primitive: REVEAL_DESCRIPTOR, tracks: REVEAL_TRACKS }, ...SCALE_TRACK_SETS, ...ROTATION_TRACK_SETS]
  return Object.fromEntries(
    sets.flatMap(({ primitive, tracks }) =>
      tracks.map((track) => [track.id, trackKeyframesCss(track, primitive.parameters)] as const),
    ),
  )
}
