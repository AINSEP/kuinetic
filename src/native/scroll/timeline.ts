import { SCROLL_PROGRESS_DESCRIPTOR } from '../../shared/scroll/mechanics.js'
import { normalizeStepCount, progressBetween, progressFrom } from '../../shared/scroll/progress.js'
import { viewRangeOffset } from '../../shared/scroll/range-geometry.js'
import { resolveAnimationRange, VIEW_RANGE_NAMES } from '../../shared/scroll/ranges.js'
import type { RangeEdge, ViewRangeName } from '../../shared/scroll/ranges.js'
import { PARALLAX_ROTATE_DESCRIPTOR, PARALLAX_SCALE_DESCRIPTOR, parallaxEndpoint } from '../../shared/scroll/tracks.js'
import type { EffectSpec, ParsedValue, Timeline } from '../../shared/types.js'
import type { ResolvedEffect } from '../compile/resolve.js'

export interface ScrollTimeline {
  kind: 'scroll' | 'view'
  axis?: 'x' | 'y'
  root: boolean
  range: [RangeEdge, RangeEdge]
}

interface Distance { value: number; unit: '%' | 'px' | 'vw' | 'vh' }

const DISTANCE = /^([+-]?(?:\d+(?:\.\d+)?|\.\d+))(px|%|vw|vh)?$/
const PERCENT = /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)%$/
const AXES = { x: 'x', inline: 'x', y: 'y', block: 'y' } as const

function rangeEdge(word: string, words: string[], named: boolean, fallback: number): RangeEdge | undefined {
  const name = word as ViewRangeName
  if (named && VIEW_RANGE_NAMES.includes(name)) {
    return { name, percent: PERCENT.test(words[0] ?? '') ? parseFloat(words.shift()!) : fallback }
  }
  if (PERCENT.test(word)) return { percent: parseFloat(word) }
}

function rangeOf(raw: string, kind: ScrollTimeline['kind']): ScrollTimeline['range'] | undefined {
  const [first, ...words] = raw.trim().split(/\s+/)
  const named = kind === 'view'
  const start = rangeEdge(first!, words, named, 0)
  if (!start) return undefined
  const end = words.length === 0 ? { name: start.name, percent: 100 } : rangeEdge(words.shift()!, words, named, 100)
  if (end && words.length === 0) return [start, end]
}

function scrollOptions(kind: ScrollTimeline['kind'], words: string[], range: string | undefined, warn: (message: string) => void): ScrollTimeline {
  const rootIndex = words.indexOf('root')
  const root = kind === 'scroll' && (rootIndex === 0 || rootIndex === 1)
  if (root) words.splice(rootIndex, 1)
  const axis = AXES[words[0] as keyof typeof AXES]
  if (axis) words.shift()
  const authored = resolveAnimationRange(range ?? words.join(' '), kind)
  const edges = rangeOf(authored, kind)
  if (edges) return { kind, axis, root, range: edges }
  warn(`timeline:${kind} cannot use range "${authored}" on native; using the default`)
  return { kind, axis, root, range: rangeOf(resolveAnimationRange(undefined, kind), kind)! }
}

/** Parse the native source and range from the existing declaration hoists. */
export function readTimeline(parsed: ParsedValue, warn: (message: string) => void): { timeline: Timeline; scroll?: ScrollTimeline } {
  const [head, ...words] = (parsed.timeline ?? 'time').trim().split(/\s+/)
  if (head !== 'scroll' && head !== 'view') return { timeline: head as Timeline }
  return { timeline: head, scroll: scrollOptions(head, words, parsed.range, warn) }
}

const PARALLAX_ALIASES: Readonly<Record<string, 'scale' | 'angle'>> = {
  [PARALLAX_SCALE_DESCRIPTOR.id]: 'scale',
  [PARALLAX_ROTATE_DESCRIPTOR.id]: 'angle',
}

export function foldScrollParams(spec: EffectSpec, primitive: string, warn: (message: string) => void): EffectSpec {
  const alias = PARALLAX_ALIASES[primitive]
  const folded = alias && parallaxEndpoint(alias, spec.params)
  if (!folded) return spec
  if (folded.conflict) warn(`"${spec.name}": ${folded.conflict}`)
  return { ...spec, params: folded.params }
}

export interface ProgressTrack { steps: number; page: boolean; distance?: Distance }

export function prepareProgress({ params, spec }: ResolvedEffect) {
  const match = DISTANCE.exec(params.distance!)
  const problems = []
  if (params.smooth === 'true') problems.push(`"${spec.name}": native scroll progress does not support smooth:true`)
  if (!match && params.distance) problems.push(`"${spec.name}": native scroll progress distance needs points, %, vw or vh`)
  const progress: ProgressTrack = {
    steps: normalizeStepCount(Number(params.steps)), page: params.page === 'true',
    distance: match ? { value: Number(match[1]), unit: (match[2] ?? 'px') as Distance['unit'] } : undefined,
  }
  return { progress, problems, channels: [...SCROLL_PROGRESS_DESCRIPTOR.channels] }
}

interface AxisMetrics { offset?: number; viewport: number; content: number; start: number; end: number }

export interface ScrollMetrics { x: AxisMetrics; y: AxisMetrics }

export interface ViewBounds { leading: number; size: number }

/** Logical scroll position includes the start inset. Android supplies physical horizontal offsets. */
export function scrollPosition(metrics: AxisMetrics, reverseOffset: boolean) {
  'worklet'
  const extent = metrics.content - metrics.viewport
  const offset = metrics.offset ?? (reverseOffset ? extent + metrics.start : -metrics.start)
  return {
    position: (reverseOffset ? extent - offset : offset) + metrics.start,
    extent: Math.max(0, extent + metrics.start + metrics.end),
  }
}

export function timelineProgress(timeline: ScrollTimeline, metrics: AxisMetrics, reverseOffset: boolean, bounds: ViewBounds | undefined): number {
  'worklet'
  const [start, end] = timeline.range
  if (timeline.kind === 'scroll') {
    const { position, extent } = scrollPosition(metrics, reverseOffset)
    return progressBetween(extent * start.percent / 100, extent * end.percent / 100, position)
  }
  if (!bounds) return 0
  const viewport = Math.max(0, metrics.viewport - metrics.start - metrics.end)
  return progressBetween(
    viewRangeOffset(start, viewport, bounds.size), viewRangeOffset(end, viewport, bounds.size),
    metrics.viewport - metrics.end - bounds.leading,
  )
}

export function sectionProgress(
  track: ProgressTrack, metrics: ScrollMetrics, { axis, reverseOffset, bounds }: {
    axis: 'x' | 'y'; reverseOffset: boolean; bounds?: ViewBounds
  },
): number {
  'worklet'
  const frame = metrics[axis]
  if (track.page) {
    const { position, extent } = scrollPosition(frame, reverseOffset)
    return progressBetween(0, extent, position)
  }
  if (!bounds) return 0
  const distance = track.distance
  const basis = { px: 1, '%': bounds.size / 100, vw: metrics.x.viewport / 100, vh: metrics.y.viewport / 100 }
  return progressFrom(bounds.leading - frame.start, distance ? distance.value * basis[distance.unit] : bounds.size)
}
