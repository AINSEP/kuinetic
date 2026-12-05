import { Children } from 'react'
import { processColor } from 'react-native'
import type { PathProps } from 'react-native-svg'
import {
  BAR_GROW_DESCRIPTOR, CHART_AREA_FILL_TRACK, CHART_BAR_GROW_TRACK, CHART_LINE_DRAW_TRACK,
  GRADIENT_STROKE_TRACK, LOGO_BUILD_TRACK, PATH_DRAW_DESCRIPTOR,
  SVG_DRAW_PRESET_DESCRIPTORS, authoredPathLength, chartAreaPath, chartBars, chartLinePath,
  chartPoints, parseChartValues, parseViewBox,
} from '../../shared/svg/draw.js'
import type { ChartBar, ViewBox } from '../../shared/svg/draw.js'
import type { PresetDescriptor, PrimitiveDescriptor } from '../../shared/motion/descriptors.js'
import type { ParameterSchema } from '../../shared/types.js'
import type { CompiledStep } from '../compile/types.js'
import { hasDrawablePath, preparePathGeometry } from '../path/geometry.js'
import type { KuiParts } from '../renderers.js'
import { morphMarks, morphPresets } from './morph.js'
import type { MorphMark } from './morph.js'

export interface SvgInputs {
  /** Four SVG viewBox numbers defining the artwork and the extent of its fill reveal. */
  viewBox: string
  /** Named paths and their paint. pathLength supplies an already measured length in SVG units. */
  paths?: Readonly<Record<string, PathProps & { d: string; pathLength?: number }>>
  /** Nonnegative chart data in display order, keyed by datum identity. */
  values?: readonly { readonly key: string; readonly value: number }[]
  /** The label painted along the text-path curve. */
  text?: string
}

export type PathPaint = { kind: 'dash'; length: number } | { kind: 'color'; colors: [string, string, string]; base: string }
export type FillPaint = { kind: 'fill'; horizontal: boolean; outline: boolean }
export type SvgMark =
  | MorphMark
  | { kind: 'path'; key: string; props: PathProps; paint: PathPaint | FillPaint }
  | { kind: 'bar'; key: string; bar: ChartBar; from: number }
  | { kind: 'logo'; key: string; poses: typeof LOGO_POSES }

export interface SvgTrack {
  box: ViewBox
  viewBox: string
  marks: SvgMark[]
}

export const svgPresets = new Set([...SVG_DRAW_PRESET_DESCRIPTORS.map(({ name }) => name), ...morphPresets])
const CHART_TRACKS = new Set([CHART_LINE_DRAW_TRACK.id, CHART_AREA_FILL_TRACK.id, CHART_BAR_GROW_TRACK.id])
const LOGO_POSES = LOGO_BUILD_TRACK.stops.map(({ declarations }) =>
  declarations.map(({ values }) => Number.parseFloat((values[0] as { literal: string }).literal)))

/** The web reads chart values before schema resolution and stroke colors from CSS variables. */
export function svgParameters({ preset, primitive }: { preset?: PresetDescriptor; primitive: PrimitiveDescriptor }): ParameterSchema {
  const params: ParameterSchema = {}
  if (preset?.track && CHART_TRACKS.has(preset.track)) params.values = { type: 'text', default: '', cssProperty: '' }
  if (primitive.id === PATH_DRAW_DESCRIPTOR.id) params.length = { ...PATH_DRAW_DESCRIPTOR.parameters.length!, default: '' }
  if (primitive.id === BAR_GROW_DESCRIPTOR.id) params.from = { ...BAR_GROW_DESCRIPTOR.parameters.from!, finite: true }
  const track = preset?.track
  if (track === GRADIENT_STROKE_TRACK.id) {
    const color = { type: 'color', default: '', cssProperty: '' } as const
    return { 'stroke-from': color, 'stroke-via': color, 'stroke-to': color }
  }
  return params
}

function gradientPaint(params: CompiledStep['params'], stroke: PathProps['stroke']): PathPaint {
  const base = typeof stroke === 'string' && processColor(stroke) != null ? stroke : '#176181'
  const colors = (['stroke-from', 'stroke-via', 'stroke-to'] as const).map((name) =>
    processColor(params[name]) != null ? params[name]! : base) as [string, string, string]
  return { kind: 'color', colors, base }
}

function drawLength(step: CompiledStep, d: string, pathLength?: number) {
  const authored = authoredPathLength(step.params.length!) ?? authoredPathLength(String(pathLength))
  if (authored === undefined) return preparePathGeometry(d, { warn() {} })?.length
  return hasDrawablePath(d) ? authored : undefined
}

function pathMark(
  step: CompiledStep, key: string, { pathLength, ...props }: NonNullable<SvgInputs['paths']>[string],
  problems: string[],
): SvgMark[] {
  const track = step.tracks[0]!.id
  const draw = step.primitive === PATH_DRAW_DESCRIPTOR.id && track !== GRADIENT_STROKE_TRACK.id
  const length = draw ? drawLength(step, props.d, pathLength) : undefined
  if (draw ? length === undefined : !hasDrawablePath(props.d)) {
    problems.push(`path "${key}" has invalid or empty SVG geometry`)
    return []
  }
  if (track === GRADIENT_STROKE_TRACK.id) return [{ kind: 'path', key, props, paint: gradientPaint(step.params, props.stroke) }]
  if (draw) return [{ kind: 'path', key, props, paint: { kind: 'dash', length: length! } }]
  return [{ kind: 'path', key, props, paint: { kind: 'fill', horizontal: track === CHART_AREA_FILL_TRACK.id, outline: step.params.outline === 'true' } }]
}

function chartMarks(step: CompiledStep, box: ViewBox, values: SvgInputs['values'], problems: string[]): SvgMark[] {
  const keyed = values ?? []
  const csv = step.params.values
  const numbers = parseChartValues(csv || keyed.map(({ value }) => String(value)).join(','))
  if (!numbers) {
    problems.push('chart values must be a nonempty set of finite, nonnegative numbers')
    return []
  }
  const points = chartPoints(box, numbers)
  if (step.primitive === BAR_GROW_DESCRIPTOR.id) {
    const from = Number(step.params.from)
    return chartBars(box, points).map((bar, index) => ({
      kind: 'bar', key: csv ? String(index) : keyed[index]!.key, bar, from,
    }))
  }
  if (step.tracks[0]!.id === CHART_AREA_FILL_TRACK.id) {
    return [{ kind: 'path', key: 'area', props: { d: chartAreaPath(box, points), fill: '#9bd5e6' },
      paint: { kind: 'fill', horizontal: true, outline: false } }]
  }
  const d = chartLinePath(points)
  const length = authoredPathLength(step.params.length!) ??
    (preparePathGeometry(d, { warn() {} })?.length ?? 0)
  return [{ kind: 'path', key: 'line', props: { d, stroke: '#176181', strokeWidth: 2 },
    paint: { kind: 'dash', length } }]
}

function marksFor(step: CompiledStep, svg: SvgInputs, { box, parts }: { box: ViewBox; parts?: KuiParts }, problems: string[]): SvgMark[] {
  const track = step.tracks[0]!.id
  if (CHART_TRACKS.has(track) && (step.params.values || svg.values || track === CHART_BAR_GROW_TRACK.id)) {
    return chartMarks(step, box, svg.values, problems)
  }
  if (track === LOGO_BUILD_TRACK.id) {
    return Object.entries(parts ?? {}).flatMap(([key, part]) =>
      Children.toArray(part).length ? [{ kind: 'logo', key, poses: LOGO_POSES }] : [])
  }
  return Object.entries(svg.paths ?? {}).flatMap(([key, path]) => pathMark(step, `path:${key}`, path, problems))
}

export function bindSvg(step: CompiledStep, svg: SvgInputs | undefined, parts: KuiParts | undefined, problems: string[]): SvgTrack | undefined {
  const box = svg && parseViewBox(svg.viewBox)
  if (!box) {
    problems.push('inputs.svg requires a valid viewBox')
    return undefined
  }
  const marks = morphPresets.has(step.effect) ? morphMarks(step, svg!, problems) : marksFor(step, svg!, { box, parts }, problems)
  if (marks.length > 0) return { box, viewBox: svg!.viewBox, marks }
  if (problems.length === 0) problems.push(step.tracks[0]?.id === LOGO_BUILD_TRACK.id ? 'requires keyed SVG parts' : 'requires SVG path artwork')
}
