import { useMemo } from 'react'
import { I18nManager, StyleSheet } from 'react-native'
import type { StyleProp, ViewStyle } from 'react-native'
import { interpolateColor, useAnimatedStyle } from 'react-native-reanimated'
import type { SharedValue } from 'react-native-reanimated'
import type { DragRange } from '../shared/gesture/drag.js'
import type { CompiledDeclaration } from './compile/index.js'
import { REST } from './compile/styles.js'
import type { StyleChannel, StyleChannelTrack, StyleTrack } from './compile/types.js'
import { useDevice } from './device.js'
import { panTransform } from './gesture/pan.js'
import type { PanOptions, PanState } from './gesture/pan.js'
import { touchTransform } from './interaction/touch.js'
import type { useTouchPaint } from './interaction/touch.js'
import { pressProgress, shadowAt } from './interaction/tracks.js'
import { pathTransform } from './path/travel.js'
import type { PaintedPath } from './path/travel.js'
import type { StepSample } from './playhead/sample.js'

/**
 * The style renderer. `styleSet` runs once on the JS thread and keeps each live step's style track
 * with what the worklet needs to compose it; `styleAt` is the worklet that turns the playhead's
 * per-step samples into one RN style. Path offset comes first, followed by the individual
 * transform properties (translate, rotate, scale) and the author's own `transform` entries.
 */

/** One live step: where its sample sits in the playhead, and how it composes. */
export interface StyleStep {
  /** Position in the compiled steps, which is the position in `samples`. */
  step: number
  infinite: boolean
  additive: boolean
  track: StyleTrack
}

/** The host's own style, as plain data, for the ends a track leaves open. */
export interface StyleBase {
  opacity: number
  transform: object[]
  origin?: ViewStyle['transformOrigin']
  boxShadow?: ViewStyle['boxShadow']
}

/** The live steps of a compiled declaration that paint something. */
export function styleSet(compiled: CompiledDeclaration | undefined): StyleStep[] {
  return (compiled?.steps ?? []).flatMap((step, i) => (((step.renderer === 'style' && (step.style.channels.length > 0 || step.style.origin || step.style.path)) || step.renderer === 'interaction')
    ? [{ step: i, infinite: step.repeat === 'infinite', additive: step.composite === 'add', track: step.style }]
    : []))
}

/** What a host's `style` prop owes the renderer: its opacity and its transform entries. */
export function baseOf(style: StyleProp<object>): StyleBase {
  const flat = StyleSheet.flatten(style) as ViewStyle | undefined
  const pivot = flat?.transformOrigin
  const origin = typeof pivot === 'string' || Array.isArray(pivot) ? pivot : undefined
  return { opacity: flat?.opacity ?? 1, transform: Array.isArray(flat?.transform) ? flat.transform : [], origin, boxShadow: flat?.boxShadow }
}

/** The inline direction: +1 left-to-right, -1 right-to-left. */
export const inlineDirection = (): 1 | -1 => (I18nManager.getConstants().isRTL ? -1 : 1)

/** A channel's value at eased `progress`; an end the track omits is `base`. Extrapolates past 0 and 1 (springs, back curves). */
function valueAt(track: StyleChannelTrack, progress: number, base: number, dir: number): number {
  'worklet'
  const points = track.stops.map((s) => ({ at: s.at, value: s.inline ? s.value * dir : s.value }))
  if (points[0]!.at > 0) points.unshift({ at: 0, value: base })
  if (points[points.length - 1]!.at < 1) points.push({ at: 1, value: base })
  let i = 1
  while (i < points.length - 1 && progress > points[i]!.at) i += 1
  const a = points[i - 1]!
  const b = points[i]!
  return a.value + ((b.value - a.value) * (progress - a.at)) / (b.at - a.at)
}

/** Fold one step's value into the running channel value: replace, or add (shared marks only translate-like channels additive). */
function fold(running: number | undefined, value: number, additive: boolean): number {
  'worklet'
  return additive && running !== undefined ? running + value : value
}

export interface StyleInput {
  /**
   * Reduced motion under OS preference. `crossfade`: the steps' own motion is replaced by an opacity
   * fade over the whole run. `disable`: web's `[data-kui-rm='disable']` forces opacity, translate,
   * scale and rotate back to none, so the host paints its own style.
   */
  reduced?: 'crossfade' | 'disable'
  steps: StyleStep[]
  base: StyleBase
  dir: number
  paths?: (PaintedPath | undefined)[]
  interaction?: { input: SharedValue<number>; mixed: boolean }
}

interface RunningValue {
  value: number | string
  unit: string
  tween: boolean
}
type Running = Partial<Record<StyleChannel, RunningValue>>

/** Tween intervals already have both endpoints when bound. */
function tweenValue(channel: StyleChannelTrack, sample: StepSample, perspective: number): RunningValue {
  'worklet'
  const [interval, progress] = sample.groups?.[channel.group!] ?? [0, 0]
  const from = channel.stops[interval]!.value
  const to = channel.stops[interval + 1]!.value
  const value = from + (to - from) * progress
  // Project one flat host, clamping one point in front of the camera plane.
  const projected = channel.channel === 'translateZ' ? perspective / Math.max(1, perspective - value) : value
  const output = channel.unit === 'color' ? interpolateColor(progress, [0, 1], [from, to], 'RGB', { gamma: 1 }) : projected
  return { value: output, unit: channel.unit, tween: true }
}

/** One live step's channels folded into `values`. A step not yet started holds its from-values unless an earlier step already holds the channel. */
function applyStep({ additive, track }: StyleStep, sample: StepSample, { base, dir }: StyleInput, values: Running): void {
  'worklet'
  for (const channel of track.channels) {
    const running = values[channel.channel]
    if (sample.state === 'before' && running) continue
    if (channel.group !== undefined) {
      values[channel.channel] = tweenValue(channel, sample, track.tween!.perspective)
      continue
    }
    const rest = channel.channel === 'opacity' ? base.opacity : REST[channel.channel]
    const value = valueAt(channel, sample.progress, additive ? REST[channel.channel] : rest, dir)
    values[channel.channel] = { value: fold(running?.value as number | undefined, value, additive), unit: channel.unit, tween: false }
  }
}

function styleEntry(key: StyleChannel, { value, unit }: RunningValue): Record<string, number | string> {
  'worklet'
  return { [key === 'flapScale' ? 'scale' : key]: unit === '%' || unit === 'deg' ? `${value}${unit}` : value }
}

/** Replace the last authored entry for a tweened axis in place, matching the base style lookup. */
function authoredTransforms(values: Running, transform: object[]): object[] {
  'worklet'
  return [...transform].reverse().flatMap((entry) => {
    const key = Object.keys(entry)[0] as StyleChannel
    const tween = values[key]
    if (tween?.tween) {
      delete values[key]
      return [styleEntry(key, tween)]
    }
    if (key === 'scale' && (values.scaleX?.tween || values.scaleY?.tween)) {
      const { scale } = entry as { scale: number }
      return (['scaleY', 'scaleX'] as const).map((axis) => {
        const value = values[axis]
        if (!value?.tween) return { [axis]: scale }
        delete values[axis]
        return styleEntry(axis, value)
      })
    }
    return [entry]
  }).reverse()
}

/** Project first, then translate, rotate and scale in CSS individual-property order. */
function transformOf(values: Running, base: StyleBase): object[] {
  'worklet'
  const remaining = { ...values }
  const authored = authoredTransforms(remaining, base.transform)
  const out: object[] = []
  if (values.translateZ) out.push({ scale: values.translateZ.value })
  for (const channel of ['perspective', 'translateX', 'translateY', 'rotate', 'rotateX', 'scale', 'flapScale', 'scaleX', 'scaleY'] as const) {
    const value = remaining[channel]
    if (value) out.push(styleEntry(channel, value))
  }
  return [...out, ...authored]
}

/** The host's own style under reduced motion: opacity scaled by the run's progress for `crossfade`, whole for `disable`; its own transform untouched. */
function reducedAt({ opacity, transform }: StyleBase, reduced: 'crossfade' | 'disable', progress: number | undefined): Record<string, unknown> {
  'worklet'
  const shown = reduced === 'disable' ? 1 : Math.min(Math.max(progress ?? 1, 0), 1)
  return { opacity: opacity * shown, ...(transform.length > 0 && { transform }) }
}

function paintOf({ values, boxShadow }: Paint, transform: object[], origin: string | undefined): Record<string, unknown> {
  'worklet'
  const style: Record<string, unknown> = {
    ...(transform.length > 0 && { transform }),
    ...(origin && { transformOrigin: origin }),
    ...(boxShadow !== undefined && { boxShadow }),
  }
  for (const channel of ['opacity', 'color', 'backgroundColor', 'borderRadius'] as const) {
    const value = values[channel]
    if (value) Object.assign(style, styleEntry(channel, value))
  }
  return style
}

/** The first path supplies the initial pose. Later paths take over when they start. */
function nextPath(current: { path: PaintedPath; sample: StepSample } | undefined, path: PaintedPath | undefined, sample: StepSample) {
  'worklet'
  return path && (!current || sample.state !== 'before') ? { path, sample } : current
}

interface Paint {
  values: Running
  boxShadow?: ViewStyle['boxShadow']
}

function applyPaint(live: StyleStep, sample: StepSample, input: StyleInput, output: Paint) {
  'worklet'
  const paint = live.track.interaction
  const { interaction } = input
  if (!paint || !interaction) return applyStep(live, sample, input, output.values)
  const [progress, scale] = pressProgress(interaction.input.value, paint.depth === true && interaction.mixed, sample.progress, paint.press)
  if (paint.shadow) output.boxShadow = progress > 0 ? shadowAt(paint.shadow, progress) : (input.base.boxShadow ?? [])
  const keepScale = sample.state === 'before' && output.values.scale
  applyStep(live, { ...sample, progress }, input, output.values)
  if (scale !== undefined && !keepScale) output.values.scale = { value: scale, unit: '', tween: false }
}

/**
 * The style at one instant. Steps apply in compiled order, so a later step on a channel wins.
 * Omitted ends rest at the host's base style. A loop on a settled playhead paints nothing, so the
 * host shows its own style. Under `crossfade` the opacity rises from 0 with the playhead's
 * progress (web's `kui-in` fade) and nothing else moves. Under `disable` the steps paint nothing:
 * the host shows its own style, web's `animation: none` with the forced channels at rest.
 */
export function styleAt(input: StyleInput, samples: StepSample[], settled: boolean, progress?: number): Record<string, unknown> {
  'worklet'
  if (input.reduced) return reducedAt(input.base, input.reduced, progress)
  const output: Paint = { values: {} }
  let origin: string | undefined
  let path: ReturnType<typeof nextPath>
  for (const live of input.steps) {
    const sample = samples[live.step]
    if (!sample || (settled && live.infinite)) continue
    origin = live.track.origin ?? origin
    path = nextPath(path, input.paths?.[live.step], sample)
    applyPaint(live, sample, input, output)
  }
  const transform = transformOf(output.values, input.base)
  if (path) transform.unshift(...pathTransform(path.path, path.sample, origin ?? input.base.origin))
  return paintOf(output, transform, origin)
}

interface DragStyle {
  options: PanOptions
  range: DragRange | undefined
  state: SharedValue<PanState>
}

interface EffectLayers {
  paths: StyleInput['paths']
  pan: DragStyle | undefined
  interaction?: StyleInput['interaction']
  touch?: ReturnType<typeof useTouchPaint>
}

/** The animated style for a host: `style` is the author's, `samples` and `state` the playhead's shared values. */
export function useKuiStyle(
  compiled: CompiledDeclaration | undefined, style: StyleProp<object>,
  playhead: { samples: { value: StepSample[] }; state: { value: string }; progress: { value: number | undefined } },
  { paths, pan, interaction, touch }: EffectLayers,
) {
  const steps = useMemo(() => styleSet(compiled), [compiled])
  const base = baseOf(style)
  const key = JSON.stringify(base)
  const dir = inlineDirection()
  const { reducedMotion } = useDevice()
  const policy = reducedMotion && (steps.length > 0 || compiled?.steps.some((step) => step.renderer === 'svg')) ? compiled!.reducedMotion : undefined
  const reduced = policy === 'crossfade' || policy === 'disable' ? policy : undefined
  const input = useMemo(() => ({ reduced, steps, base: JSON.parse(key) as StyleBase, dir, paths, interaction }), [reduced, steps, key, dir, paths, interaction])
  const { samples, state, progress } = playhead // explicit deps below switch off Reanimated's closure deps, so the shared values are listed
  return useAnimatedStyle(() => {
    const painted = styleAt(input, samples.value, state.value === 'finished', progress.value)
    const live = touch ? touchTransform(touch.tracks, touch.tracking, touch.layered, touch.input.value) : []
    if (pan) live.unshift(...panTransform(pan.state.value, pan.options, pan.range))
    return live.length > 0 ? { ...painted, transform: [...live, ...((painted.transform as object[] | undefined) ?? [])] } : painted
  }, [input, samples, state, progress, pan, touch])
}

/** A host's `style` prop: an object, an array, or (on a `Pressable`) a function of its state. */
export type StyleLike = StyleProp<object> | ((state: never) => object)

/**
 * The host style: authored style followed by animated style. Pressable style callbacks pass through.
 */
export function useHostStyle(
  compiled: CompiledDeclaration | undefined, authored: StyleLike,
  playhead: Parameters<typeof useKuiStyle>[2], layers: EffectLayers,
): unknown {
  const isFunction = typeof authored === 'function'
  const animated = useKuiStyle(compiled, isFunction ? undefined : authored, playhead, layers)
  const merged = isFunction ? authored : [authored, animated]
  return merged
}
