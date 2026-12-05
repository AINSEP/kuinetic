import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { processColor, StyleSheet, View } from 'react-native'
import type { LayoutChangeEvent, ViewStyle } from 'react-native'
import Animated, { useAnimatedProps, useAnimatedReaction, useAnimatedStyle, useDerivedValue, useSharedValue } from 'react-native-reanimated'
import type { SharedValue } from 'react-native-reanimated'
import Svg, { Path } from 'react-native-svg'
import { scheduleOnRN } from 'react-native-worklets'
import { deltaFor } from '../../shared/layout/flip.js'
import type { Box, FlipDelta } from '../../shared/layout/flip.js'
import { clamp01 } from '../../shared/scroll/progress.js'
import { CURTAIN_TRACKS, curtainOrigin } from '../../shared/transitions/curtain.js'
import type { CompiledDeclaration, CompiledStep } from '../compile/types.js'
import { useDevice } from '../device.js'
import { useLayoutFrame } from '../layout/measure.js'
import { cadenceState, isPlaybackRun, playbackDirection, playbackRunId } from '../playhead/index.js'
import type { KuiController } from '../playhead/index.js'
import { applyCurve, curveOf } from '../playhead/sample.js'
import type { KuiParts } from '../renderers.js'

export interface PageInputs {
  /** Applies the app-owned update at the midpoint, once per mounted transition. Key the host for a new swap. */
  onSwap?: () => void
}

type Phase = 'source' | 'travel' | 'committed' | 'destination'
interface PageStep {
  effect: CompiledStep
  index: number
  playhead: KuiController
}

const NO_ACCESS = {
  pointerEvents: 'none', accessibilityElementsHidden: true, importantForAccessibility: 'no-hide-descendants',
} as const

/** Observe the raw clock for the commit and let the easing control paint within each half. */
function useSwap({ playhead, effect }: PageStep, onSwap: PageInputs['onSwap']) {
  const [phase, setPhase] = useState<Phase>('source')
  const published = useSharedValue<Phase>('source')
  const attachment = useMemo(() => ({}), [playhead])
  const revision = useSharedValue(0)
  const latest = useRef({ phase, onSwap, attachment: undefined as object | undefined }).current
  useLayoutEffect(() => {
    latest.attachment = attachment
    revision.modify((value) => {
      'worklet'
      return value + 1
    })
    return () => { latest.attachment = undefined }
  }, [attachment, latest, revision])
  useLayoutEffect(() => {
    latest.onSwap = onSwap
    published.value = phase
  }, [latest, onSwap, phase, published])
  const advance = useCallback((next: Phase) => {
    const previous = latest.phase
    if (!latest.attachment || previous === 'destination') return
    // Reverse or cancel after the commit releases the overlay and keeps the app's update.
    const target = previous === 'committed' && next !== 'committed' ? 'destination' : next
    if (target === previous) return
    latest.phase = target
    setPhase(target)
    if (previous !== 'committed' && (target === 'committed' || target === 'destination')) latest.onSwap?.()
  }, [latest])

  const { elapsed, state } = playhead
  const run = playbackRunId(playhead)
  const direction = playbackDirection(playhead)
  const start = effect.startMs
  const end = effect.endMs!
  const midpoint = start + effect.durationMs / 2
  const receive = (next: Phase, id: number) => {
    if (latest.attachment === attachment && isPlaybackRun(playhead, id)) advance(cadenceState(playhead) === 'idle' ? 'source' : next)
  }
  useAnimatedReaction(() => {
    let next: Phase = 'source'
    const returned = state.value === 'finished' && direction.value < 0
    if (!returned && state.value !== 'idle' && elapsed.value >= start) {
      if (elapsed.value >= end) next = 'destination'
      else next = elapsed.value >= midpoint ? 'committed' : 'travel'
    }
    return { next, id: run.value, revision: revision.value }
  }, (current, previous) => {
    if (current.next !== previous?.next || current.id !== previous.id || current.revision !== previous.revision) scheduleOnRN(receive, current.next, current.id)
  })
  return { phase, published, advance }
}

type Pair = { source: FlipDelta | null; destination: FlipDelta | null }
type Side = keyof Pair
type Report = (side: Side, frame: Box) => void

function sameFrame(a: Box, b: Box) {
  return a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height
}

function usePair(swap: ReturnType<typeof useSwap>) {
  const frames = useRef<Partial<Record<Side, Box>>>({}).current
  const geometry = useSharedValue<Pair | null>(null)
  const schedule = useLayoutFrame(() => {
    const { source, destination } = frames
    geometry.value = source && destination
      ? { source: deltaFor(destination, source, true), destination: deltaFor(source, destination, true) } : null
  })
  const report: Report = (side, box) => {
    const prior = frames[side]
    if (prior && sameFrame(prior, box)) return
    frames[side] = box.width > 0 && box.height > 0 ? box : undefined
    if (prior && swap.phase === 'committed') swap.advance('destination')
    schedule()
  }
  return { geometry, report }
}

const ANCHOR: ViewStyle = { alignSelf: 'flex-start', maxWidth: '100%', transformOrigin: '0px 0px' }
const INACTIVE: ViewStyle = { position: 'absolute', top: 0, left: 0, right: 0 }

function surfaceTransform(delta: FlipDelta, factor: number) {
  'worklet'
  return [
    { translateX: delta.dx * factor }, { translateY: delta.dy * factor },
    { scaleX: 1 + (delta.sx - 1) * factor }, { scaleY: 1 + (delta.sy - 1) * factor },
  ]
}

function PageSurface({ side, swap, pair, motion, children }: Readonly<{
  side: Side; swap: ReturnType<typeof useSwap>; pair: ReturnType<typeof usePair>; motion: PageStep; children: ReactNode
}>) {
  const source = side === 'source'
  const { phase, published } = swap
  const { report, geometry } = pair
  const { index, playhead: { samples } } = motion
  const reduced = useDevice().reducedMotion
  const paint = useAnimatedStyle(() => {
    const current = published.value
    if (current === 'source' || current === 'destination') return { opacity: Number(side === current), transform: [] }
    const progress = clamp01(samples.value[index]!.progress)
    const factor = source ? progress : 1 - progress
    const delta = geometry.value?.[side]
    return { opacity: 1 - factor, transform: delta && !reduced ? surfaceTransform(delta, factor) : [] }
  })
  const inFlow = source !== (phase === 'destination')
  const onLayout = (event: LayoutChangeEvent) => report(side, event.nativeEvent.layout)
  return (
    <View style={inFlow ? undefined : INACTIVE} {...(phase === side ? undefined : NO_ACCESS)}>
      <Animated.View collapsable={false} onLayout={onLayout} style={[ANCHOR, paint]}>{children}</Animated.View>
    </View>
  )
}

function LivePair({ motion, swap, parts }: Readonly<{ motion: PageStep; swap: ReturnType<typeof useSwap>; parts: KuiParts }>) {
  const pair = usePair(swap)
  return <View>
    {swap.phase !== 'destination' && <PageSurface side="source" motion={motion} swap={swap} pair={pair}>{parts.source}</PageSurface>}
    <PageSurface side="destination" motion={motion} swap={swap} pair={pair}>{parts.destination}</PageSurface>
  </View>
}

const AnimatedPath = Animated.createAnimatedComponent(Path)
type Point = readonly [number, number]
type Wipe = readonly Point[][]
const WIPE: Wipe = CURTAIN_TRACKS.filter(({ id }) => id.startsWith('kui-panel-wipe-')).flatMap(({ stops }) =>
  stops.map(({ declarations }) => {
    const value = declarations[0]!.values[0] as { literal: string }
    return value.literal.slice('polygon('.length, -1).split(',').map((point) =>
      point.trim().split(' ').map((coordinate) => Number.parseFloat(coordinate) / 100) as unknown as Point)
  }))

function wipePath(width: number, height: number, progress: number, reveal: boolean) {
  'worklet'
  const offset = reveal ? 2 : 0
  const to = WIPE[offset + 1]!
  const points = WIPE[offset]!.map(([x, y], i) =>
    `${(x + (to[i]![0] - x) * progress) * width} ${(y + (to[i]![1] - y) * progress) * height}`)
  return `M${points.join('L')}Z`
}

function irisPath(x: number, y: number, radius: number) {
  'worklet'
  return `M${x - radius} ${y}a${radius} ${radius} 0 1 0 ${2 * radius} 0a${radius} ${radius} 0 1 0 ${-2 * radius} 0Z`
}

function curtainPaint(shape: string, { box, radius }: { box: Box; radius: number }, progress: number, reveal: boolean) {
  'worklet'
  const { width, height } = box
  const shown = reveal ? 1 - progress : progress
  if (shape === 'fade') return { d: `M0 0H${width}V${height}H0Z`, fillOpacity: shown }
  const d = shape === 'iris' ? irisPath(width / 2, height / 2, radius * shown) : wipePath(width, height, progress, reveal)
  return { d, fillOpacity: 1 }
}

const EMPTY_BOX: Box = { x: 0, y: 0, width: 0, height: 0 }

function Curtain({ motion: { playhead: { elapsed }, effect }, phase }: Readonly<{ motion: PageStep; phase: SharedValue<Phase> }>) {
  const { cover, reveal, color } = effect.params
  const { startMs, durationMs, ease } = effect
  const curve = useMemo(() => curveOf(ease, () => {}), [ease])
  const size = useSharedValue({ box: EMPTY_BOX, radius: 0 })
  const reduced = useDevice().reducedMotion
  const onLayout = ({ nativeEvent: { layout } }: LayoutChangeEvent) => {
    const { width, height } = layout
    const { radius } = curtainOrigin({ x: -1, y: -1 }, { left: 0, top: 0, width, height })
    size.value = { box: layout, radius: Math.hypot(width, height) * radius / (100 * Math.SQRT2) }
  }
  const paint = useAnimatedProps(() => {
    const current = phase.value
    if (reduced || current === 'source' || current === 'destination') return { d: '', fillOpacity: 0 }
    const second = current === 'committed'
    const progress = clamp01((elapsed.value - startMs) / (durationMs / 2) - Number(second))
    return curtainPaint(second ? reveal! : cover!, size.value, clamp01(applyCurve(curve, progress)), second)
  })
  return <View style={[StyleSheet.absoluteFill, { zIndex: 1 }]} onLayout={onLayout} {...NO_ACCESS}>
    <Svg width="100%" height="100%"><AnimatedPath fill={processColor(color) == null ? '#24233b' : color} animatedProps={paint} /></Svg>
  </View>
}

function WipeContent({ motion: { playhead: { samples }, index }, children }: Readonly<{ motion: PageStep; children: ReactNode }>) {
  const reduced = useDevice().reducedMotion
  const offset = useDerivedValue(() => reduced ? 0 : (1 - clamp01(samples.value[index]!.progress)) * 100)
  const mask = useAnimatedStyle(() => ({ transform: [{ translateY: `${-offset.value}%` }] }))
  const content = useAnimatedStyle(() => ({ transform: [{ translateY: `${offset.value}%` }] }))
  return <View style={{ overflow: 'hidden' }}>
    <Animated.View style={[{ overflow: 'hidden' }, mask]}><Animated.View style={content}>{children}</Animated.View></Animated.View>
  </View>
}

function PageSwap({ motion, onSwap, parts, children }: Readonly<PageInputs & { motion: PageStep; parts?: KuiParts; children: ReactNode }>) {
  const swap = useSwap(motion, onSwap)
  return motion.effect.effect === 'curtain' ? <>{children}{swap.phase !== 'destination' && <Curtain motion={motion} phase={swap.published} />}</>
    : <>{children}<LivePair motion={motion} swap={swap} parts={parts!} /></>
}

/** @returns The page surface for a bound renderer, or the original host children. */
export function pageContent(children: ReactNode, bound: CompiledDeclaration | undefined, playhead: KuiController, data: PageInputs & { parts?: KuiParts }): ReactNode {
  const steps = bound?.steps ?? []
  const index = steps.findIndex(({ renderer }) => renderer === 'page')
  const effect = steps[index]
  if (!effect) return children
  const motion = { effect, index, playhead }
  return effect.effect === 'curtain-wipe' ? <WipeContent motion={motion}>{children}</WipeContent>
    : <PageSwap key={effect.effect} motion={motion} {...data}>{children}</PageSwap>
}
