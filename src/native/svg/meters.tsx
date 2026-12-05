import { useId, useState } from 'react'
import { StyleSheet, View } from 'react-native'
import Animated, { useAnimatedProps, useAnimatedReaction, useSharedValue } from 'react-native-reanimated'
import type { SharedValue } from 'react-native-reanimated'
import { scheduleOnRN } from 'react-native-worklets'
import Svg, { ClipPath, Defs, G, Path, Rect } from 'react-native-svg'
import type { PathProps } from 'react-native-svg'
import {
  DONUT_SWEEP_TRACK, GAUGE_SWEEP_TRACK, METER_PRESET_DESCRIPTORS, METER_TRACK_SETS,
  PROGRESS_BAR_TRACK, PROGRESS_RING_TRACK, PROGRESS_SEGMENTS_TRACK,
  STAR_RATING_FILL_TRACK, STROKE_SWEEP_DESCRIPTOR,
} from '../../shared/motion/meters.js'
import { clamp01 } from '../../shared/scroll/progress.js'
import { authoredPathLength, chartLinePath, chartPoints, dashAt, parseViewBox } from '../../shared/svg/draw.js'
import type { ViewBox } from '../../shared/svg/draw.js'
import type { CompiledStep } from '../compile/types.js'
import type { KuiController } from '../playhead/index.js'
import { preparePathGeometry } from '../path/geometry.js'
import type { SvgInputs } from './draw.js'

/** Sweeps can use the first path in inputs.svg.paths. Sparklines also accept inputs.svg.values. */
export interface MeterInputs {
  /** Target fraction (0–1, default 1). Use a zero-duration declaration for immediate updates. */
  value?: number
  /** Number of segments or stars, rounded and clamped to 1–100 (default 5). */
  count?: number
  label?: string
  palette?: Readonly<{ active: string; track: string }>
}

type Stroke = { kind: 'stroke'; viewBox: string; d: string; length: number; strokeWidth: PathProps['strokeWidth'] }
export type MeterTrack = Stroke | { kind: 'bar' | 'segments' | 'stars'; from: number }

export const meterPresets = new Set(METER_PRESET_DESCRIPTORS.map(({ name }) => name))
const sweepTracks = METER_TRACK_SETS.find(({ primitive }) => primitive === STROKE_SWEEP_DESCRIPTOR)!.tracks
const horizontalBox = '0 0 100 20'
const palette = { active: '#176181', track: '#cbdfe7' }
const styles = StyleSheet.create({ meter: { width: '100%', height: '100%' } })

function circle(radius: number, strokeWidth: number): Stroke {
  const top = 50 - radius
  const bottom = 50 + radius
  return { kind: 'stroke', viewBox: '0 0 100 100', length: 2 * Math.PI * radius, strokeWidth,
    d: `M50 ${top} A${radius} ${radius} 0 0 1 50 ${bottom} A${radius} ${radius} 0 0 1 50 ${top}` }
}

const sweeps = new Map([
  [PROGRESS_RING_TRACK.id, circle(42, 10)],
  [DONUT_SWEEP_TRACK.id, circle(38, 18)],
  [GAUGE_SWEEP_TRACK.id, { kind: 'stroke', viewBox: '0 0 100 60', d: 'M10 50 A40 40 0 0 1 90 50',
    length: Math.PI * 40, strokeWidth: 10 } satisfies Stroke],
])

function sparkline(box: ViewBox, values: SvgInputs['values'], problems: string[]): string | undefined {
  const numbers = values?.map(({ value }) => value) ?? []
  if (numbers.length < 2 || numbers.some((value) => !Number.isFinite(value) || value < 0)) {
    problems.push('sparkline requires at least two finite, nonnegative SVG values or an SVG path')
    return undefined
  }
  return chartLinePath(chartPoints(box, numbers))
}

type SweepPath = NonNullable<SvgInputs['paths']>[string]

function readSweepPath(path: SweepPath | undefined, svg: SvgInputs | undefined, problems: string[]) {
  const { viewBox, values } = svg ?? { viewBox: '0 0 100 40' }
  const box = parseViewBox(viewBox)
  if (!box) {
    problems.push('meter requires a valid SVG viewBox')
    return undefined
  }
  const d = path?.d ?? sparkline(box, values, problems)
  if (d === undefined) return undefined
  const measured = preparePathGeometry(d, { warn: () => problems.push('meter path has invalid or empty SVG geometry') })
  if (!measured) return undefined
  const length = authoredPathLength(String(path?.pathLength)) ?? measured.length
  return { viewBox, d, length }
}

function bindSweep(track: string, svg: SvgInputs | undefined, problems: string[]): Stroke | undefined {
  const fallback = sweeps.get(track)
  const path = Object.values(svg?.paths ?? {})[0]
  if (!path && fallback) return fallback
  const shape = readSweepPath(path, svg, problems)
  return shape && { kind: 'stroke', ...shape, strokeWidth: path?.strokeWidth ?? fallback?.strokeWidth ?? 2 }
}

export function bindMeter(step: CompiledStep, svg: SvgInputs | undefined, problems: string[]): MeterTrack | undefined {
  const track = step.tracks[0]!.id
  if (sweepTracks.some(({ id }) => id === track)) return bindSweep(track, svg, problems)
  switch (track) {
    case PROGRESS_BAR_TRACK.id: return { kind: 'bar', from: clamp01(Number(step.params.from)) }
    case PROGRESS_SEGMENTS_TRACK.id: return { kind: 'segments', from: 0 }
    case STAR_RATING_FILL_TRACK.id: return { kind: 'stars', from: 0 }
  }
}

const AnimatedPath = Animated.createAnimatedComponent(Path)
const AnimatedRect = Animated.createAnimatedComponent(Rect)

function StrokeMeter({ shape, fraction, colors }: Readonly<{ shape: Stroke; fraction: SharedValue<number>; colors: typeof palette }>) {
  const { d, length, strokeWidth } = shape
  const animatedProps = useAnimatedProps(() => ({ strokeDashoffset: dashAt(length, fraction.value).dashoffset }))
  return <>
    <Path d={d} strokeWidth={strokeWidth} fill="none" stroke={colors.track} />
    <AnimatedPath d={d} strokeWidth={strokeWidth} fill="none" stroke={colors.active}
      strokeDasharray={[length, length]} animatedProps={animatedProps} />
  </>
}

const star = 'M10 1 L12.8 6.9 L19.3 7.8 L14.6 12.4 L15.7 19 L10 15.9 L4.3 19 L5.4 12.4 L0.7 7.8 L7.2 6.9 Z'

function HorizontalShape({ kind, count, fill }: Readonly<{ kind: 'bar' | 'stars' | 'segments'; count: number; fill: string }>) {
  if (kind === 'bar') return <Rect y={5} width={100} height={10} rx={3} fill={fill} />
  const slot = 100 / count
  return <>{Array.from({ length: count }, (_, index) => kind === 'segments'
    ? <Rect key={index} x={index * slot} y={5} width={slot * 0.8} height={10} rx={2} fill={fill} />
    : <Path key={index} d={star} transform={`translate(${index * slot} 10) scale(${slot / 20} ${Math.min(1, slot / 20)}) translate(0 -10)`} fill={fill} />)}</>
}

function segmentsAt(value: number, count: number) {
  'worklet'
  // Keep a target of k / count on its boundary despite floating-point division.
  return Math.floor(value * count + 1e-9)
}

function HorizontalMeter({ kind, count, fraction, colors }: Readonly<{
  kind: 'bar' | 'stars' | 'segments'; count: number; fraction: SharedValue<number>; colors: typeof palette
}>) {
  const id = useId()
  const animatedProps = useAnimatedProps(() => {
    const value = fraction.value
    return { width: 100 * (kind === 'segments' ? segmentsAt(value, count) / count : value) }
  })
  return <>
    <Defs><ClipPath id={id}><AnimatedRect height={20} animatedProps={animatedProps} /></ClipPath></Defs>
    <HorizontalShape kind={kind} count={count} fill={colors.track} />
    <G clipPath={`url(#${id})`}><HorizontalShape kind={kind} count={count} fill={colors.active} /></G>
  </>
}

function meterLevel(kind: MeterTrack['kind'], value: number, count: number) {
  'worklet'
  if (kind === 'segments') return segmentsAt(value, count)
  if (kind === 'stars') return Number((value * count).toFixed(2))
  return Math.round(100 * value)
}

function meterValue(kind: MeterTrack['kind'], level: number, count: number) {
  return kind === 'segments' || kind === 'stars' ? { text: `${level} of ${count}` } : { min: 0, max: 100, now: level }
}

function useMeterLevel(kind: MeterTrack['kind'], count: number, { fraction, state, committed }: {
  fraction: SharedValue<number>; state: KuiController['state']; committed: number | undefined
}) {
  const [level, setLevel] = useState(0)
  const published = useSharedValue({ level: 0, at: -Infinity })
  useAnimatedReaction(() => committed === undefined ? {
    level: meterLevel(kind, fraction.value, count), running: state.value === 'running',
  } : null, (sample) => {
    if (!sample || sample.level === published.value.level) return
    const at = Date.now()
    // Limit RN accessibility updates during playback; deliver the exact rounded value at rest.
    if (sample.running && at - published.value.at < 100) return
    published.value = { level: sample.level, at }
    scheduleOnRN(setLevel, sample.level)
  })
  return committed === undefined ? level : meterLevel(kind, committed, count)
}

export function MeterArtwork({ shape, fraction, state, committed, input }: Readonly<{
  shape: MeterTrack; fraction: SharedValue<number>; state: KuiController['state']; committed: number | undefined; input: MeterInputs | undefined
}>) {
  const requested = input?.count ?? 5
  const count = Number.isFinite(requested) ? Math.max(1, Math.min(100, Math.round(requested))) : 5
  const colors = input?.palette ?? palette
  const { kind } = shape
  const level = useMeterLevel(kind, count, { fraction, state, committed })
  return <View accessible accessibilityRole="progressbar" accessibilityLabel={input?.label}
    accessibilityValue={meterValue(kind, level, count)} pointerEvents="none" style={styles.meter}>
    <Svg width="100%" height="100%" viewBox={kind === 'stroke' ? shape.viewBox : horizontalBox}
      accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {kind === 'stroke' ? <StrokeMeter shape={shape} fraction={fraction} colors={colors} />
        : <HorizontalMeter kind={kind} count={count} fraction={fraction} colors={colors} />}
    </Svg>
  </View>
}
