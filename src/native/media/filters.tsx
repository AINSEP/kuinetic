import Animated, { useAnimatedProps } from 'react-native-reanimated'
import { Filter, RNSVGFeColorMatrix, RNSVGFeGaussianBlur } from 'react-native-svg'
import { clamp01 } from '../../shared/scroll/progress.js'
import { TWEEN_VOCABULARY } from '../../shared/tween/properties.js'
import { quantity } from '../compile/styles.js'
import type { ResolvedEffect } from '../compile/resolve.js'
import type { TrackValue } from '../../shared/motion/descriptors.js'
import { activePaint, paintSample } from './sample.js'
import type { MediaPlayback, Paint } from './sample.js'
import type { StepSample } from '../playhead/sample.js'

const Blur = Animated.createAnimatedComponent(RNSVGFeGaussianBlur)
const ColorMatrix = Animated.createAnimatedComponent(RNSVGFeColorMatrix)

export type FilterName = 'blur' | 'brightness' | 'saturate' | 'grayscale' | 'contrast' | 'hue-rotate' | 'invert' | 'sepia'
const IDENTITIES = Object.fromEntries(Object.entries(TWEEN_VOCABULARY)
  .filter(([, { group }]) => group === 'filter').map(([name, { identity }]) => [name, Number.parseFloat(identity)]))
export interface FilterTrack {
  ops: { name: FilterName; values: number[] }[]
  group?: number
}

export function filterValues(name: FilterName, values: (string | undefined)[], problems: string[]): number[] {
  const { identity, type } = TWEEN_VOCABULARY[name]!
  return values.map((raw = identity) => {
    const found = quantity(raw, type as 'length' | 'angle' | 'number')
    if ('value' in found && Number.isFinite(found.value.value) && found.value.unit !== '%') return found.value.value
    problems.push(`parameter "${name}": "${raw}" is not a native filter value`)
    return Number.parseFloat(identity)
  })
}

export function presetFilter(stops: readonly (readonly TrackValue[])[], effect: ResolvedEffect, problems: string[]): FilterTrack {
  const ends = stops.map((stop) => new Map(stop.filter((value) => 'fn' in value).map(({ fn, arg }) => {
    const value = arg as { literal?: string; param?: string }
    return [fn as FilterName, value.literal ?? effect.params[value.param!]]
  })))
  // Preserve the descriptor's function order, which matters when composing color operations.
  const names = new Set(ends.flatMap((end) => [...end.keys()]))
  return { ops: [...names].map((name) => ({ name, values: filterValues(name, ends.map((end) => end.get(name)), problems) })) }
}

interface FilterPlayback extends MediaPlayback {
  paints: Paint<FilterTrack>[]
}

type FilterOp = FilterTrack['ops'][number]

function sampleFilter(values: number[], sample: StepSample, group: number | undefined) {
  'worklet'
  const [i, fraction] = group === undefined ? [0, sample.progress] : sample.groups?.[group] ?? [0, 0]
  return values[i]! + (values[i + 1]! - values[i]!) * fraction
}

export function filterAmount({ paints, samples, reduced }: FilterPlayback, step: number, { name, values }: FilterOp) {
  'worklet'
  const current = activePaint(paints, samples.value)
  if (reduced || current.step !== step) return IDENTITIES[name]!
  return sampleFilter(values, paintSample(samples.value, step), current.track.group)
}

const IDENTITY = [1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0]
const SEPIA = [0.393, 0.769, 0.189, 0, 0, 0.349, 0.686, 0.168, 0, 0, 0.272, 0.534, 0.131, 0, 0, 0, 0, 0, 1, 0]

function matrixOf(name: FilterName, amount: number) {
  'worklet'
  if (name === 'sepia') return IDENTITY.map((base, i) => base + (SEPIA[i]! - base) * clamp01(amount))
  const invert = name === 'invert' ? clamp01(amount) : 0
  const scale = name === 'invert' ? 1 - 2 * invert : Math.max(0, amount)
  const offset = name === 'contrast' ? (1 - scale) / 2 : invert
  return [scale, 0, 0, 0, offset, 0, scale, 0, 0, offset, 0, 0, scale, 0, offset, 0, 0, 0, 1, 0]
}

interface FilterPrimitiveProps {
  op: FilterOp
  step: number
  playback: FilterPlayback
}

function AnimatedBlur({ op, step, playback }: Readonly<FilterPrimitiveProps>) {
  const animatedProps = useAnimatedProps(() => {
    const amount = Math.max(0, filterAmount(playback, step, op))
    return { stdDeviationX: amount, stdDeviationY: amount }
  }, [op, step, playback])
  return <Blur edgeMode="none" animatedProps={animatedProps} />
}

function AnimatedColor({ op, step, playback }: Readonly<FilterPrimitiveProps>) {
  const { name } = op
  const animatedProps = useAnimatedProps(() => {
    const amount = filterAmount(playback, step, op)
    if (name === 'saturate') return { values: [Math.max(0, amount)] }
    if (name === 'grayscale') return { values: [1 - clamp01(amount)] }
    if (name === 'hue-rotate') return { values: [amount] }
    return { values: matrixOf(name, amount) }
  }, [op, step, playback, name])
  const colorType = name === 'saturate' || name === 'grayscale' ? 'saturate' : 'matrix'
  const type = name === 'hue-rotate' ? 'hueRotate' : colorType
  return <ColorMatrix type={type} animatedProps={animatedProps} />
}

export function SvgFilters({ id, playback, prepared }: Readonly<{ id: string; playback: FilterPlayback; prepared: boolean }>) {
  return <Filter id={id} x="-50%" y="-50%" width="200%" height="200%">
    {playback.paints.flatMap(({ step, track }) => track.ops.map((op) => {
      const key = `${step}:${op.name}`
      if (op.name === 'blur') return prepared ? null : <AnimatedBlur key={key} {...{ op, step, playback }} />
      return <AnimatedColor key={key} {...{ op, step, playback }} />
    }))}
  </Filter>
}
