import type { ParameterSchema } from '../../core/types.js'
import type { TrackDescriptor, TrackStop, TrackValue } from '../../shared/motion/descriptors.js'
import { REVEAL_TRACKS, REVEAL_DESCRIPTOR, SCALE_DESCRIPTOR, ZOOM_IN_TRACK } from '../../shared/motion/entrances.js'

/**
 * The web's rendering of a shared track: CSS syntax, custom-property names and gate fallbacks.
 *
 * A `TrackDescriptor` says which properties move and which parameters they read. Everything that
 * makes it a stylesheet lives here: the `var()` wrapper with the parameter's default as the
 * fallback, and the extra `--kui-gate-distance` indirection a travel distance gets so a breakpoint
 * gate can rescale it (see `breakpoints.ts`'s `gatedAnimationName`).
 */

/** Custom properties that carry a travel distance, and so read through the gate indirection first. */
const GATED_PROPERTIES: ReadonlySet<string> = new Set(['--kui-distance'])

/** The web's inline direction: `:dir(rtl)` sets `--kui-dir` to -1 (see `base.css`). */
const INLINE_DIRECTION = 'var(--kui-dir, 1)'

function gateProperty(cssProperty: string): string {
  return cssProperty.replace('--kui-', '--kui-gate-')
}

function valueCss(value: TrackValue, parameters: ParameterSchema): string {
  if ('literal' in value) return value.literal
  const spec = parameters[value.param]
  if (!spec) throw new Error(`track reads unknown parameter "${value.param}"`)
  const read = `var(${spec.cssProperty}, ${spec.default})`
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
  return {
    ...Object.fromEntries(REVEAL_TRACKS.map((track) => [track.id, trackKeyframesCss(track, REVEAL_DESCRIPTOR.parameters)])),
    [ZOOM_IN_TRACK.id]: trackKeyframesCss(ZOOM_IN_TRACK, SCALE_DESCRIPTOR.parameters),
  }
}
