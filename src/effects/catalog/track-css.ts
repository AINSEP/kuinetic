import { MOTION_PATH_TRACK_SETS } from '../../shared/path/motion-path.js'
import type { ParameterSchema } from '../../core/types.js'
import type { TrackDescriptor, TrackSet, TrackStop, TrackValue } from '../../shared/motion/descriptors.js'
import { BLUR_TRACK_SETS, MEDIA_FILTER_TRACK_SETS } from '../../shared/motion/filters.js'
import { BURST_TRACK_SETS } from '../../shared/motion/bursts.js'
import { AMBIENT_TRACK_SETS } from '../../shared/motion/ambient.js'
import { FEEDBACK_TRACK_SETS } from '../../shared/motion/feedback.js'
import { HOVER_COMPACT_TRACK_SETS, SPLIT_FLAP_TRACK_SETS, TRAIL_TRACK_SETS } from '../../shared/motion/hover.js'
import { LOOP_TRACK_SETS } from '../../shared/motion/loops.js'
import { DIRECTION_REVEAL_DESCRIPTOR, DIRECTION_REVEAL_TRACK, REVEAL_TRACKS, REVEAL_DESCRIPTOR } from '../../shared/motion/entrances.js'
import { METER_TRACK_SETS } from '../../shared/motion/meters.js'
import { MEDIA_TRACK_SETS } from '../../shared/motion/media.js'
import { WIPE_TRACK_SETS } from '../../shared/motion/reveals.js'
import { ROTATION_TRACK_SETS } from '../../shared/motion/rotation.js'
import { SCALE_TRACK_SETS } from '../../shared/motion/scale.js'
import { SCROLL_TRACK_SETS } from '../../shared/scroll/tracks.js'
import { PLAYBACK_TRACK_SETS } from '../../shared/text/playback.js'
import { SPLIT_TRACK_SETS } from '../../shared/text/reveal.js'
import { TEXT_TRACK_SETS } from '../../shared/text/tracks.js'
import { NAV_TRACK_SETS } from '../../shared/motion/navigation.js'
import { FORMS_TRACK_SETS } from '../../shared/forms/descriptors.js'
import { LOGO_ASSEMBLE_DESCRIPTOR, SVG_DRAW_TRACK_SETS } from '../../shared/svg/draw.js'
import { CURTAIN_TRACKS } from '../../shared/transitions/curtain.js'
import { WARP_TRACKS } from '../../shared/showcase/slides.js'
import { VIEW_TRANSITION_TRACKS } from '../../shared/transitions/view.js'
import { THREE_D_TRACK_SETS } from '../../shared/geometry/three-d/scenes.js'
import { generatedTweenBlocks, generatedTweenGeometrySlots } from '../tween/css.js'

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
const GATED_PROPERTIES: ReadonlySet<string> = new Set(['--kui-distance', '--kui-from-angle', '--kui-bar-from'])

/** The web's inline direction: `:dir(rtl)` sets `--kui-dir` to -1 (see `base.css`). */
const INLINE_DIRECTION = 'var(--kui-dir, 1)'

function gateProperty(cssProperty: string): string {
  return cssProperty.replace('--kui-', '--kui-gate-')
}

function valueCss(value: TrackValue, parameters: ParameterSchema): string {
  if ('literal' in value) return value.literal
  if ('list' in value) return value.list.map((item) => valueCss(item, parameters)).join(' ')
  if ('fn' in value) return `${value.fn}(${valueCss(value.arg, parameters)})`
  return parameterCss(value, parameters)
}

function parameterCss(value: Extract<TrackValue, { param: string }>, parameters: ParameterSchema): string {
  const spec = parameters[value.param]
  if (!spec) throw new Error(`track reads unknown parameter "${value.param}"`)
  const read = `var(${spec.cssProperty}, ${value.fallback ?? spec.default})`
  const gated = GATED_PROPERTIES.has(spec.cssProperty) ? `var(${gateProperty(spec.cssProperty)}, ${read})` : read
  const factors = [gated, ...(value.logical ? [INLINE_DIRECTION] : []), ...(value.scale === undefined ? [] : [String(value.scale)]), ...(value.negate ? ['-1'] : [])]
  return factors.length > 1 ? `calc(${factors.join(' * ')})` : gated
}

const pointCss = (point: number | 'from' | 'to'): string => (typeof point === 'number' ? `${point}%` : point)

/** `from`/`to` verbatim; a percentage, or a list of points (one per line, as the stylesheets write it). */
function selectorCss(at: TrackStop['at']): string {
  if (typeof at === 'string') return at
  if (typeof at === 'number') return `${at}%`
  return at.map(pointCss).join(',\n    ')
}

/** A list of percentages on one line (`15%, 55%`), as `interaction.css` writes the shared stops. */
function flatSelectorCss(at: TrackStop['at']): string {
  return typeof at === 'object' ? at.map(pointCss).join(', ') : selectorCss(at)
}

function stopCss(stop: TrackStop, parameters: ParameterSchema, selectorOf = selectorCss): string {
  const selector = selectorOf(stop.at)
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

/** {@link trackKeyframesCss} with a stop list kept on one line, the shape `interaction.css` writes. */
const trackKeyframesFlatCss: typeof trackKeyframesCss = (track, parameters) =>
  `  @keyframes ${track.id} {\n${track.stops.map((stop) => stopCss(stop, parameters, flatSelectorCss)).join('\n')}\n  }`

/**
 * One track as the single-line `@keyframes` block `media.css` writes its wipes in:
 * `@keyframes kui-wipe-up { from { --kui-wipe-progress: 0%; } to { --kui-wipe-progress: 100%; } }`.
 * Same stops and values as {@link trackKeyframesCss}; only the whitespace differs, and whitespace
 * is part of the shipped bytes.
 */
export function trackKeyframesInlineCss(track: TrackDescriptor, parameters: ParameterSchema): string {
  const stops = track.stops.map((stop) => {
    const body = stop.declarations
      .map(({ property, values }) => `${property}: ${values.map((value) => valueCss(value, parameters)).join(' ')};`)
      .join(' ')
    return `${selectorCss(stop.at)} { ${body} }`
  })
  return `  @keyframes ${track.id} { ${stops.join(' ')} }`
}

/**
 * `media.css` writes two of its filter blocks across lines with one line per stop, a third shape
 * between {@link trackKeyframesCss} and {@link trackKeyframesInlineCss}; whitespace is shipped bytes.
 */
export function trackKeyframesCompactCss(track: TrackDescriptor, parameters: ParameterSchema): string {
  const stops = track.stops.map((stop) => {
    const body = stop.declarations
      .map(({ property, values }) => `${property}: ${values.map((value) => valueCss(value, parameters)).join(' ')};`)
      .join(' ')
    return `    ${flatSelectorCss(stop.at)} { ${body} }`
  })
  return `  @keyframes ${track.id} {\n${stops.join('\n')}\n  }`
}

/** Tracks `media.css` writes in the compact multi-line shape; every other media track is one line. */
const COMPACT_MEDIA_TRACKS: ReadonlySet<string> = new Set([
  'kui-blur-up',
  'kui-duotone-hover',
  'kui-wipe-diagonal',
  'kui-mask-reveal',
  'kui-ken-burns',
  'kui-ken-burns-out',
  'kui-image-parallax-frame',
  'kui-lightbox-open',
])

const renderMediaTrack: typeof trackKeyframesCss = (track, parameters) =>
  (COMPACT_MEDIA_TRACKS.has(track.id) ? trackKeyframesCompactCss : trackKeyframesInlineCss)(track, parameters)

function blocksOf(sets: readonly TrackSet[], render: typeof trackKeyframesCss): Record<string, string> {
  return Object.fromEntries(
    sets.flatMap(({ primitive, tracks }) =>
      tracks.map((track) => [track.id, render(track, primitive.parameters)] as const),
    ),
  )
}

/**
 * Every shared track whose CSS is generated into `entrance.css`, by keyframe ident, each rendered
 * against the parameters of the primitive that plays it. `scripts/generate-preset-css.mjs`
 * splices these into the stylesheet at the position the hand-written block used to occupy.
 */
export function generatedKeyframeBlocks(): Record<string, string> {
  return blocksOf(
    [
      { primitive: REVEAL_DESCRIPTOR, tracks: REVEAL_TRACKS },
      { primitive: DIRECTION_REVEAL_DESCRIPTOR, tracks: [DIRECTION_REVEAL_TRACK] },
      ...SCALE_TRACK_SETS,
      ...ROTATION_TRACK_SETS,
      ...BLUR_TRACK_SETS,
    ],
    trackKeyframesCss,
  )
}

/**
 * Every stylesheet that holds generated keyframes, with the blocks to splice into it in place.
 * Data, so a new target is one more row here and no change to the generator.
 */
export function generatedKeyframeTargets(): Array<{ file: string; blocks: Record<string, string>; geometrySlots?: string[] }> {
  return [
    { file: 'src/css/entrance.css', blocks: generatedKeyframeBlocks() },
    { file: 'src/css/ambient.css', blocks: blocksOf([...LOOP_TRACK_SETS, ...AMBIENT_TRACK_SETS], trackKeyframesCss) },
    { file: 'src/css/media.css', blocks: blocksOf([...WIPE_TRACK_SETS, ...MEDIA_FILTER_TRACK_SETS, ...MEDIA_TRACK_SETS], renderMediaTrack) },
    { file: 'src/css/tween.css', blocks: generatedTweenBlocks(), geometrySlots: generatedTweenGeometrySlots() },
    { file: 'src/css/feedback.css', blocks: blocksOf([...FEEDBACK_TRACK_SETS, ...BURST_TRACK_SETS], trackKeyframesCss) },
    { file: 'src/css/text.css', blocks: blocksOf([...TEXT_TRACK_SETS, ...SPLIT_TRACK_SETS, ...PLAYBACK_TRACK_SETS], trackKeyframesCss) },
    // Last, so no earlier index shifts. `numbers.css` writes each stop on one line.
    { file: 'src/css/numbers.css', blocks: blocksOf(METER_TRACK_SETS, trackKeyframesCompactCss) },
    // Also last. `scroll.css` writes each stop across lines, the entrance shape.
    { file: 'src/css/scroll.css', blocks: blocksOf(SCROLL_TRACK_SETS, trackKeyframesCss) },
    // Also last. `interaction.css` writes the icon family and the shine/beam one line per stop, the
    // flap in the entrance shape, and the trail photo in it with a stop list on one line.
    {
      file: 'src/css/interaction.css',
      blocks: {
        ...blocksOf(HOVER_COMPACT_TRACK_SETS, trackKeyframesCompactCss),
        ...blocksOf(SPLIT_FLAP_TRACK_SETS, trackKeyframesCss),
        ...blocksOf(TRAIL_TRACK_SETS, trackKeyframesFlatCss),
      },
    },
    // Also last. `forms.css` writes each stop across lines, the entrance shape.
    { file: 'src/css/forms.css', blocks: blocksOf(FORMS_TRACK_SETS, trackKeyframesCss) },
    // Also last. `navigation.css` writes each stop across lines, the entrance shape.
    { file: 'src/css/navigation.css', blocks: blocksOf(NAV_TRACK_SETS, trackKeyframesCss) },
    // Also last. `svg.css` writes the draws, fills and bar one line per stop, the logo build in the
    // entrance shape.
    {
      file: 'src/css/svg.css',
      blocks: {
        ...blocksOf(SVG_DRAW_TRACK_SETS.filter(({ primitive }) => primitive !== LOGO_ASSEMBLE_DESCRIPTOR), trackKeyframesCompactCss),
        ...blocksOf(SVG_DRAW_TRACK_SETS.filter(({ primitive }) => primitive === LOGO_ASSEMBLE_DESCRIPTOR), trackKeyframesCss),
      },
    },
    // Last again. `view-transitions.css` nests its keyframes inside `@supports`, two spaces deeper
    // than every other stylesheet, so each block is indented to match (the splice re-anchors on
    // that indent). Only the `@keyframes` are generated; the `::view-transition-*` rules stay
    // hand-written. The sideways slide writes each stop on one line, the rest in the entrance shape.
    {
      file: 'src/css/view-transitions.css',
      blocks: Object.fromEntries(
        VIEW_TRANSITION_TRACKS.map((track) => {
          const render = track.id.startsWith('kui-vt-slide-x') ? trackKeyframesCompactCss : trackKeyframesCss
          return [track.id, render(track, {}).replaceAll('\n', '\n  ')] as const
        }),
      ),
    },
    // Last again. `curtains.css` writes each panel motion on one line, the shape `media.css` gives its wipes.
    {
      file: 'src/css/curtains.css',
      blocks: Object.fromEntries(CURTAIN_TRACKS.map((track) => [track.id, trackKeyframesInlineCss(track, {})] as const)),
    },
    // Last again. `showcase.css` writes each warp stop on one line.
    {
      file: 'src/showcase/showcase.css',
      blocks: Object.fromEntries(WARP_TRACKS.map((track) => [track.id, trackKeyframesCompactCss(track, {})] as const)),
    },
    // Last again. `three-d.css` writes each stop across lines, the entrance shape.
    { file: 'src/css/three-d.css', blocks: blocksOf(THREE_D_TRACK_SETS, trackKeyframesCss) },
    { file: 'src/css/motion-path.css', blocks: blocksOf(MOTION_PATH_TRACK_SETS, trackKeyframesCss) },
  ]
}
