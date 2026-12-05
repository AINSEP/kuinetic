import { useMemo, useRef } from 'react'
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
import { navigationBase, paintNavigation } from './navigation.js'
import type { NavigationPaint } from './navigation.js'
import { touchTransform } from './interaction/touch-paint.js'
import type { useTouchPaint } from './interaction/touch.js'
import { pressProgress, shadowAt } from './interaction/tracks.js'
import { pathTransform } from './path/travel.js'
import type { PaintedPath } from './path/travel.js'
import type { PinFrame } from './scroll/pin.js'
import type { StepSample } from './playhead/sample.js'
import { turnTransform } from './spatial/flip.js'
import type { TurnTrack } from './spatial/flip.js'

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

function hasHostMotion(style: StyleTrack): boolean {
  return Boolean(style.channels.length > 0 || style.origin || style.path || style.turn)
}

function isStyleStep({ renderer, style }: CompiledDeclaration['steps'][number], invalid?: boolean): boolean {
  if (renderer === 'interaction') return true
  const paintsHost = renderer === 'style' || style.moving?.kind === 'extrusion' || style.feedback?.kind === 'particles' || (renderer === 'form' && invalid)
  return Boolean(paintsHost && hasHostMotion(style))
}

/** The live steps of a compiled declaration that paint something. */
export function styleSet(compiled: CompiledDeclaration | undefined, invalid?: boolean): StyleStep[] {
  return (compiled?.steps ?? []).flatMap((step, i) => (isStyleStep(step, invalid)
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
export function valueAt(track: StyleChannelTrack, progress: number, base: number, dir: number): number {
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
function transformOf(values: Running, base: StyleBase, turn: TrackPose<TurnTrack> | undefined): object[] {
  'worklet'
  const remaining = { ...values }
  const authored = authoredTransforms(remaining, base.transform)
  const out: object[] = []
  if (values.translateZ) out.push({ scale: values.translateZ.value })
  for (const channel of ['perspective', 'translateX', 'translateY', 'rotate', 'rotateX', 'skewY', 'scale', 'flapScale', 'scaleX', 'scaleY'] as const) {
    const value = remaining[channel]
    if (value) out.push(styleEntry(channel, value))
  }
  if (turn) {
    const { axis, perspective, from, to } = turn.track
    out.push(...turnTransform(perspective, axis, from + (to - from) * turn.sample.progress))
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

interface TrackPose<T> {
  track: T
  sample: StepSample
}

/** The first track supplies the initial pose. Later tracks take over when they start. */
function nextPose<T>(current: TrackPose<T> | undefined, track: T | undefined, sample: StepSample): TrackPose<T> | undefined {
  'worklet'
  return track && (!current || sample.state !== 'before') ? { track, sample } : current
}

function paintTransforms(output: Paint, base: StyleBase, layers: {
  origin: string | undefined; path: TrackPose<PaintedPath> | undefined; turn: TrackPose<TurnTrack> | undefined
}) {
  'worklet'
  const { origin, path, turn } = layers
  const pivot = turn?.track.origin ?? origin
  const transform = transformOf(output.values, base, turn)
  if (path) transform.unshift(...pathTransform(path.track, path.sample, pivot ?? base.origin))
  return paintOf(output, transform, pivot)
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
  let path: TrackPose<PaintedPath> | undefined
  let turn: TrackPose<TurnTrack> | undefined
  for (const live of input.steps) {
    const sample = samples[live.step]
    if (!sample || (settled && live.infinite)) continue
    origin = live.track.origin ?? origin
    path = nextPose(path, input.paths?.[live.step], sample)
    turn = nextPose(turn, live.track.turn, sample)
    applyPaint(live, sample, input, output)
  }
  return paintTransforms(output, input.base, { origin, path, turn })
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
  invalid?: boolean
  validation?: { index: number; shake: { value: StepSample | undefined } }
  surface?: 'ink' | 'box'
  rest?: boolean
  pin?: SharedValue<PinFrame>
  navigation?: NavigationPaint
}

function useStylePolicy(compiled: CompiledDeclaration | undefined, hasStyleSurface: boolean) {
  const { reducedMotion } = useDevice()
  const policy = reducedMotion && (hasStyleSurface || compiled?.steps.some((step) => step.renderer === 'svg' || step.renderer === 'cube' || step.style.moving)) ? compiled!.reducedMotion : undefined
  return policy === 'crossfade' || policy === 'disable' ? policy : undefined
}

function withHostTransforms(
  painted: Record<string, unknown>, { pan, pin, touch, clearPin }: Pick<EffectLayers, 'pan' | 'pin' | 'touch'> & { clearPin: boolean },
) {
  'worklet'
  const offset: object[] = pan ? panTransform(pan.state.value, pan.options, pan.range) : []
  if (pin) offset.unshift({ translateY: pin.value.offset })
  if (touch) offset.push(...touchTransform(touch.tracks, touch.tracking, touch.layered, touch.input.value))
  if (offset.length === 0) return clearPin ? { transform: [], ...painted } : painted
  return { ...painted, transform: [...offset, ...((painted.transform as object[] | undefined) ?? [])] }
}

/** The animated style for a host: `style` is the author's, `samples` and `state` the playhead's shared values. */
export function useKuiStyle(
  compiled: CompiledDeclaration | undefined, style: StyleProp<object>,
  playhead: { samples: { value: StepSample[] }; state: { value: string }; progress: { value: number | undefined } },
  { paths, pan, invalid, validation, surface, pin, navigation, interaction, touch, rest }: EffectLayers,
) {
  const steps = useMemo(() => styleSet(compiled, invalid), [compiled, invalid])
  const base = baseOf(style)
  const key = JSON.stringify(navigation ? { ...base, ...navigationBase(style) } : base)
  const dir = inlineDirection()
  const reduced = useStylePolicy(compiled, steps.length > 0 || surface === 'box')
  const input = useMemo(() => ({ reduced, steps, base: JSON.parse(key) as StyleBase & ReturnType<typeof navigationBase>, dir, paths, interaction }), [reduced, steps, key, dir, paths, interaction])
  const restStyle = useMemo<Record<string, unknown> | undefined>(() => {
    if (!rest) return
    const { opacity, transform, transformOrigin, color, backgroundColor, borderRadius, boxShadow, paddingVertical, fontSize } =
      { ...StyleSheet.flatten(style) } as ViewStyle & { color?: string; fontSize?: number }
    // Reanimated retains prior values when an animated style simply stops returning a key.
    return { opacity: opacity ?? 1, transform, transformOrigin, color, backgroundColor, borderRadius, boxShadow: boxShadow ?? [], paddingVertical, fontSize }
  }, [rest, style])
  const wasPinned = useRef(false)
  wasPinned.current ||= pin !== undefined
  const clearPin = wasPinned.current && !pin
  const { samples, state, progress } = playhead // explicit deps below switch off Reanimated's closure deps, so the shared values are listed
  return useAnimatedStyle(() => {
    if (restStyle) return restStyle
    const baseSamples = samples.value
    const shake = validation?.shake.value
    const current = shake ? baseSamples.map((sample, index) => index === validation!.index ? shake : sample) : baseSamples
    const style = styleAt(input, current, state.value === 'finished', progress.value)
    const painted = navigation ? paintNavigation(navigation, style, input.base) : style
    if (surface === 'ink') return 'color' in painted ? { color: painted.color } : {}
    if (surface === 'box') delete painted.color
    return withHostTransforms(painted, { pan, pin, clearPin, touch })
  }, [input, samples, state, progress, pan, surface, pin, clearPin, navigation, touch, validation, restStyle])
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
  const surface = compiled?.steps.some(({ style }) => style.paint || (style.moving && style.moving.kind !== 'axis')) ? 'box' : undefined
  const animated = useKuiStyle(compiled, isFunction ? undefined : authored, playhead, { ...layers, surface })
  const merged = isFunction ? authored : [authored, animated]
  return merged
}
