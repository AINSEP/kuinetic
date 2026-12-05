import { Children, createContext, isValidElement, useCallback, useContext, useLayoutEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { Platform, StyleSheet, Text, View } from 'react-native'
import type { LayoutRectangle, PressableProps, ViewProps } from 'react-native'
import { GestureStateManager, useManualGesture } from 'react-native-gesture-handler'
import type { GestureTouchEvent, TouchData } from 'react-native-gesture-handler'
import Animated, { useAnimatedProps, useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated'
import type { SharedValue } from 'react-native-reanimated'
import { scheduleOnRN, scheduleOnUI } from 'react-native-worklets'
import Svg, { Circle, Defs, RadialGradient, Stop } from 'react-native-svg'
import type { CircleProps } from 'react-native-svg'
import { MAGNETIC_PRESETS } from '../../shared/gesture/descriptors.js'
import { STATE_PRESET_DESCRIPTORS } from '../../shared/motion/states.js'
import { cursorDotTarget, hostLocalPoint, sampleDistanceMove } from '../../shared/pointer/cursor.js'
import { POINTER_PRESET_DESCRIPTORS } from '../../shared/pointer/descriptors.js'
import { magneticTarget } from '../../shared/pointer/magnetic.js'
import type { PointerRect } from '../../shared/pointer/magnetic.js'
import { PROXIMITY_FIELD_PRESET_DESCRIPTORS, PROXIMITY_GLOW_PRESET_DESCRIPTORS } from '../../shared/pointer/proximity.js'
import { focusTiltAngles, layerOffset, parallaxOffset, tiltAngles } from '../../shared/pointer/tilt.js'
import type { ResolvedEffect } from '../compile/resolve.js'
import type { CompiledDeclaration } from '../compile/types.js'
import { KuiContext } from '../context.js'
import { useDevice } from '../device.js'
import type { KuiParts } from '../renderers.js'
import { FOCUS } from './tracks.js'

type Point = { x: number; y: number }
type Spring = { stiffness: number; damping: number; mass: number }
type Group = { kind: 'group-dim' | 'group-expand'; factor: number; duration: number }
type Trail = { kind: 'cursor-trail'; spacing: number }
type Dot = { kind: 'dot'; spring: Spring; center: boolean; label: string; invert: boolean }
type Glow = { kind: 'proximity-glow'; radius: number; width: number; outset: number; color: string }
export type TouchTrack = Group | Trail | Dot | Glow
  | { kind: 'magnetic'; radius: number; strength: number; spring: Spring }
  | { kind: 'tilt-3d'; angle: number; perspective: number }
  | { kind: 'tilt-parallax'; strength: number }
  | { kind: 'proximity-field' | 'cursor-spotlight' }

const PRESETS = new Set([
  ...MAGNETIC_PRESETS, ...POINTER_PRESET_DESCRIPTORS, ...PROXIMITY_FIELD_PRESET_DESCRIPTORS,
  ...PROXIMITY_GLOW_PRESET_DESCRIPTORS, ...STATE_PRESET_DESCRIPTORS.filter(({ name }) => name !== 'press-depth'),
].map(({ name }) => name))

export const touchPreset = (name: string) => PRESETS.has(name)
const supportsDifference = () => Platform.OS === 'ios' || (Platform.OS === 'android' && Number(Platform.Version) >= 29)

function nativeLength(value: string, key: string, fallback: number, warn: (message: string) => void) {
  if (/^-?(?:\d+(?:\.\d+)?|\.\d+)(?:px)?$/.test(value)) return parseFloat(value)
  warn(`parameter "${key}" needs a native length in px`)
  return fallback
}

function touchTrack({ primitive, params: p, durationMs }: ResolvedEffect, warn: (message: string) => void): TouchTrack {
  const length = (key: string, fallback: number) => nativeLength(p[key]!, key, fallback, warn)
  const spring = { stiffness: Number(p.stiffness), damping: Number(p.damping), mass: Number(p.mass) }
  switch (primitive.id) {
    case 'magnetic': return { kind: 'magnetic', radius: Number(p.radius), strength: Number(p.strength), spring }
    case 'tilt-3d': return { kind: 'tilt-3d', angle: Number(p.maxAngle), perspective: Math.max(1, length('perspective', 800)) }
    case 'tilt-parallax': return { kind: 'tilt-parallax', strength: Number(p.strength) }
    case 'group-dim': return { kind: 'group-dim', factor: parseFloat(p.opacity!), duration: durationMs }
    case 'group-expand': return { kind: 'group-expand', factor: Number(p.grow), duration: durationMs }
    case 'proximity-field': return { kind: 'proximity-field' }
    case 'proximity-glow': return {
      kind: 'proximity-glow', radius: Math.max(1, length('radius', 220)), width: length('width', 1),
      outset: length('outset', 0), color: p.color || '#72bfff',
    }
    default: return cursorTrack(primitive.id, p, spring, warn)
  }
}

function cursorTrack(id: string, p: Record<string, string>, spring: Spring, warn: (message: string) => void): TouchTrack {
  if (id === 'cursor-trail') {
    if (p.images) warn('parameter "images" is browser-only; use the native trail part')
    return { kind: 'cursor-trail', spacing: Math.max(1, nativeLength(p.spacing!, 'spacing', 60, warn)) }
  }
  if (id === 'cursor-spotlight') {
    if (p.gradient !== 'radial') warn('native spotlight uses a radial gradient')
    return { kind: 'cursor-spotlight' }
  }
  return dotTrack(id, p, spring, warn)
}

function dotTrack(id: string, p: Record<string, string>, spring: Spring, warn: (message: string) => void): Dot {
  const invert = id === 'cursor-invert' && supportsDifference()
  if (id === 'cursor-invert' && !invert) warn('difference blend unavailable; using a high-contrast dot')
  if (p.over || p['dot-class'] || p.match === 'text') warn('CSS cursor selectors and text matching are browser-only')
  return { kind: 'dot', spring, center: p.snap === 'center', label: p.label!, invert }
}

export function prepareTouch(effect: ResolvedEffect) {
  const problems: string[] = []
  const touch = touchTrack(effect, (message) => problems.push(`"${effect.spec.name}": ${message}`))
  return { renderer: 'touch' as const, style: { channels: [], touch }, channels: [...effect.primitive.channels], problems }
}

const ZERO = { x: 0, y: 0 }
const INSETS = { scrollLeft: 0, scrollTop: 0, clientLeft: 0, clientTop: 0 }
const TRAIL_SLOTS = [0, 1, 2, 3]
const toRect = ({ x, y, width, height }: LayoutRectangle) => ({ left: x, top: y, width, height })
type TouchState = {
  bounds: SharedValue<PointerRect | undefined>
  point: SharedValue<Point | undefined>
}
type Tracking = TouchState & {
  finger: SharedValue<number | undefined>
  trail: SharedValue<{ previous?: Point; remainder: number; points: Point[] }>
  spacing: number | undefined
  show: (shown: boolean) => void
}
const Field = createContext<TouchState | undefined>(undefined)

function hasPoint(rect: PointerRect, { x, y }: Point) {
  'worklet'
  return x >= rect.left && x < rect.left + rect.width && y >= rect.top && y < rect.top + rect.height
}

function inside({ bounds, point }: TouchState): Point | undefined {
  'worklet'
  const p = point.value
  const box = bounds.value
  return p && box && hasPoint(box, p) ? p : undefined
}

const EMPTY_TRAIL = { remainder: 0, points: [] }

function advanceTrail(tracking: Tracking, p: Point | undefined) {
  'worklet'
  const { bounds, trail, spacing } = tracking
  const box = bounds.value
  if (!spacing || !p || !box || !hasPoint(box, p)) {
    trail.value = EMPTY_TRAIL
    return
  }
  const { previous, remainder } = trail.value
  const points = [...trail.value.points]
  const next = hostLocalPoint(p, box, INSETS)
  const carry = sampleDistanceMove(previous, next, remainder, { spacing, emit: (point) => points.unshift(point) })
  trail.value = { previous: next, remainder: carry, points: points.slice(0, TRAIL_SLOTS.length) }
}

function writePoint(tracking: Tracking, point: Point | undefined) {
  'worklet'
  const wasActive = Boolean(tracking.point.value)
  tracking.point.value = point
  if (tracking.spacing !== undefined) advanceTrail(tracking, point)
  if (wasActive !== Boolean(point)) scheduleOnRN(tracking.show, Boolean(point))
}

function readFinger(tracking: Tracking, touch: TouchData) {
  'worklet'
  writePoint(tracking, { x: touch.absoluteX, y: touch.absoluteY })
}

function clearTouch(tracking: Tracking) {
  'worklet'
  tracking.finger.value = undefined
  writePoint(tracking, undefined)
}

/** Observe raw RNGH touch coordinates without becoming a competing recognizer. */
export function useTouchGesture(tracking: Tracking | undefined, testID: string | undefined) {
  const finish = (event: GestureTouchEvent) => {
    'worklet'
    clearTouch(tracking!)
    GestureStateManager.fail(event.handlerTag)
  }
  return useManualGesture({
    enabled: Boolean(tracking), testID: tracking ? testID : undefined,
    onTouchesDown: ({ changedTouches }) => {
      'worklet'
      const touch = changedTouches[0]
      if (!touch || tracking!.finger.value !== undefined) return
      tracking!.finger.value = touch.id
      readFinger(tracking!, touch)
    },
    onTouchesMove: ({ changedTouches }) => {
      'worklet'
      const touch = changedTouches.find(({ id }) => id === tracking!.finger.value)
      if (touch) readFinger(tracking!, touch)
    },
    onTouchesUp: (event) => {
      'worklet'
      if (event.changedTouches.some(({ id }) => id === tracking!.finger.value)) finish(event)
    },
    onTouchesCancel: finish,
  })
}

export function touchPointer(tracking: Tracking, point: Point | undefined) {
  scheduleOnUI(() => {
    'worklet'
    if (tracking.finger.value === undefined) writePoint(tracking, point)
  })
}

export function useTouch(bound: CompiledDeclaration | undefined, active: boolean, parts: KuiParts | undefined) {
  const device = useDevice()
  const { focused } = useContext(KuiContext)
  const { tracks, group, spacing } = useMemo(() => {
    const tracks = (bound?.steps ?? []).flatMap(({ style }) => style.touch ? [style.touch] : [])
    return { tracks, group: tracks.find((t): t is Group => t.kind === 'group-dim' || t.kind === 'group-expand'),
      spacing: tracks.find((t): t is Trail => t.kind === 'cursor-trail')?.spacing }
  }, [bound])
  const field = useContext(Field)
  const point = useSharedValue<Point | undefined>(undefined)
  const bounds = useSharedValue<PointerRect | undefined>(undefined)
  const trail = useSharedValue<Tracking['trail']['value']>(EMPTY_TRAIL)
  const finger = useSharedValue<number | undefined>(undefined)
  const [shown, show] = useState(false)
  const tracking = useMemo(() => ({ bounds, point, finger, trail, show, spacing }), [bounds, point, finger, trail, spacing])
  const enabled = active && focused && device.active
  const live = enabled && !device.reducedMotion
  const observing = enabled && tracks.length > 0 && (live || Boolean(group))
  const listener = observing && tracks.some(({ kind }) => kind !== 'proximity-glow') ? tracking : undefined
  const read = useCallback((rect: LayoutRectangle) => { bounds.value = toRect(rect) }, [bounds])
  useLayoutEffect(() => {
    if (!listener) return
    return () => { scheduleOnUI(clearTouch, listener) }
  }, [listener])
  return { tracks, group, tracking, listener, onBounds: observing ? read : undefined, live, shown, field, parts }
}
type TouchRuntime = ReturnType<typeof useTouch>

function tiltPose(angle: number, focus: number, box: PointerRect | undefined, point: Point | undefined) {
  'worklet'
  if (box && point) return tiltAngles(point, box, angle)
  return focus & FOCUS ? focusTiltAngles(angle) : { rotateX: 0, rotateY: 0 }
}

function magneticPose(track: Extract<TouchTrack, { kind: 'magnetic' }>, box: PointerRect | undefined, p: Point | undefined) {
  'worklet'
  const offset = box && p ? magneticTarget(p, box, track.radius, track.strength) : ZERO
  return [{ translateX: withSpring(offset.x, track.spring) }, { translateY: withSpring(offset.y, track.spring) }]
}

function livePose(track: TouchTrack, { point, bounds }: TouchState, layered: boolean, focus: number): object[] {
  'worklet'
  const box = bounds.value
  if (track.kind === 'magnetic') return magneticPose(track, box, point.value)
  const p = inside({ bounds, point })
  const local = p && hostLocalPoint(p, box!, INSETS)
  if (track.kind === 'tilt-3d') {
    const tilt = tiltPose(track.angle, focus, box, local)
    return [{ perspective: track.perspective }, { rotateX: `${tilt.rotateX}deg` }, { rotateY: `${tilt.rotateY}deg` }]
  }
  if (track.kind === 'tilt-parallax' && !layered) {
    const offset = local ? parallaxOffset(local, box!, track.strength) : ZERO
    return [{ translateX: offset.x }, { translateY: offset.y }]
  }
  return []
}

export function touchTransform(tracks: TouchTrack[], tracking: TouchState, layered: boolean, focus: number): object[] {
  'worklet'
  return tracks.flatMap((track) => livePose(track, tracking, layered, focus))
}

function parallaxParts(parts: KuiParts | undefined) {
  return Object.entries(parts ?? {}).flatMap(([key, content]) => {
    const depth = Number(key.slice(6))
    return key.startsWith('layer:') && key.length > 6 && Number.isFinite(depth) ? [{ key, depth, content }] : []
  })
}

export function useTouchPaint({ live, tracks, tracking, parts }: TouchRuntime, input: SharedValue<number>) {
  return useMemo(() => live && tracks.length > 0 ? { tracks, tracking, input, layered: parallaxParts(parts).length > 0 } : undefined,
    [live, tracks, tracking, input, parts])
}

function ParallaxLayer({ box, strength, depth, children }: Readonly<{ box: TouchState; strength: number; depth: number; children: ReactNode }>) {
  const style = useAnimatedStyle(() => {
    const point = inside(box)
    const rect = box.bounds.value!
    const offset = point ? layerOffset(parallaxOffset(hostLocalPoint(point, rect, INSETS), rect, strength), depth) : ZERO
    return { transform: [{ translateX: offset.x }, { translateY: offset.y }] }
  })
  return <Animated.View style={[StyleSheet.absoluteFill, style]}>{children}</Animated.View>
}

type Cells = SharedValue<Record<string, PointerRect>>
function GroupCell({ id, cells, tracking, group, children }: Readonly<{
  id: string; cells: Cells; tracking: TouchState; group: Group; children: ReactNode
}>) {
  const expanding = group.kind === 'group-expand'
  const style = useAnimatedStyle(() => {
    const point = inside(tracking)
    const rect = tracking.bounds.value!
    const local = point && hostLocalPoint(point, rect, INSETS)
    const all = cells.value
    const selected = local && Object.keys(all).find((key) => hasPoint(all[key]!, local))
    if (expanding) return { flexGrow: withTiming(selected === id ? group.factor : 1, { duration: group.duration }) }
    return { opacity: withTiming(selected && selected !== id ? group.factor : 1, { duration: group.duration }) }
  })
  useLayoutEffect(() => () => {
    const next = { ...cells.value }
    delete next[id]
    cells.value = next
  }, [cells, id])
  return <Animated.View style={[expanding && GROUP_CELL, style]}
    onLayout={({ nativeEvent: { layout } }) => { cells.value = { ...cells.value, [id]: toRect(layout) } }}>{children}</Animated.View>
}

const GROUP_CELL = { flexBasis: 0, flexShrink: 1, overflow: 'hidden' } as const
function GroupContent({ group, tracking, children }: Readonly<{ group: Group; tracking: TouchState; children: ReactNode }>) {
  const cells = useSharedValue<Cells['value']>({})
  return Children.toArray(children).filter(isValidElement).map((child) => {
    const id = String(child.key)
    return <GroupCell key={id} id={id} cells={cells} tracking={tracking} group={group}>{child}</GroupCell>
  })
}

const AnimatedCircle = Animated.createAnimatedComponent(Circle)
const OVERLAY = [StyleSheet.absoluteFill, { overflow: 'hidden' }] as const

function CursorSpot({ tracking }: Readonly<{ tracking: TouchState }>) {
  const animatedProps = useAnimatedProps<CircleProps>(() => {
    const point = inside(tracking)
    const box = tracking.bounds.value!
    if (!point) return { opacity: 0 }
    const { x, y } = hostLocalPoint(point, box, INSETS)
    return { opacity: 1, cx: x, cy: y, r: Math.max(box.width, box.height) / 2 }
  })
  return <Svg width="100%" height="100%">
    <Defs><RadialGradient id="touch-light"><Stop offset={0} stopColor="#8bd7ff" stopOpacity={0.55} />
      <Stop offset={1} stopColor="#8bd7ff" stopOpacity={0} /></RadialGradient></Defs>
    <AnimatedCircle animatedProps={animatedProps} fill="url(#touch-light)" />
  </Svg>
}

function CursorDot({ tracking, dot }: Readonly<{ tracking: TouchState; dot: Dot }>) {
  const style = useAnimatedStyle(() => {
    const point = inside(tracking)
    const box = tracking.bounds.value!
    const target = point && cursorDotTarget(point, box, dot.center)
    const { x, y } = target ? hostLocalPoint(target, box, INSETS) : ZERO
    return { opacity: Number(Boolean(point)), transform: [{ translateX: withSpring(x, dot.spring) }, { translateY: withSpring(y, dot.spring) }] }
  })
  return <Animated.View style={[MARK, dot.label && LABEL, dot.invert && INVERT, style]}>
    {Boolean(dot.label) && <Text style={LABEL_TEXT}>{dot.label}</Text>}
  </Animated.View>
}

const MARK = { position: 'absolute', left: -8, top: -8, minWidth: 16, height: 16, borderRadius: 8,
  backgroundColor: '#17374f', borderColor: '#fff', borderWidth: 1 } as const
const LABEL = { paddingHorizontal: 6, height: 22 } as const
const LABEL_TEXT = { color: '#fff', fontSize: 12 } as const
const INVERT = { backgroundColor: '#fff', mixBlendMode: 'difference' } as const

function TrailMark({ tracking, slot, part }: Readonly<{ tracking: Tracking; slot: number; part: ReactNode }>) {
  const style = useAnimatedStyle(() => {
    const point = inside(tracking) && tracking.trail.value.points[slot]
    const { x, y } = point || ZERO
    return { opacity: point ? 1 - slot / TRAIL_SLOTS.length : 0, transform: [{ translateX: x }, { translateY: y }] }
  })
  return <Animated.View style={[MARK, style]}>{part}</Animated.View>
}

function ProximityGlow({ tracking, field, glow }: Readonly<{ tracking: TouchState; field: TouchState; glow: Glow }>) {
  const style = useAnimatedStyle(() => {
    const point = inside(field)
    const rect = tracking.bounds.value
    if (!point || !rect) return { opacity: 0 }
    const dx = Math.max(rect.left - point.x, 0, point.x - rect.left - rect.width)
    const dy = Math.max(rect.top - point.y, 0, point.y - rect.top - rect.height)
    return { opacity: Math.max(0, 1 - Math.hypot(dx, dy) / glow.radius) }
  })
  const inset = -glow.outset
  return <Animated.View pointerEvents="none" accessible={false} style={[StyleSheet.absoluteFill,
    { top: inset, left: inset, bottom: inset, right: inset, borderWidth: glow.width, borderColor: glow.color }, style]} />
}

function CursorPaint({ track, tracking, part }: Readonly<{ track: TouchTrack; tracking: Tracking; part: ReactNode }>) {
  if (track.kind === 'cursor-spotlight') return <CursorSpot tracking={tracking} />
  if (track.kind === 'dot') return <CursorDot tracking={tracking} dot={track} />
  return <>{TRAIL_SLOTS.map((slot) => <TrailMark key={slot} tracking={tracking} slot={slot} part={part} />)}</>
}

const isCursor = ({ kind }: TouchTrack) => kind === 'dot' || kind === 'cursor-trail' || kind === 'cursor-spotlight'

export function touchOverlay({ live, shown, tracks, tracking, parts, field }: TouchRuntime) {
  if (!live) return null
  const cursors = shown ? tracks.filter(isCursor) : []
  const glow = tracks.find((t): t is Glow => t.kind === 'proximity-glow')
  if (cursors.length === 0 && !(glow && field)) return null
  return <>
    {cursors.length > 0 && <View pointerEvents="none" accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={OVERLAY}>
      {cursors.map((track) => <CursorPaint key={track.kind} track={track} tracking={tracking} part={parts?.trail} />)}
    </View>}
    {glow && field && <ProximityGlow tracking={tracking} field={field} glow={glow} />}
  </>
}

export function touchContent(children: PressableProps['children'], { tracks, tracking, parts, group, live }: TouchRuntime) {
  const isField = tracks.some(({ kind }) => kind === 'proximity-field')
  const parallax = tracks.find((t) => t.kind === 'tilt-parallax')
  const layers = parallax ? parallaxParts(parts) : []
  if (!isField && !group && layers.length === 0) return { children }
  const decorate = (content: ReactNode) => {
    const grouped = group ? <GroupContent group={group} tracking={tracking}>{content}</GroupContent> : content
    const layered = <>{grouped}{layers.map(({ key, content, depth }) => (
      <ParallaxLayer key={key} box={tracking} strength={live ? parallax!.strength : 0} depth={depth}>{content}</ParallaxLayer>
    ))}</>
    return isField ? <Field.Provider value={tracking}>{layered}</Field.Provider> : layered
  }
  const content: PressableProps['children'] = typeof children === 'function' ? (state) => decorate(children(state)) : decorate(children)
  return { children: content }
}

export function passiveTouch(props: ViewProps, tracking: Tracking): Pick<ViewProps, 'onPointerMove' | 'onPointerCancel'> {
  return {
    onPointerMove(event) {
      const { pointerType, clientX, clientY } = event.nativeEvent
      if (pointerType === 'mouse' || pointerType === 'pen') touchPointer(tracking, { x: clientX, y: clientY })
      props.onPointerMove?.(event)
    },
    onPointerCancel(event) {
      touchPointer(tracking, undefined)
      props.onPointerCancel?.(event)
    },
  }
}
