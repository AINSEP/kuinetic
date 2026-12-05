import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { ComponentRef, ReactNode } from 'react'
import { AccessibilityInfo, Image, Modal, Platform, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native'
import type { LayoutChangeEvent, LayoutRectangle } from 'react-native'
import { GestureDetector, GestureHandlerRootView, usePanGesture, usePinchGesture, useSimultaneousGestures } from 'react-native-gesture-handler'
import type { PanGestureConfig } from 'react-native-gesture-handler'
import Animated, { useAnimatedStyle, useSharedValue } from 'react-native-reanimated'
import { scheduleOnRN } from 'react-native-worklets'
import { swipeDirection } from '../../shared/gesture/math.js'
import { LIGHTBOX_OPEN_TRACK } from '../../shared/motion/media.js'
import { clamp01 } from '../../shared/scroll/progress.js'
import { galleryArrows, galleryCounter, galleryOpening, galleryStep, LIGHTBOX_PRESET_DESCRIPTORS } from '../../shared/showcase/lightbox.js'
import { boxVisible, coverFrames, fillFrames } from '../../shared/showcase/lightbox-flight.js'
import type { MeasuredBox } from '../../shared/showcase/lightbox-flight.js'
import { mediaSourceOf } from '../../shared/showcase/media-source.js'
import type { ResolvedEffect } from '../compile/resolve.js'
import { styleTrackOf } from '../compile/styles.js'
import type { CompiledStep } from '../compile/types.js'
import { useDevice } from '../device.js'
import { directionConfig } from '../gesture/index.js'
import { flightBox, segment } from '../media/flight.js'
import type { MediaSource } from '../media/framing.js'
import { contentVideo, VideoPoster, VideoSurface } from '../media/video.js'
import type { KuiVideoClip } from '../media/video.js'
import { mix, paintSample } from '../media/sample.js'
import type { KuiController } from '../playhead/index.js'

export interface LightboxImage {
  key: string
  label: string
  source?: MediaSource
}

export interface LightboxInputs {
  images: readonly LightboxImage[]
  /** Called after dismissal with the key that opened the gallery, including after navigation. */
  onReturnFocus?: (key: string) => void
}

export interface VideoLightboxInputs {
  videos: readonly { key: string; label: string; clip: KuiVideoClip }[]
  onReturnFocus?: LightboxInputs['onReturnFocus']
}

type Gallery = LightboxInputs | VideoLightboxInputs
type VideoItem = VideoLightboxInputs['videos'][number]
type Item = LightboxImage | VideoItem
export type LightboxTrack = { type: 'lightbox'; video?: true; loop: boolean; flight: boolean; opening: 'none' | 'pop' | 'wipe'; scale: number }
type ReadyImage = LightboxImage & { source: MediaSource }
type NativeView = ComponentRef<typeof View>
type Session = { opener: NativeView; key: string; items: (ReadyImage | VideoItem)[] }
type WindowSize = { width: number; height: number }
type LocalOpening = { reset: () => void; start: () => void }
type Opening = { samples: KuiController['samples']; step: number; track: LightboxTrack }

export const animatesOpening = (track: LightboxTrack) => track.flight || track.opening !== 'none'

const imagePreset = LIGHTBOX_PRESET_DESCRIPTORS.find(({ params }) => params?.media === 'image')!.name
const videoPreset = LIGHTBOX_PRESET_DESCRIPTORS.find(({ params }) => params?.media === 'video')!.name

const itemsOf = (gallery: Gallery) => 'videos' in gallery ? gallery.videos : gallery.images

function isItem(item: Item): item is ReadyImage | VideoItem {
  if (!('clip' in item)) return isImage(item)
  const { uri } = item.clip
  if (uri === undefined) return true // The adapter can own a local asset.
  try {
    // React Native installs URL and URLSearchParams without a DOM.
    const url = new globalThis.URL(uri)
    return mediaSourceOf({ protocol: url.protocol, hostname: url.hostname, pathname: url.pathname,
      query: key => url.searchParams.get(key) }, uri)?.kind === 'file'
  } catch {
    return false
  }
}

const isImage = ({ source }: LightboxImage): boolean =>
  typeof source === 'number' ? source > 0 : Boolean(source?.uri?.trim())

export function prepareLightbox(effect: ResolvedEffect) {
  const { spec, params } = effect
  if (spec.name === videoPreset) {
    const showcase: LightboxTrack = { type: 'lightbox', video: true, loop: params.loop !== 'false',
      flight: false, opening: 'none', scale: 1 }
    return { renderer: 'showcase' as const, style: { channels: [], showcase }, channels: ['lightbox:triggers'], problems: [] }
  }
  if (spec.name !== imagePreset && spec.name !== 'lightbox-open') return
  if (spec.name === imagePreset && params.media !== 'image') {
    return { renderer: null, style: { channels: [] }, channels: [], problems: ['"lightbox": native lightbox requires image media'] }
  }
  const scale = styleTrackOf({ ...effect, tracks: [LIGHTBOX_OPEN_TRACK] }).track.channels
    .find(({ channel }) => channel === 'scale')!.stops[0]!.value
  const variant = params.open === 'wipe' ? 'wipe' : 'none'
  const opening = spec.name === 'lightbox-open' || params.open === 'pop' ? 'pop' : variant
  const lightbox: LightboxTrack = { type: 'lightbox', loop: params.loop !== 'false', flight: params.flight === 'true', opening, scale }
  return { renderer: 'showcase' as const, style: { channels: [], showcase: lightbox }, channels: ['lightbox:triggers'], problems: [] }
}

export function bindLightbox({ effect, style }: CompiledStep, gallery: Gallery | undefined, diagnostics: string[]) {
  const items = gallery ? itemsOf(gallery) : []
  if (!items.some(isItem) || new Set(items.map(({ key }) => key)).size !== items.length) {
    const input = effect === videoPreset ? 'videoLightbox needs distinct video keys' : 'lightbox needs distinct image keys'
    diagnostics.push(`"${effect}": inputs.showcase.${input} and at least one valid source`)
    return
  }
  return style.showcase as LightboxTrack
}

const windowBox = (x: number, y: number, width: number, height: number): MeasuredBox =>
  ({ left: x, top: y, width, height, right: x + width, bottom: y + height })

function measure(view: NativeView, viewport: WindowSize, accept: (box: MeasuredBox | null) => void) {
  view.measureInWindow((x, y, width, height) => {
    const box = windowBox(x, y, width, height)
    accept(boxVisible(box, viewport) ? box : null)
  })
}

function localBox(box: MeasuredBox, view: MeasuredBox): LayoutRectangle {
  return { x: box.left - view.left, y: box.top - view.top, width: box.width, height: box.height }
}

function flightFrames(from: MeasuredBox, to: MeasuredBox, viewport: WindowSize) {
  const view = { box: to, viewport, radius: '0px' }
  const start = localBox(from, to)
  const end = localBox(to, to)
  const [crop] = fillFrames(from, view, false)
  const [cover] = coverFrames(from, view, [50, 50], 0)
  const clip = segment(start, end, 0, crop!)
  const image = segment(start, end, 0, cover!)
  return { clip: { first: clip, last: clip, at: 0 }, image: { first: image, last: image, at: 0 } }
}

function OpeningImage({ opening: { track: { opening: kind, scale }, samples, step }, frames, viewport, item }: Readonly<{
  opening: Opening; frames?: ReturnType<typeof flightFrames>; viewport: WindowSize; item: ReadyImage
}>) {
  const clip = useAnimatedStyle(() => {
    const p = clamp01(paintSample(samples.value, step).progress)
    if (frames) {
      const box = flightBox(frames.clip, p)
      return { left: box.x, top: box.y, width: box.width, height: box.height }
    }
    return { height: viewport.height, width: kind === 'wipe' ? viewport.width * p : viewport.width, opacity: kind === 'pop' ? p : 1 }
  })
  const image = useAnimatedStyle(() => {
    const p = clamp01(paintSample(samples.value, step).progress)
    if (frames) {
      const outer = flightBox(frames.clip, p)
      const box = flightBox(frames.image, p)
      return { left: box.x - outer.x, top: box.y - outer.y, width: box.width, height: box.height }
    }
    return { width: viewport.width, height: viewport.height, transform: [{ scale: kind === 'pop' ? mix(scale, 1, p) : 1 }] }
  })
  return <Animated.View testID="lightbox-opening-clip" style={[styles.overlay, styles.crop, clip]}>
    <Animated.Image source={item.source} resizeMode={frames ? 'stretch' : 'contain'} fadeDuration={0}
      testID="lightbox-opening-image" style={[styles.overlay, image]} />
  </Animated.View>
}

function useSlideGesture(move: (delta: number) => void) {
  const start = useSharedValue(1)
  const zoom = useSharedValue(1)
  const pinching = useSharedValue(false)
  const blocked = useSharedValue(false)
  const pinch = usePinchGesture({
    testID: 'lightbox-pinch',
    onActivate: () => {
      'worklet'
      blocked.value = pinching.value = true
      start.value = zoom.value
    },
    onUpdate: ({ scale }) => {
      'worklet'
      zoom.value = Math.max(1, Math.min(3, start.value * scale))
    },
    onFinalize: () => {
      'worklet'
      pinching.value = false
    },
  })
  const swipeConfig: PanGestureConfig = {
    failOffsetY: [-4, 4], maxPointers: 1, testID: 'lightbox-swipe',
    onBegin: () => {
      'worklet'
      blocked.value = pinching.value || zoom.value > 1
    },
    onDeactivate: ({ translationX, velocityX, canceled }) => {
      'worklet'
      if (canceled || blocked.value) return
      const direction = swipeDirection({ dx: translationX, dy: 0, vx: velocityX, vy: 0 }, 350)
      if (direction) scheduleOnRN(move, direction === 'left' ? 1 : -1)
    },
  }
  Object.assign(swipeConfig, directionConfig('x', null))
  const swipe = usePanGesture(swipeConfig)
  return { zoom, gesture: useSimultaneousGestures(pinch, swipe) }
}

function useFlightGeometry({ intrinsic, source, size, origin, destination, viewport }: {
  intrinsic?: WindowSize; source: MediaSource; size: WindowSize; origin: MeasuredBox | null | undefined;
  destination: MeasuredBox | null | undefined; viewport: WindowSize
}) {
  const dataSize = intrinsic ?? Image.resolveAssetSource(source)
  const { width: naturalWidth = 0, height: naturalHeight = 0 } = dataSize ?? {}
  const ratio = naturalWidth > 0 && naturalHeight > 0 ? naturalWidth / naturalHeight : 0
  const photo = ratio ? { width: Math.min(size.width, size.height * ratio), height: Math.min(size.height, size.width / ratio) } : size
  const targetX = destination ? destination.left + (size.width - photo.width) / 2 : 0
  const targetY = destination ? destination.top + (size.height - photo.height) / 2 : 0
  const { width, height } = viewport
  const { width: photoWidth, height: photoHeight } = photo
  const frames = useMemo(() => {
    if (!origin || !destination) return
    const target = windowBox(targetX, targetY, photoWidth, photoHeight)
    const window = { width, height }
    if (boxVisible(target, window)) return flightFrames(origin, target, window)
  }, [origin, destination, targetX, targetY, photoWidth, photoHeight, width, height])
  return { frames, photo }
}

function openingReady(size: WindowSize, flight: boolean, origin: MeasuredBox | null | undefined, destination: MeasuredBox | null | undefined) {
  if (size.width <= 0 || size.height <= 0) return false
  return !flight || origin === null || destination === null || (origin !== undefined && destination !== undefined)
}

function useOpeningStart(animated: boolean, start?: () => void) {
  const started = useRef(false)
  useLayoutEffect(() => {
    if (!animated || started.current || !start) return
    started.current = true
    start()
  }, [animated, start])
}

function openingPaint(timed: boolean, ready: boolean, hasPose: boolean) {
  const animated = timed && ready && hasPose
  return { animated, hidden: timed && (!ready || animated) }
}

function Slide({ item, opening, origin, enter, move, start }: Readonly<{
  item: ReadyImage; opening: Opening; origin: MeasuredBox | null | undefined; enter: boolean; move: (delta: number) => void; start?: () => void
}>) {
  const viewport = useWindowDimensions()
  const { reducedMotion } = useDevice()
  const ref = useRef<NativeView>(null)
  const [destination, setDestination] = useState<MeasuredBox | null>()
  const [size, setSize] = useState<WindowSize>({ width: 0, height: 0 })
  const [intrinsic, setIntrinsic] = useState<WindowSize>()
  const { zoom, gesture } = useSlideGesture(move)
  const { frames, photo } = useFlightGeometry({ intrinsic, source: item.source, size, origin, destination, viewport })
  const shown = useAnimatedStyle(() => ({ transform: [{ scale: zoom.value }] }))
  const { track } = opening
  const ready = openingReady(size, track.flight, origin, destination)
  const timed = enter && !reducedMotion && animatesOpening(track)
  const { animated, hidden } = openingPaint(timed, ready, Boolean(frames || track.opening !== 'none'))
  useOpeningStart(animated, start)
  const bounds = frames ? photo : size
  const onLayout = ({ nativeEvent: { layout } }: LayoutChangeEvent) => {
    setSize({ width: layout.width, height: layout.height })
    if (enter && track.flight && ref.current) measure(ref.current, viewport, setDestination)
  }
  return <GestureDetector gesture={gesture}>
    <View ref={ref} collapsable={false} style={styles.stage} testID="lightbox-stage" onLayout={onLayout}>
      <Animated.View style={[StyleSheet.absoluteFill, styles.photo, shown]}>
        <Image source={item.source} resizeMode="contain" accessibilityLabel={item.label}
          style={[StyleSheet.absoluteFill, hidden && styles.hidden]}
          onLoad={({ nativeEvent: { source } }) => setIntrinsic({ width: source.width, height: source.height })} />
        {animated && <View pointerEvents="none" style={bounds}>
          <OpeningImage opening={opening} frames={frames} viewport={bounds} item={item} />
        </View>}
      </Animated.View>
    </View>
  </GestureDetector>
}

function gallerySession(gallery: Gallery, clicked: number, opener: NativeView) {
  const candidates = itemsOf(gallery)
  const { kept, initial } = galleryOpening(candidates.map(isItem), clicked)
  const items = kept.map(i => candidates[i]! as ReadyImage | VideoItem)
  return { session: { key: items[initial]!.key, opener, items }, initial }
}

function useGallery(gallery: Gallery, { flight, loop }: LightboxTrack, startOpening: LocalOpening | undefined) {
  const viewport = useWindowDimensions()
  const [viewer, setViewer] = useState<{ session: Session; index: number; enter: boolean }>()
  const [origin, setOrigin] = useState<MeasuredBox | null>()
  const live = useRef<Session>(null)
  const returning = useRef<Session>(null)
  const measuring = useRef<Session>(null)
  useEffect(() => () => { live.current = measuring.current = null }, [])
  const hide = () => {
    if (!live.current) return
    returning.current = live.current
    live.current = measuring.current = null
    setViewer(undefined)
    setOrigin(undefined)
  }
  const returnFocus = () => {
    const closed = returning.current
    if (!closed) return
    returning.current = null
    AccessibilityInfo.sendAccessibilityEvent(closed.opener, 'focus')
    gallery.onReturnFocus?.(closed.key)
  }
  useEffect(() => {
    if (Platform.OS !== 'ios' && !viewer) returnFocus()
  })
  const open = (clicked: number, opener: NativeView) => {
    if (live.current || returning.current) return
    const { session, initial } = gallerySession(gallery, clicked, opener)
    live.current = session
    startOpening?.reset()
    setViewer({ session, index: initial, enter: true })
    if (flight) {
      measuring.current = session
      measure(opener, viewport, box => {
        if (measuring.current === session) setOrigin(box)
      })
    }
  }
  const move = (from: NonNullable<typeof viewer>, delta: number) => {
    if (live.current !== from.session) return
    const next = galleryStep(from.index, delta, from.session.items.length, loop)
    if (next !== null) {
      measuring.current = null
      setOrigin(null)
      setViewer(current => current === from ? { ...from, index: next, enter: false } : current)
    }
  }
  return { viewer, origin, hide, returnFocus, open, move }
}

export function Lightbox({ opening, startOpening, gallery, children }: Readonly<{
  opening: Opening; startOpening?: LocalOpening; gallery: Gallery; children: ReactNode
}>) {
  const { track } = opening
  const { viewer, origin, hide, returnFocus, open, move } = useGallery(gallery, track, startOpening)
  const closeButton = useRef<NativeView>(null)
  const item = viewer?.session.items[viewer.index]
  const count = viewer?.session.items.length ?? 0
  const arrows = viewer && galleryArrows(viewer.index, count, track.loop)
  return <>
    {children}
    <View style={styles.thumbnails}>
      {itemsOf(gallery).map((item, i) => <Thumbnail key={item.key} item={item} open={ref => open(i, ref)} />)}
    </View>
    <Modal visible={item !== undefined} animationType="none" onRequestClose={hide} onDismiss={returnFocus}
      onShow={() => { if (closeButton.current) AccessibilityInfo.sendAccessibilityEvent(closeButton.current, 'focus') }}>
      {item && <GestureHandlerRootView style={styles.modal}>
        <View style={styles.modal} accessibilityViewIsModal>
          <Pressable ref={closeButton} accessibilityRole="button" onPress={hide} style={styles.control}><Text>Close</Text></Pressable>
          {'clip' in item ? <View style={styles.stage} key={item.key}>
            <VideoSurface clip={item.clip} track={contentVideo} active controls manual />
          </View> : <Slide key={item.key} item={item} origin={origin} opening={opening} start={startOpening?.start} enter={viewer!.enter} move={delta => move(viewer!, delta)} />}
          <View style={styles.controls}>
            <Pressable accessibilityRole="button" disabled={arrows!.previous} onPress={() => move(viewer!, -1)} style={styles.control}><Text>Previous</Text></Pressable>
            <Text accessibilityLiveRegion="polite" style={styles.counter}>{galleryCounter(viewer!.index, count).replace(' of ', ' / ')}</Text>
            <Pressable accessibilityRole="button" disabled={arrows!.next} onPress={() => move(viewer!, 1)} style={styles.control}><Text>Next</Text></Pressable>
          </View>
          <Text style={styles.counter}>{item.label}</Text>
        </View>
      </GestureHandlerRootView>}
    </Modal>
  </>
}

function Thumbnail({ item, open }: Readonly<{ item: Item; open: (ref: NativeView) => void }>) {
  const ref = useRef<NativeView>(null)
  if (!isItem(item)) return null
  return <Pressable ref={ref} accessibilityRole="button" accessibilityLabel={`Open ${item.label}`}
    onPress={() => { if (ref.current) open(ref.current) }}>
    {'clip' in item ? <View style={styles.thumbnail}>
      {item.clip.poster && <VideoPoster source={item.clip.poster} frame={contentVideo} />}
      <Text>Play</Text>
    </View> : <Image source={item.source} style={styles.thumbnail} resizeMode="cover" />}
  </Pressable>
}

const styles = StyleSheet.create({
  thumbnails: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  thumbnail: { width: 84, height: 64 },
  modal: { flex: 1, backgroundColor: '#15181e', overflow: 'hidden', padding: 8 },
  stage: { flex: 1 },
  photo: { alignItems: 'center', justifyContent: 'center' },
  crop: { overflow: 'hidden' },
  hidden: { opacity: 0 },
  overlay: { position: 'absolute', left: 0, top: 0 },
  controls: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  control: { minWidth: 44, minHeight: 44, justifyContent: 'center', alignItems: 'center', backgroundColor: '#ddd', paddingHorizontal: 10 },
  counter: { color: '#fff', textAlign: 'center', padding: 8 },
})
