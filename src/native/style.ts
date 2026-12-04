import { useContext, useEffect, useMemo } from 'react'
import { I18nManager, StyleSheet } from 'react-native'
import type { StyleProp } from 'react-native'
import { useAnimatedStyle } from 'react-native-reanimated'
import type { CompiledDeclaration } from './compile/index.js'
import { REST } from './compile/styles.js'
import type { StyleChannel, StyleChannelTrack, StyleTrack } from './compile/types.js'
import { KuiContext } from './context.js'
import { useDevice } from './device.js'
import type { StepSample } from './playhead/sample.js'

/**
 * The style renderer. `styleSet` runs once on the JS thread and keeps each live step's style track
 * with what the worklet needs to compose it; `styleAt` is the worklet that turns the playhead's
 * per-step samples into one RN style. Channels compose in CSS's order for the individual transform
 * properties (translate, then rotate, then scale), ahead of the author's own `transform` entries.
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
}

/** The live steps of a compiled declaration that paint something. */
export function styleSet(compiled: CompiledDeclaration | undefined): StyleStep[] {
  return (compiled?.steps ?? []).flatMap((step, i) => (step.support === 'supported' && (step.style.channels.length > 0 || step.style.origin)
    ? [{ step: i, infinite: step.repeat === 'infinite', additive: step.composite === 'add', track: step.style }]
    : []))
}

/** What a host's `style` prop owes the renderer: its opacity and its transform entries. */
export function baseOf(style: StyleProp<object>): StyleBase {
  const flat = StyleSheet.flatten(style) as { opacity?: number; transform?: object[] } | undefined
  return { opacity: flat?.opacity ?? 1, transform: Array.isArray(flat?.transform) ? flat.transform : [] }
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
}

type Running = Partial<Record<StyleChannel, { value: number; unit: string }>>

/** One live step's channels folded into `values`. A step not yet started holds its from-values unless an earlier step already holds the channel. */
function applyStep({ additive, track }: StyleStep, sample: StepSample, { base, dir }: StyleInput, values: Running): void {
  'worklet'
  for (const channel of track.channels) {
    const running = values[channel.channel]
    if (sample.state === 'before' && running) continue
    const rest = channel.channel === 'opacity' ? base.opacity : REST[channel.channel]
    const value = valueAt(channel, sample.progress, additive ? REST[channel.channel] : rest, dir)
    values[channel.channel] = { value: fold(running?.value, value, additive), unit: channel.unit }
  }
}

/** The transform entries: translate, rotate, scale (CSS's order for the individual properties), then the author's own. */
function transformOf(values: Running, base: StyleBase): object[] {
  'worklet'
  const out: object[] = []
  for (const c of ['translateX', 'translateY'] as const) {
    const v = values[c]
    if (v) out.push({ [c]: v.unit === '%' ? `${v.value}%` : v.value })
  }
  if (values.rotate) out.push({ rotate: `${values.rotate.value}deg` })
  if (values.scale) out.push({ scale: values.scale.value })
  return [...out, ...base.transform]
}

/** The host's own style under reduced motion: opacity scaled by the run's progress for `crossfade`, whole for `disable`; its own transform untouched. */
function reducedAt({ opacity, transform }: StyleBase, reduced: 'crossfade' | 'disable', progress: number | undefined): Record<string, unknown> {
  'worklet'
  const shown = reduced === 'disable' ? 1 : Math.min(Math.max(progress ?? 1, 0), 1)
  return { opacity: opacity * shown, ...(transform.length > 0 && { transform }) }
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
  const values: Running = {}
  let origin: string | undefined
  for (const live of input.steps) {
    const sample = samples[live.step]
    if (!sample || (settled && live.infinite)) continue
    origin = live.track.origin ?? origin
    applyStep(live, sample, input, values)
  }
  const transform = transformOf(values, input.base)
  return {
    ...(values.opacity && { opacity: values.opacity.value }),
    ...(transform.length > 0 && { transform }),
    ...(origin && { transformOrigin: origin }),
  }
}

/** The animated style for a host: `style` is the author's, `samples` and `state` the playhead's shared values. */
export function useKuiStyle(
  compiled: CompiledDeclaration | undefined, style: StyleProp<object>,
  playhead: { samples: { value: StepSample[] }; state: { value: string }; progress: { value: number | undefined } },
) {
  const steps = useMemo(() => styleSet(compiled), [compiled])
  const base = baseOf(style)
  const key = JSON.stringify(base)
  const dir = inlineDirection()
  const { reducedMotion } = useDevice()
  const policy = reducedMotion ? compiled?.reducedMotion : undefined
  const reduced = policy === 'crossfade' || policy === 'disable' ? policy : undefined
  const input = useMemo(() => ({ reduced, steps, base: JSON.parse(key) as StyleBase, dir }), [reduced, steps, key, dir])
  const { samples, state, progress } = playhead // explicit deps below switch off Reanimated's closure deps, so the shared values are listed
  return useAnimatedStyle(() => styleAt(input, samples.value, state.value === 'finished', progress.value), [input, samples, state, progress])
}

/** A host's `style` prop: an object, an array, or (on a `Pressable`) a function of its state. */
export type StyleLike = StyleProp<object> | ((state: never) => object)

const FUNCTION_STYLE = '`style` is a function: Reanimated cannot read an animated style out of it, so this host\'s motion is not painted. Pass an object or array style.'

/**
 * The `style` a host renders: the author's, then the animated style after it. A style function
 * stays as it is (Reanimated tracks animated styles only in object and array styles), with a dev
 * warning when the host has a declaration to paint.
 */
export function useHostStyle(
  compiled: CompiledDeclaration | undefined, authored: StyleLike,
  playhead: Parameters<typeof useKuiStyle>[2],
): unknown {
  const { reporter } = useContext(KuiContext)
  const isFunction = typeof authored === 'function'
  const animated = useKuiStyle(compiled, isFunction ? undefined : authored, playhead)
  useEffect(() => {
    if (__DEV__ && isFunction && compiled) reporter.warn(FUNCTION_STYLE)
  }, [isFunction, compiled, reporter])
  const merged = isFunction ? authored : [authored, animated]
  return merged
}
