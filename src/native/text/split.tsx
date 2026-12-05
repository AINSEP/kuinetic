import { StyleSheet, View } from 'react-native'
import type { TextProps, TextStyle } from 'react-native'
import Animated, { useAnimatedStyle } from 'react-native-reanimated'
import { SPLIT_TRACK_SETS } from '../../shared/text/reveal.js'
import { segmentGraphemes, segmentWords } from '../../shared/text/segments.js'
import { timeMs } from '../../shared/timing/sequence.js'
import type { ResolvedEffect } from '../compile/resolve.js'
import type { KuiController } from '../playhead/index.js'
import { sampleStep } from '../playhead/sample.js'
import type { PlanStep } from '../playhead/sample.js'

type Unit = 'chars' | 'words' | 'lines'
type Variant = 'fade' | 'up' | 'down' | 'mask' | 'rise-mask' | 'wave' | 'jitter'

const TRACK_NAMES: Record<Variant, string> = {
  fade: 'reveal-fade', up: 'reveal-up', down: 'reveal-down', mask: 'reveal-mask',
  'rise-mask': 'rise-mask', wave: 'wave', jitter: 'jitter',
}

export interface SplitTrack {
  unit: Unit
  variant: Variant
  durationMs: number
  staggerMs: number
  hold: boolean
  shift: number
  rotation: number
  fade: boolean
}

export function splitMotion(params: Record<string, string>) {
  // The web stylesheet fixes both motions' timing and alternates jitter.
  return { durationMs: params.motion === 'wave' ? 1400 : 220, ease: 'ease-in-out', repeat: 'infinite' }
}

export function prepareSplit(effect: ResolvedEffect) {
  const { primitive, params, durationMs } = effect
  const motion = primitive.id === 'split-text-motion'
  const variant = (motion ? params.motion : params.direction) as Variant
  const track = SPLIT_TRACK_SETS.flatMap(({ tracks }) => tracks).find(({ id }) =>
    id === `kui-split-${TRACK_NAMES[variant]}`)!
  // The non-rest stop is first for entrances, last for the two continuous tracks.
  const stop = (motion ? track.stops.at(-1) : track.stops[0])!
  const values = new Map(stop.declarations.map(({ property, values }) =>
    [property, (values[0] as { literal: string }).literal]))
  const split: SplitTrack = {
    unit: motion ? 'chars' : params.unit as Unit, variant, durationMs: Math.max(0, durationMs),
    staggerMs: timeMs(params.stagger!)!, hold: params.hold === 'true',
    shift: parseFloat(values.get('translate')?.split(' ')[1] ?? '0'),
    rotation: parseFloat(values.get('rotate') ?? '0'), fade: values.has('opacity'),
  }
  return { renderer: 'split' as const, style: { channels: [], split }, channels: [...primitive.channels], problems: [] }
}

const segmenter = (granularity: 'grapheme' | 'word') => new globalThis.Intl.Segmenter(undefined, { granularity })
export type Run = { text: string; animated: boolean }

export function splitProblem(split: SplitTrack, text: string | undefined) {
  if (text === undefined) return 'split text requires string children'
  if (split.unit !== 'lines' && typeof globalThis.Intl.Segmenter !== 'function') return 'split text requires Intl.Segmenter'
}

export function splitRuns(text: string, unit: Exclude<Unit, 'lines'>): Run[] {
  if (unit === 'words') {
    const runs: Run[] = []
    for (const token of segmentWords(text, segmenter)) {
      const animated = /\S/u.test(token.text)
      const preceding = runs.at(-1)
      if (!token.isWord && animated && preceding?.animated) preceding.text += token.text
      else runs.push({ text: token.text, animated })
    }
    return runs
  }
  return segmentGraphemes(text, segmenter).map((text) => ({ text, animated: /\S/u.test(text) }))
}

type Clock = Pick<KuiController, 'elapsed' | 'progress' | 'state'>
export type SplitPolicy = 'disable' | 'crossfade' | undefined

export function runProgress(
  step: PlanStep, pose: { elapsed: number; progress: number | undefined; settled: boolean },
  run: { offset: number; index: number; count: number; hold: boolean; policy: SplitPolicy },
): number {
  'worklet'
  const { elapsed, progress, settled } = pose
  const { offset, index, count, hold, policy } = run
  if (policy === 'crossfade') return progress ?? 1
  if (policy === 'disable' || settled) return Number(step.endMs !== null)
  if (hold) return Math.max(0.2, Math.min(1, (progress ?? 0) * count - index))
  return sampleStep(step, elapsed - offset, 1).progress
}

export const hiddenRun = {
  accessible: false, accessibilityElementsHidden: true, importantForAccessibility: 'no-hide-descendants',
} as const

const styles = StyleSheet.create({ clip: { overflow: 'hidden' } })

interface RunProps {
  text: string
  step: PlanStep
  split: SplitTrack
  clock: Clock
  offset: number
  index: number
  count: number
  em: number
  policy: SplitPolicy
  font: TextStyle
  scaling: Pick<TextProps, 'allowFontScaling' | 'maxFontSizeMultiplier' | 'dynamicTypeRamp'>
}

function inkShift({ variant, shift }: SplitTrack, em: number, p: number, loop: boolean) {
  'worklet'
  if (variant === 'rise-mask') return { translateY: `${shift * (1 - p)}%` as const }
  if (variant === 'mask') return { translateY: `${(1 - p) * 100}%` as const }
  return { translateY: shift * em * (loop ? p : 1 - p) }
}

export function SplitRun({ text, step, split, clock, offset, index, count, em, policy, font, scaling }: Readonly<RunProps>) {
  const { variant, fade, rotation, hold } = split
  const { elapsed, progress, state } = clock
  const fraction = (time: number, position: number | undefined, finished: boolean) => {
    'worklet'
    const settled = finished && (step.endMs === null || time > 0)
    return runProgress(step, { elapsed: time, progress: position, settled }, { offset, index, count, hold, policy })
  }
  const ink = useAnimatedStyle(() => {
    const p = fraction(elapsed.value, progress.value, state.value === 'finished')
    if (policy === 'crossfade' || hold) return { opacity: p }
    const opacity = fade ? p : 1
    return { opacity, transform: [inkShift(split, em, p, step.endMs === null), { rotate: `${rotation * p}deg` }] }
  })
  const mask = useAnimatedStyle(() => {
    const p = fraction(elapsed.value, progress.value, state.value === 'finished')
    return { transform: [{ translateY: `${(p - 1) * 100}%` as const }] }
  })
  const glyph = <Animated.Text {...scaling} style={[font, ink]}>{text}</Animated.Text>
  // Fabric lays out these real inline attachments, so the nested text can translate or rotate.
  const clipped = !policy && !hold && (variant === 'mask' || variant === 'rise-mask')
  return (
    <View {...hiddenRun} style={clipped && styles.clip}>
      {clipped && variant === 'mask' ? <Animated.View style={[styles.clip, mask]}>{glyph}</Animated.View> : glyph}
    </View>
  )
}
