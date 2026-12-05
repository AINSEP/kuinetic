import { useContext, useState } from 'react'
import type { ReactNode } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import type { LayoutChangeEvent, ViewStyle } from 'react-native'
import { GestureDetector, useCompetingGestures, usePanGesture, useTapGesture } from 'react-native-gesture-handler'
import type { PanGestureConfig } from 'react-native-gesture-handler'
import GestureHandlerRootViewContext from 'react-native-gesture-handler/src/GestureHandlerRootViewContext'
import Animated, { useAnimatedReaction, useAnimatedStyle, useDerivedValue, useSharedValue } from 'react-native-reanimated'
import type { SharedValue } from 'react-native-reanimated'
import { scheduleOnRN, scheduleOnUI } from 'react-native-worklets'
import { boundsOf, nearestDivider, startPhase, sweepPercent } from '../../shared/showcase/compare.js'
import { HOTSPOT_GAP, hotspotLabel, hotspotNoteSpot } from '../../shared/showcase/controls.js'
import { clamp01 } from '../../shared/scroll/progress.js'
import { KuiContext, KuiScrollContext } from '../context.js'
import { useDevice } from '../device.js'
import { directionConfig } from '../gesture/index.js'
import { paintSample } from '../media/sample.js'
import type { StepSample } from '../playhead/index.js'
import type { KuiParts } from '../renderers.js'
import type { LightboxTrack } from './lightbox.js'
import type { ShowcaseInputs } from './index.js'

export type FrameTrack = { type: 'frame'; kind: 'browser' | 'phone' | 'tablet' | 'laptop'; chrome: ViewStyle; screenRadius: number }
export type CompareTrack = { type: 'compare'; media: readonly string[]; positions: number[]; vertical: boolean; reverse: boolean; autoplay: 'never' | 'always' | 'in-view' }
export type HotspotsTrack = { type: 'hotspots'; marker: string; notes: [string, NonNullable<ShowcaseInputs['hotspots']>[string]][] }
export type ShowcaseTrack = FrameTrack | CompareTrack | HotspotsTrack | LightboxTrack

type Box = { width: number; height: number }
type Positions = SharedValue<number[]>
const EMPTY = { width: 0, height: 0 }
const HIT = 44
const ACTIONS = [{ name: 'increment' as const }, { name: 'decrement' as const }]

function useBox() {
  const [box, setBox] = useState(EMPTY)
  return [box, ({ nativeEvent: { layout: { width, height } } }: LayoutChangeEvent) => {
    setBox(current => current.width === width && current.height === height ? current : { width, height })
  }] as const
}

function move(positions: number[], index: number, toward: number) {
  'worklet'
  const [lo, hi] = boundsOf(positions, index)
  const next = positions.slice()
  next[index] = Math.max(lo, Math.min(hi, toward))
  return next
}

function swept(homes: number[], reverse: boolean, progress: number) {
  'worklet'
  if (progress <= 0 || progress >= 1) return homes
  const slot = progress * homes.length
  const whole = Math.floor(slot)
  const index = reverse ? homes.length - 1 - whole : whole
  const [lo, hi] = boundsOf(homes, index)
  // A collapsed divider has nowhere to sweep.
  if (hi === lo) return homes
  const phase = startPhase((100 * (homes[index]! - lo)) / (hi - lo), reverse)
  return move(homes, index, lo + ((hi - lo) * sweepPercent(phase + 200 * (slot - whole))) / 100)
}

type SurfaceProps = Readonly<{
  positions: Positions; manual: SharedValue<number[] | null>; vertical: boolean; size: number; active: boolean; testID?: string
}>

function CompareTouch({ positions, manual, vertical, size, active, testID }: SurfaceProps) {
  const viewport = useContext(KuiScrollContext)
  const picked = useSharedValue(0)
  const start = useSharedValue(0)
  const percent = (x: number, y: number) => {
    'worklet'
    return 100 * clamp01((vertical ? y : x) / size)
  }
  const grab = (at: number, to: number) => {
    'worklet'
    const shown = positions.value
    picked.value = nearestDivider(shown, at)
    manual.value = move(shown, picked.value, Math.round(to))
  }
  const enabled = active && size > 0
  const config: PanGestureConfig = {
    enabled, maxPointers: 1, testID: testID && `${testID}-compare-pan`,
    onBegin: ({ x, y }) => {
      'worklet'
      // Android resets pan translation at activation. Keep the touch-down coordinate.
      start.value = percent(x, y)
    },
    onActivate: ({ x, y }) => {
      'worklet'
      grab(start.value, percent(x, y))
    },
    onUpdate: ({ x, y }) => {
      'worklet'
      manual.value = move(manual.value!, picked.value, Math.round(percent(x, y)))
    },
  }
  Object.assign(config, directionConfig(vertical ? 'y' : 'x', viewport))
  const pan = usePanGesture(config)
  const tap = useTapGesture({
    enabled, maxDistance: 4, testID: testID && `${testID}-compare-tap`,
    onDeactivate: ({ x, y, canceled }) => {
      'worklet'
      if (!canceled) {
        const at = percent(x, y)
        grab(at, at)
      }
    },
  })
  return <GestureDetector gesture={useCompetingGestures(pan, tap)}>
    <View accessible={false} style={StyleSheet.absoluteFill} collapsable={false} />
  </GestureDetector>
}

function CompareLayer({ positions, index, vertical, box, children }: Readonly<{
  positions: Positions; index: number; vertical: boolean; box: Box; children: ReactNode
}>) {
  const clip = useAnimatedStyle(() => ({
    [vertical ? 'top' : 'left']: `${positions.value[index]}%`,
  }))
  return <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.clipped, clip]}>
    {/* Anchor the full-size layer at the far edge so the clip reveals without stretching the media. */}
    <View style={[styles.layer, box]}>{children}</View>
  </Animated.View>
}

function Divider({ positions, index, vertical, value, count, size, adjust }: Readonly<{
  positions: Positions; index: number; vertical: boolean; value: number[]; count: number; size: number; adjust: (delta: number) => void
}>) {
  const [min, max] = boundsOf(value, index)
  const placement = useAnimatedStyle(() => {
    const edge = positions.value[index]! * size / 100
    const anchor = Math.max(0, Math.min(size - HIT, edge - HIT / 2))
    const line = Math.max(0, Math.min(size - 2, edge)) - anchor
    return vertical ? { top: anchor, paddingTop: line } : { left: anchor, paddingLeft: line }
  })
  return <Animated.View pointerEvents="none" accessible accessibilityRole="adjustable"
    accessibilityLabel={`Divider ${index + 1} of ${count}`}
    accessibilityValue={{ min, max, now: value[index]!, text: `${value[index]}%` }}
    accessibilityActions={ACTIONS} onFocus={() => adjust(0)}
    onAccessibilityAction={({ nativeEvent: { actionName } }) => {
      if (actionName === 'increment') adjust(1)
      if (actionName === 'decrement') adjust(-1)
    }}
    style={[vertical ? styles.dividerY : styles.dividerX, placement]}>
    <View style={vertical ? styles.lineY : styles.lineX} />
  </Animated.View>
}

function Compare({ config, parts, box, samples, active, testID }: Readonly<{
  config: { track: CompareTrack; step: number }; parts: KuiParts;
  box: Box; samples: SharedValue<StepSample[]>; active: boolean; testID?: string
}>) {
  const { step, track: { vertical, media, positions: homes, autoplay, reverse } } = config
  const { focused } = useContext(KuiContext)
  const root = useContext(GestureHandlerRootViewContext)
  const device = useDevice()
  const sweeps = autoplay !== 'never' && device.reducedMotion === false
  const manual = useSharedValue<number[] | null>(null)
  const positions = useDerivedValue(() => manual.value ?? (sweeps ? swept(homes, reverse, paintSample(samples.value, step).progress) : homes))
  const size = vertical ? box.height : box.width
  const [value, setValue] = useState(homes)
  useAnimatedReaction(() => positions.value.map(n => Math.round(n)), (next, previous) => {
    if (!previous || next.some((n, i) => n !== previous[i])) scheduleOnRN(setValue, next)
  })
  const adjust = (index: number, delta: number) => scheduleOnUI(() => {
    'worklet'
    const shown = positions.value
    manual.value = move(shown, index, Math.round(shown[index]!) + delta)
  })
  return <>
    {media.map((key, i) => i === 0
      ? <View key={key} pointerEvents="none" style={styles.fill}>{parts[key]}</View>
      : <CompareLayer key={key} index={i - 1} vertical={vertical} positions={positions} box={box}>{parts[key]}</CompareLayer>)}
    {root && <CompareTouch positions={positions} manual={manual} vertical={vertical} size={size}
      active={active && focused && device.active} testID={testID} />}
    {media.slice(1).map((key, index) => <Divider key={key} index={index} vertical={vertical} positions={positions}
      value={value} count={homes.length} size={size} adjust={delta => adjust(index, delta)} />)}
  </>
}

function buttonBox(x: number, y: number, box: Box) {
  const inset = (p: number, size: number) => Math.max(0, Math.min(size - HIT, size * p / 100 - HIT / 2))
  const left = inset(x, box.width)
  const top = inset(y, box.height)
  return { left, top, bottom: top + HIT, width: HIT, height: HIT }
}

function Note({ anchor, box, children }: Readonly<{ anchor: ReturnType<typeof buttonBox>; box: Box; children: ReactNode }>) {
  const [size, onLayout] = useBox()
  const ready = size.width > 0 && size.height > 0
  const spot = hotspotNoteSpot(anchor, { ...size, top: 0, left: 0, bottom: size.height }, box)
  return <View onLayout={onLayout} accessibilityElementsHidden={!ready}
    importantForAccessibility={ready ? 'auto' : 'no-hide-descendants'} style={[styles.note, spot, {
      width: Math.min(240, box.width - 2 * HOTSPOT_GAP), maxHeight: box.height - 2 * HOTSPOT_GAP,
      opacity: ready ? 1 : 0,
    }]}>{children}</View>
}

function Hotspots({ track, parts, box }: Readonly<{ track: HotspotsTrack; parts: KuiParts; box: Box }>) {
  const [open, setOpen] = useState<string>()
  const numbered = track.marker === 'number'
  return track.notes.map(([key, { x, y, label }], i) => {
    const { bottom, ...anchor } = buttonBox(x, y, box)
    const expanded = key === open
    return <View key={key} pointerEvents="box-none" style={StyleSheet.absoluteFill}>
      <Pressable style={[styles.hit, anchor]} accessibilityRole="button" accessibilityLabel={hotspotLabel(label, i, track.marker)}
        accessibilityState={{ expanded }} onPress={() => setOpen(expanded ? undefined : key)}>
        <Text accessible={false} style={styles.badge}>{numbered ? i + 1 : '•'}</Text>
      </Pressable>
      {expanded && <Note anchor={{ ...anchor, bottom }} box={box}>{parts[key]}</Note>}
    </View>
  })
}

const CHROME = { browser: '•••', phone: '━━', tablet: '', laptop: '━━━━' }

function frameChrome(frame: FrameTrack | undefined) {
  if (!frame || !CHROME[frame.kind]) return null
  return <Text accessible={false} style={[styles.chrome, frame.kind === 'laptop' && styles.laptop]}>{CHROME[frame.kind]}</Text>
}

export function Widgets({ frame, compare, hotspots, parts, samples, active, testID, children }: Readonly<{
  frame: FrameTrack | undefined; compare: { track: CompareTrack; step: number } | undefined; hotspots: HotspotsTrack | undefined
  parts: KuiParts | undefined; samples: SharedValue<StepSample[]>; active: boolean; testID?: string; children: ReactNode
}>) {
  const [box, onLayout] = useBox()
  return <View style={[styles.fill, frame?.chrome]}>
    {frameChrome(frame)}
    <View onLayout={onLayout} style={[styles.fill, styles.clipped, { borderRadius: frame?.screenRadius, direction: 'ltr' }]}>
      {compare ? <Compare key={JSON.stringify(compare.track)} config={compare} parts={parts!}
        box={box} samples={samples} active={active} testID={testID} /> : (children ?? parts?.media)}
      {hotspots && box.width >= HIT && box.height >= HIT && <Hotspots track={hotspots} parts={parts!} box={box} />}
    </View>
  </View>
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  clipped: { overflow: 'hidden' },
  layer: { position: 'absolute', right: 0, bottom: 0 },
  chrome: { position: 'absolute', top: 0, alignSelf: 'center', color: '#cbd5e1' },
  laptop: { top: undefined, bottom: 5 },
  dividerX: { position: 'absolute', top: 0, bottom: 0, width: HIT },
  dividerY: { position: 'absolute', left: 0, right: 0, height: HIT },
  lineX: { flex: 1, width: 2, backgroundColor: '#fff' },
  lineY: { height: 2, backgroundColor: '#fff' },
  hit: { position: 'absolute', alignItems: 'center', justifyContent: 'center' },
  badge: { color: '#fff', backgroundColor: '#172b46', fontWeight: 'bold', textAlign: 'center', borderRadius: 12, minWidth: 24, lineHeight: 24 },
  note: { position: 'absolute', backgroundColor: '#fff', borderRadius: 8, padding: 8, zIndex: 1 },
})
