import { createContext, useCallback, useContext, useMemo, useState } from 'react'
import type { ComponentProps } from 'react'
import { I18nManager, Platform, StyleSheet, View } from 'react-native'
import type { NativeScrollEvent, ScrollView } from 'react-native'
import Animated, { measure, useAnimatedProps, useAnimatedReaction, useAnimatedRef, useAnimatedScrollHandler, useComposedEventHandler, useDerivedValue, useSharedValue } from 'react-native-reanimated'
import type { AnimatedRef, SharedValue } from 'react-native-reanimated'
import Svg, { Circle } from 'react-native-svg'
import { scheduleOnRN } from 'react-native-worklets'
import { progressFrom, stepIndexAt } from '../../shared/scroll/progress.js'
import type { ViewportSize } from '../../shared/scroll/progress.js'
import type { CompiledDeclaration } from '../compile/types.js'
import { useDevice } from '../device.js'
import { buildPlan, sampleDeclaration } from '../playhead/sample.js'
import type { StepSample } from '../playhead/sample.js'
import { pinFrame, pinLengths, REST_PIN } from './pin.js'
import type { PinFrame, PinTrack } from './pin.js'
import type { ScrubTrack } from './scrub.js'
import { sceneUsesScroll } from '../scene-track.js'
import { sectionProgress, timelineProgress } from './timeline.js'
import type { ScrollMetrics, ScrollTimeline, ViewBounds } from './timeline.js'
import type { ScrollRef } from './ScrollView.js'

type ScrollProps = ComponentProps<typeof ScrollView>
interface ScrollSource {
  metrics: SharedValue<ScrollMetrics>
  ref: AnimatedRef<ScrollRef>
  parent: ScrollSource | null
  axis: 'x' | 'y'
  rtl: boolean
  physicalX: boolean
  autoInset: boolean
  pinViewport?: ViewportSize
}
export const ScrollSourceContext = createContext<ScrollSource | null>(null)

type SourceProps = Pick<ScrollProps, 'horizontal' | 'contentOffset' | 'contentInset' | 'contentInsetAdjustmentBehavior' | 'onScroll'>

function initialMetrics({ contentInset, contentOffset }: SourceProps, rtl: boolean): ScrollMetrics {
  const { left = 0, right = 0, top = 0, bottom = 0 } = contentInset ?? {}
  return {
    x: { offset: contentOffset?.x, viewport: 0, content: 0, start: rtl ? right : left, end: rtl ? left : right },
    y: { offset: contentOffset?.y, viewport: 0, content: 0, start: top, end: bottom },
  }
}

function receiveMetrics(metrics: SharedValue<ScrollMetrics>, event: NativeScrollEvent, rtl: boolean) {
  'worklet'
  const { contentInset, contentSize, contentOffset, layoutMeasurement } = event
  if (!contentInset || !contentSize || !layoutMeasurement) return
  metrics.value = {
    x: { offset: contentOffset.x, content: contentSize.width, viewport: layoutMeasurement.width,
      start: rtl ? contentInset.right : contentInset.left, end: rtl ? contentInset.left : contentInset.right },
    y: { offset: contentOffset.y, content: contentSize.height, viewport: layoutMeasurement.height,
      start: contentInset.top, end: contentInset.bottom },
  }
}

function useScrollEvents({ metrics, rtl }: ScrollSource, onScroll: ScrollProps['onScroll'], invalidate: (() => void) | undefined,
  observe: ((event: NativeScrollEvent) => void) | undefined,
) {
  const animated = onScroll && typeof onScroll !== 'function' ? onScroll : null
  const invalidateOnUI = animated ? invalidate : undefined
  const observeOnUI = animated ? observe : undefined
  const receive = useAnimatedScrollHandler((event: NativeScrollEvent) => {
    'worklet'
    receiveMetrics(metrics, event, rtl)
    if (invalidateOnUI) scheduleOnRN(invalidateOnUI)
    if (observeOnUI) scheduleOnRN(observeOnUI, event)
  })
  const handler = useComposedEventHandler([receive, animated])
  if (animated) return { onScroll: handler }
  // Reanimated registers the explicit event name from either prop. Keep onScroll last so its
  // PropsFilter forwards the app's original RN SyntheticEvent through the native scroll component.
  const jsHandler: ScrollProps['onScroll'] = (event) => {
    invalidate?.()
    observe?.(event.nativeEvent)
    onScroll?.(event)
  }
  return { onScrollWorklet: handler, onScroll: jsHandler }
}

/** One native event subscription supplies the UI thread. Reanimated keeps the real RN JS event. */
export function useScrollSource(props: SourceProps, invalidate?: () => void, pinViewport?: ViewportSize,
  observe?: (event: NativeScrollEvent) => void,
) {
  const parent = useContext(ScrollSourceContext)
  const ref = useAnimatedRef<ScrollRef>()
  const rtl = I18nManager.getConstants().isRTL
  const physicalX = rtl && Platform.OS === 'android'
  const axis = props.horizontal ? 'x' : 'y'
  const adjustment = props.contentInsetAdjustmentBehavior
  const autoInset = Platform.OS === 'ios' && adjustment !== undefined && adjustment !== 'never'
  const metrics = useSharedValue(initialMetrics(props, rtl))
  const source = useMemo<ScrollSource>(() => ({ metrics, ref, axis, rtl, physicalX, parent, autoInset, pinViewport }), [metrics, ref, axis, rtl, physicalX, parent, autoInset, pinViewport])
  const events = useScrollEvents(source, props.onScroll, invalidate, observe)
  const layout: NonNullable<ScrollProps['onLayout']> = ({ nativeEvent: { layout: { width, height } } }) => {
    metrics.modify((last) => {
      'worklet'
      return { x: { ...last.x, viewport: width }, y: { ...last.y, viewport: height } }
    })
  }
  const contentSize = (width: number, height: number) => {
    metrics.modify((last) => {
      'worklet'
      return { x: { ...last.x, content: width }, y: { ...last.y, content: height } }
    })
  }
  return { source, layout, contentSize, events }
}

export interface ScrollProgress {
  progress: number
  step: number
  /** Present for a pin or horizontal strip, while its view is held against the viewport. */
  holding?: boolean
}

function rootSource(source: ScrollSource | null): ScrollSource | null {
  while (source?.parent) source = source.parent
  return source
}

function readBounds(subject: AnimatedRef<View>, source: AnimatedRef<ScrollRef>, axis: 'x' | 'y', rtl: boolean): ViewBounds | undefined {
  'worklet'
  const viewport = measure(source)
  const target = measure(subject)
  if (!viewport || !target) return undefined
  if (axis === 'y') return { leading: target.pageY - viewport.pageY, size: target.height }
  const left = target.pageX - viewport.pageX
  return { leading: rtl ? viewport.width - left - target.width : left, size: target.width }
}

function useScrollOutput({ steps, progress, pin }: { steps?: number; progress: SharedValue<number>; pin?: SharedValue<PinFrame> },
  onProgress: ((value: ScrollProgress) => void) | undefined, reducedMotion: boolean,
) {
  useAnimatedReaction(
    () => {
      if (!onProgress || reducedMotion) return null
      if (pin) {
        const value = pin.value
        return { progress: value.progress, step: 0, holding: value.holding }
      }
      if (steps === undefined) return null
      return { progress: progress.value, step: stepIndexAt(progress.value, steps) }
    },
    (value, previous) => {
      if (value && (value.progress !== previous?.progress || value.holding !== previous?.holding)) scheduleOnRN(onProgress!, value)
    },
  )
}

const SCENE_VIEW: ScrollTimeline = { kind: 'view', axis: 'y', root: false, range: [{ percent: 0 }, { percent: 100 }] }

function sceneScrollTrack(steps: CompiledDeclaration['steps']) {
  return steps.find(({ style }) => sceneUsesScroll(style.scene))?.style.scene
}

function sourceWarning(required: boolean, source: ScrollSource | null) {
  if (required && !source) return ['scroll effects require a Kui.ScrollView or Kui.FlatList ancestor']
}

function bindingFor(compiled: CompiledDeclaration | undefined, nearest: ScrollSource | null) {
  const { scroll: explicit, steps } = compiled ?? { steps: [] }
  const scene = sceneScrollTrack(steps)
  const timeline = explicit ?? (scene && SCENE_VIEW)
  const track = steps.find((step) => step.renderer === 'scroll-progress')?.style.scrollProgress
  const root = timeline ? timeline.root : track?.page
  const source = root ? rootSource(nearest) : nearest
  const required = [explicit, track, scene?.kind === 'scene'].some(Boolean)
  const warning = sourceWarning(required, source)
  return { timeline, explicit, track, source, warning }
}

function bindingAxes({ timeline, track, source }: ReturnType<typeof bindingFor>) {
  const axis = timeline?.axis ?? source?.axis ?? 'y'
  const needsBounds = timeline?.kind === 'view' || track?.page === false
  return { axis, needsBounds, reverseOffset: source?.physicalX === true && axis === 'x' }
}

function useScrollProgress(binding: ReturnType<typeof bindingFor>, pin: PinTrack | undefined, nearest: ScrollSource | null) {
  const { timeline, track, source } = binding
  const { axis, needsBounds, reverseOffset } = bindingAxes(binding)
  const subject = useAnimatedRef<View>()
  const revision = useSharedValue(0)
  const [height, setHeight] = useState(0)
  const layout = useCallback<NonNullable<ScrollProps['onLayout']>>(({ nativeEvent }) => {
    if (pin) setHeight(nativeEvent.layout.height)
    revision.modify((value) => {
      'worklet'
      return value + 1
    })
  }, [revision, pin])
  const { metrics, ref, rtl } = source ?? {}
  const pinMetrics = pin ? nearest?.metrics : undefined
  const pinRef = pin ? nearest?.ref : undefined
  const bounds = useDerivedValue(() => {
    // Both a scroll event and a layout revision can move the flow anchor.
    if (!metrics || !needsBounds || revision.value === 0 || metrics.value[axis].viewport <= 0) return undefined
    return readBounds(subject, ref!, axis, rtl!)
  })
  const progress = useDerivedValue(() => {
    if (!metrics) return 0
    const frame = metrics.value
    const view = bounds.value
    if (timeline) return timelineProgress(timeline, frame[axis], reverseOffset, view)
    return track ? sectionProgress(track, frame, { axis, reverseOffset, bounds: view }) : 0
  })
  const pinBounds = useDerivedValue(() => {
    if (!pinMetrics || revision.value === 0 || pinMetrics.value.y.viewport <= 0) return undefined
    return readBounds(subject, pinRef!, 'y', false)
  })
  return { progress, pinBounds, height, target: needsBounds || pin ? { subject, layout } : undefined }
}

function pinBinding(options: PinTrack | undefined, nearest: ScrollSource | null, reducedMotion: boolean, scrub?: ScrubTrack) {
  const viewport = nearest?.pinViewport
  const range = options ?? scrub?.range
  if (!viewport) {
    if (!range) return {}
    const effect = scrub ? 'scroll scrub effects' : 'pinning and horizontal travel'
    return { warning: [`${effect} require a vertical Kui.ScrollView ancestor`] }
  }
  if (reducedMotion) return { viewport }
  return { pin: range?.spacer ? range : options, range, viewport }
}

function usePinMotion(
  { pin, range, viewport }: ReturnType<typeof pinBinding>, nearest: ScrollSource | null,
  { pinBounds, height }: ReturnType<typeof useScrollProgress>,
) {
  const { distance, top } = range ? pinLengths(range, height, viewport!) : { distance: 0, top: 0 }
  const metrics = nearest?.metrics
  const spacer = pin?.spacer === true
  const held = pin !== undefined
  const frame = useDerivedValue(() => {
    if (distance <= 0) return REST_PIN
    const view = pinBounds.value
    const y = metrics!.value.y
    if (held) return pinFrame(y, view, { distance, top, spacer })
    return view ? { ...REST_PIN, progress: progressFrom(view.leading - y.start, distance) } : REST_PIN
  })
  return { frame, pin: pin && { frame, space: spacer ? distance : 0, travel: pin.travel, rtl: nearest!.rtl } }
}

function scrollWarnings(binding: ReturnType<typeof bindingFor>, geometry: ReturnType<typeof pinBinding>, nearest: ScrollSource | null) {
  const warnings = geometry.warning ?? binding.warning
  const adjustedTimeline = Boolean(binding.timeline ?? binding.track) && binding.source?.autoInset
  const adjustedPin = geometry.range && nearest?.autoInset
  if (!adjustedTimeline && !adjustedPin) return warnings
  return [...(warnings ?? []), 'iOS scroll effects cannot read automatic safe-area insets. Use contentInsetAdjustmentBehavior="never" and explicit contentInset.']
}

export function useScrollBinding(compiled: CompiledDeclaration | undefined, onProgress: ((value: ScrollProgress) => void) | undefined) {
  const nearest = useContext(ScrollSourceContext)
  const { reducedMotion } = useDevice()
  const binding = bindingFor(compiled, nearest)
  const { explicit: timeline, track, source } = binding
  const scrub = compiled?.steps.find((step) => step.style.scrub)?.style.scrub
  const pinOptions = compiled?.steps.find((step) => step.style.pin)?.style.pin
  const geometry = pinBinding(pinOptions, nearest, reducedMotion, scrub)
  const scroll = useScrollProgress(binding, geometry.range, nearest)
  const { progress, target } = scroll
  const { pin, frame } = usePinMotion(geometry, nearest, scroll)
  const plan = useMemo(() => timeline && buildPlan(compiled, () => {}), [timeline, compiled])
  const hasSource = source !== null
  const samples = useDerivedValue(() => plan && hasSource ? sampleDeclaration(plan, progress.value) : [])
  useScrollOutput({ steps: track?.steps, progress, pin: pin?.frame }, onProgress, reducedMotion)
  return {
    target, progress, samples: timeline ? samples : undefined, reducedMotion, managed: geometry.viewport !== undefined,
    pin, scrub: scrub && { track: scrub, frame, enabled: Boolean(geometry.range) },
    warning: scrollWarnings(binding, geometry, nearest),
  }
}

const AnimatedCircle = Animated.createAnimatedComponent(Circle)

export function ScrollRing({ samples, step, length, reduced }: Readonly<{
  samples: SharedValue<StepSample[]>; step: number; length: number; reduced: boolean
}>) {
  const animatedProps = useAnimatedProps(() => ({
    strokeDashoffset: reduced ? 0 : length * (1 - (samples.value[step]?.progress ?? 0)),
  }))
  const radius = length / (2 * Math.PI)
  return (
    <Svg style={StyleSheet.absoluteFill} viewBox="-12 -12 24 24" pointerEvents="none">
      <AnimatedCircle r={radius} transform={`rotate(-90) scale(${10 / radius})`} fill="none" stroke="#4f46e5"
        strokeWidth={radius / 5} strokeDasharray={[length, length]} animatedProps={animatedProps} />
    </Svg>
  )
}
