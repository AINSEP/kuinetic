import { useLayoutEffect, useRef } from 'react'
import type { ComponentRef, ReactNode, RefObject } from 'react'
import { RefreshControl, StyleSheet, Text, View } from 'react-native'
import type { GestureResponderEvent, PressableStateCallbackType, ViewProps } from 'react-native'
import Animated, { useAnimatedStyle, useSharedValue } from 'react-native-reanimated'
import Svg, { Circle, Defs, LinearGradient, Rect, Stop } from 'react-native-svg'
import type { ActivationSpec } from '../../shared/activation.js'
import { startsOnEdge } from '../activation.js'
import type { Edge } from '../activation.js'
import type { TrackDeclaration } from '../../shared/motion/descriptors.js'
import type { ResolvedEffect } from '../compile/resolve.js'
import { quantity, styleTrackOf } from '../compile/styles.js'
import type { CompiledDeclaration, CompiledStep, StyleTrack } from '../compile/types.js'
import { useDevice } from '../device.js'
import { playbackCancellation } from '../playhead/index.js'
import type { KuiController } from '../playhead/index.js'
import type { KuiParts } from '../renderers.js'
import { styleAt, valueAt } from '../style.js'
import { ParticlePool, RipplePaint, prepareParticles } from './bursts.js'
import type { BurstFrame, Particles, Point, Ripple } from './bursts.js'

type Indicator = 'skeleton-shimmer' | 'spinner' | 'spinner-ring' | 'spinner-dots' | 'progress-indeterminate'
export type FeedbackTrack = { kind: 'indicator'; shape: Indicator; size: number }
  | { kind: 'copy' | 'refresh' } | Particles | Ripple

/** App-owned actions and controlled state for feedback hosts. */
export interface FeedbackInputs {
  onCopy?: () => void | Promise<void>
  onRefresh?: () => void | Promise<void>
  refreshing?: boolean
}

const INDICATORS = new Set<string>(['skeleton-shimmer', 'spinner', 'spinner-ring', 'spinner-dots', 'progress-indeterminate'])
const INK = '#176181'
const CENTER = { x: 0, y: 0 }

function mapTrack(effect: ResolvedEffect, map: (declaration: TrackDeclaration) => TrackDeclaration | null): ResolvedEffect {
  return { ...effect, tracks: effect.tracks.map((track) => ({ ...track, stops: track.stops.map((stop) => ({
    ...stop, declarations: stop.declarations.flatMap((declaration) => map(declaration) ?? []),
  })) })) }
}

function convertTrack(shape: Indicator, declaration: TrackDeclaration): TrackDeclaration {
  const { property, values } = declaration
  if (shape === 'skeleton-shimmer') {
    const value = parseFloat((values[0] as { literal: string }).literal)
    return { property: 'translate', values: [{ literal: `${-value / 2}%` }] }
  }
  if (shape === 'progress-indeterminate' && property === 'scale') {
    return { property, values: [{ literal: (values[0] as { literal: string }).literal.split(' ')[0]! }] }
  }
  return declaration
}

function indicator(effect: ResolvedEffect, shape: Indicator) {
  const { track, problems } = styleTrackOf(mapTrack(effect, (declaration) => convertTrack(shape, declaration)))
  const scale = track.channels.find((channel) => channel.channel === 'scale')
  if (shape === 'progress-indeterminate') {
    scale!.channel = 'scaleX'
    track.origin = '0% 50%'
  }
  const size = shape === 'spinner-dots' ? quantity(effect.params.dotSize!, 'length') : undefined
  const dotSize = size && 'value' in size && size.value.unit === 'px' ? Math.max(0, size.value.value) : 8
  return prepared({ ...track, feedback: { kind: 'indicator', shape, size: dotSize } }, [`feedback:${shape}`], problems)
}

function prepared(style: StyleTrack, channels: string[], problems: string[] = []) {
  return { renderer: 'feedback' as const, style, channels, problems }
}

export function prepareFeedback(effect: ResolvedEffect) {
  const { name } = effect.spec
  const { params } = effect
  if (INDICATORS.has(name)) return indicator(effect, name as Indicator)
  if (name === 'copy-confirm') {
    const { track, problems } = styleTrackOf(effect)
    return prepared({ ...track, feedback: { kind: 'copy' } }, ['feedback:confirmation'], problems)
  }
  if (name === 'pull-to-refresh') return prepared({ channels: [], feedback: { kind: 'refresh' } }, ['feedback:refresh'])
  if (name === 'ripple') {
    const { track, problems } = styleTrackOf(mapTrack(effect, ({ property, values }) => ({
      property: property === '--kui-ripple-progress' ? 'scale' : 'opacity', values,
    })))
    const feedback: Ripple = { kind: 'ripple', pointer: params.origin === 'pointer', color: params.color || INK,
      start: Number(params.startScale), extent: Number(params.extent) }
    return prepared({ ...track, feedback }, ['feedback:ripple'], problems)
  }
  if (name === 'heart-burst' || name === 'confetti-burst') {
    const { track, problems } = styleTrackOf(mapTrack(effect, (declaration) => declaration.property === 'scale' ? declaration : null))
    return prepared({ ...track, feedback: prepareParticles(effect, name === 'heart-burst') }, ['scale', 'feedback:particles'], problems)
  }
}

/** Native uses the shared wobble's neutral horizontal and angle factors. */
export function feedbackStyle(effect: ResolvedEffect): ResolvedEffect {
  if (effect.spec.name !== 'wobble') return effect
  return mapTrack(effect, (declaration) => ({
    ...declaration,
    values: declaration.values.map((value) => 'literal' in value ? {
      literal: value.literal.replace(/^calc\((-?\d+(?:px|deg)) \* var\(--kui-wobble-(?:x|angle), 1\)\)$/, '$1'),
    } : value),
  }))
}

function Skeleton() {
  return (
    <Svg width="100%" height="100%">
      <Defs>
        <LinearGradient id="band" x1="0%" x2="100%" y1="0%" y2="24%">
          <Stop offset="30%" stopColor="white" stopOpacity={0} />
          <Stop offset="50%" stopColor="white" stopOpacity={0.18} />
          <Stop offset="70%" stopColor="white" stopOpacity={0} />
        </LinearGradient>
      </Defs>
      <Rect width="100%" height="100%" fill="url(#band)" />
    </Svg>
  )
}

function Spinner({ shape, size }: Readonly<{ shape: Indicator; size: number }>) {
  if (shape === 'spinner-dots') {
    return (
      <Svg width={size * 5} height={size}>
        {[0.5, 2.5, 4.5].map((x) => <Circle key={x} cx={x * size} cy={size / 2} r={size / 2} fill={INK} />)}
      </Svg>
    )
  }
  const ring = shape === 'spinner-ring'
  return (
    <Svg width={28} height={28} viewBox="0 0 28 28">
      <Circle cx={14} cy={14} r={12} fill="none" stroke={INK} strokeWidth={3} opacity={0.2} />
      <Circle cx={14} cy={14} r={12} fill="none" stroke={INK} strokeWidth={3}
        strokeDasharray={ring ? [4, 4] : [19, 57]} />
    </Svg>
  )
}

type Layer = { step: CompiledStep; index: number }

function Loading({ layer, samples, reduced }: Readonly<{ layer: Layer; samples: BurstFrame['samples']; reduced: boolean }>) {
  const { step, index } = layer
  const { shape, size } = step.style.feedback as Extract<FeedbackTrack, { kind: 'indicator' }>
  const style = { ...step.style, feedback: undefined }
  const paint = { steps: [{ step: index, infinite: true, additive: false, track: style }], base: { opacity: 1, transform: [] }, dir: 1 }
  const animated = useAnimatedStyle(() => reduced ? { opacity: 1, transform: [] } : styleAt(paint, samples.value, false), [paint, reduced, samples])
  if (shape === 'skeleton-shimmer') return (
    <View style={[StyleSheet.absoluteFill, { overflow: 'hidden', backgroundColor: '#2a2422' }]} pointerEvents="none">
      {!reduced && <Animated.View style={[{ width: '200%', height: '100%' }, animated]}><Skeleton /></Animated.View>}
    </View>
  )
  if (shape === 'progress-indeterminate') return (
    <View style={{ height: 4, overflow: 'hidden', backgroundColor: '#d8e8ef' }} pointerEvents="none">
      <Animated.View style={[{ flex: 1, backgroundColor: INK }, animated]} />
    </View>
  )
  return <Animated.View style={animated} pointerEvents="none"><Spinner shape={shape} size={size} /></Animated.View>
}

function Confirmation({ layer, frame, succeeded, children }: Readonly<{
  layer: Layer; frame: BurstFrame; succeeded: ReturnType<typeof useSharedValue<boolean>>; children: ReactNode
}>) {
  const { samples, state } = frame
  const { index, step } = layer
  const opacity = step.style.channels[0]!
  const animated = useAnimatedStyle(() => ({
    opacity: succeeded.value && state.value !== 'idle' ? valueAt(opacity, samples.value[index]!.progress, 0, 1) : 0,
  }), [opacity, samples, index, state, succeeded])
  return (
    <Animated.View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
      style={[styles.confirmation, animated]}>{children ?? <Text>Copied</Text>}</Animated.View>
  )
}

function Layers({ layers, playhead, origin, succeeded, parts }: Readonly<{
  layers: Layer[]; playhead: KuiController; origin: BurstFrame['origin']
  succeeded: ReturnType<typeof useSharedValue<boolean>>; parts: KuiParts | undefined
}>) {
  const reduced = useDevice().reducedMotion === true
  const center = useSharedValue(CENTER)
  const { samples, state } = playhead
  return layers.map((layer) => {
    const { step, index } = layer
    const mark = step.style.feedback!
    const frame = { samples, state, index, reduced, origin, center }
    if (mark.kind === 'indicator') return <Loading key={step.index} layer={layer} samples={samples} reduced={reduced} />
    if (mark.kind === 'copy') return (
      <Confirmation key={step.index} layer={layer} frame={frame} succeeded={succeeded}>{parts?.confirmation}</Confirmation>
    )
    return (
      <View key={step.index} pointerEvents="none" style={StyleSheet.absoluteFill} onLayout={({ nativeEvent: { layout } }) => {
        center.value = { x: layout.width / 2, y: layout.height / 2 }
      }}>
        {mark.kind === 'ripple' ? <RipplePaint mark={mark} track={step.style.channels} frame={frame} />
          : <ParticlePool mark={mark as Particles} frame={frame} />}
      </View>
    )
  })
}

interface FeedbackRuntime {
  bound: CompiledDeclaration | undefined
  playhead: KuiController
  inputs: FeedbackInputs | undefined
  parts: KuiParts | undefined
  active: boolean
  restart: () => void
  spec: ActivationSpec | undefined
  node: RefObject<Pick<ComponentRef<typeof View>, 'measure'> | null>
}

export function feedbackWaits(bound: CompiledDeclaration | undefined, pressable: boolean) {
  return bound?.steps.some(({ style: { feedback } }) =>
    feedback && (feedback.kind === 'copy' || feedback.kind === 'refresh' || (pressable && isBurst(feedback)))) ? 'manual' : undefined
}

function isBurst(mark: FeedbackTrack): mark is Particles | Ripple {
  return mark.kind === 'ripple' || mark.kind === 'particles'
}

function useAction(scope: object | undefined, succeeded: ReturnType<typeof useSharedValue<boolean>>) {
  const pending = useRef<object | null>(null)
  useLayoutEffect(() => {
    succeeded.value = false
    return () => { pending.current = null }
  }, [scope, succeeded])
  return async (action: FeedbackInputs['onCopy'], success?: () => void) => {
    if (!scope || !action || pending.current) return
    const token = {}
    pending.current = token
    try {
      await action()
      if (pending.current === token) success?.()
    } catch {
      // App actions own error handling. A failed request never confirms success.
    } finally {
      if (pending.current === token) pending.current = null
    }
  }
}

/** Convert the root-space touch to the Pressable's paint space before starting the burst. */
function useBurstOrigin(origin: BurstFrame['origin'], scope: object | undefined, node: FeedbackRuntime['node']) {
  const version = useRef(0)
  useLayoutEffect(() => () => { version.current += 1 }, [scope])
  return ({ nativeEvent: { pageX, pageY } }: GestureResponderEvent, activate: () => void) => {
    const request = ++version.current
    const host = node.current
    if (!Number.isFinite(pageX) || !Number.isFinite(pageY) || !host) {
      origin.value = null
      activate()
      return
    }
    host.measure((...[, , , , left, top]) => {
      if (request !== version.current) return
      origin.value = { x: pageX - left, y: pageY - top }
      activate()
    })
  }
}

export function useFeedback({ bound, playhead, inputs, parts, active, restart, spec, node }: FeedbackRuntime) {
  const origin = useSharedValue<Point | null>(null)
  const succeeded = useSharedValue(false)
  const layers = (bound?.steps ?? []).flatMap((step, index) => step.style.feedback ? [{ step, index }] : [])
  const refresh = layers.some(({ step }) => step.style.feedback!.kind === 'refresh')
  const paint = layers.filter(({ step }) => step.style.feedback!.kind !== 'refresh')
  const busy = paint.some(({ step }) => step.style.feedback!.kind === 'indicator')
  const copy = paint.some(({ step }) => step.style.feedback!.kind === 'copy')
  const bursts = paint.map(({ step }) => step.style.feedback!).filter(isBurst)
  const pointer = bursts.some(({ pointer }) => pointer)
  const scope = active ? playhead : undefined
  const action = useAction(scope, succeeded)
  const atOrigin = useBurstOrigin(origin, scope, node)
  const implicit = bursts.length > 0 && playhead.declaration?.parsed.activation === undefined
  const press = (event: GestureResponderEvent, edge: Edge, activate: () => void) => {
    if (!active) return activate()
    if (copy && edge === 'press') {
      succeeded.value = false
      const cancellation = playbackCancellation(playhead)
      void action(inputs?.onCopy, () => {
        if (cancellation !== playbackCancellation(playhead)) return
        succeeded.value = true
        restart()
      })
    }
    const automatic = implicit && edge === 'press'
    const start = () => {
      if (automatic) restart()
      activate()
    }
    if (pointer && (automatic || startsOnEdge(spec, edge))) atOrigin(event, start)
    else start()
  }
  const refreshing = inputs?.refreshing === true
  return {
    busy,
    press,
    layer: paint.length > 0 ? <Layers layers={paint} playhead={playhead} origin={origin} succeeded={succeeded} parts={parts} /> : null,
    refreshControl: refresh ? <RefreshControl refreshing={refreshing} onRefresh={() => {
      if (!refreshing) void action(inputs?.onRefresh)
    }} /> : undefined,
  }
}

export function feedbackProps(
  feedback: ReturnType<typeof useFeedback>, children: ReactNode | ((state: PressableStateCallbackType) => ReactNode),
  accessibilityState: ViewProps['accessibilityState'],
) {
  const { layer, busy, refreshControl } = feedback
  let content = children
  if (layer) {
    const attach = (value: ReactNode) => <>{value}{layer}</>
    content = typeof children === 'function' ? (state: PressableStateCallbackType) => attach(children(state)) : attach(children)
  }
  return {
    children: content,
    ...(busy && { accessibilityState: { busy: true, ...accessibilityState } }),
    ...(refreshControl && { refreshControl }),
  }
}

const styles = StyleSheet.create({
  confirmation: { position: 'absolute', bottom: 0, end: 0, backgroundColor: '#e4f1e8', paddingHorizontal: 6 },
})
