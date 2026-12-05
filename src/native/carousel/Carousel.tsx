import { useCallback, useContext, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { ComponentProps, ComponentRef, ReactNode, Ref } from 'react'
import { Button, Platform, Pressable, StyleSheet, Text, View } from 'react-native'
import type { ListRenderItemInfo, ViewProps } from 'react-native'
import Animated, { useAnimatedStyle, useSharedValue } from 'react-native-reanimated'
import type { SharedValue } from 'react-native-reanimated'
import { reconcileActiveIndex } from '../../shared/carousel/indexing.js'
import { SWIPEABLE_PARAMETERS } from '../../shared/gesture/descriptors.js'
import type { Direction } from '../../shared/gesture/math.js'
import type { Director } from '../activation.js'
import { KuiCompiledContext, KuiContext, KuiPlaybackScope, KuiPlayheadContext } from '../context.js'
import { deviceAllowsMotion, deviceSnapshot, useDevice } from '../device.js'
import type { DeviceState } from '../device.js'
import { contentVideo, VideoSurface } from '../media/video.js'
import type { KuiVideoClip } from '../media/video.js'
import { HostGestures } from '../gesture/index.js'
import { REST_PAN } from '../gesture/pan.js'
import type { PanState } from '../gesture/pan.js'
import type { SwipeOptions } from '../gesture/release.js'
import { cadenceState, playbackIntent } from '../playhead/index.js'
import type { KuiController } from '../playhead/index.js'
import { useRowVisibility } from '../scroll/FlatList.js'
import { inlineDirection } from '../style.js'
import { useVisibility } from '../visibility.js'
import { DepthDeck } from './DepthDeck.js'
import { LoopRow, useLoopLayout } from './LoopRow.js'
import type { LoopDrag } from './LoopRow.js'
import { loopPassage } from './loop.js'
import type { LoopLayout, LoopPassage } from './loop.js'
import { carouselPose, carouselStyle, destinationIndex, mixCarouselPose } from './poses.js'
import type { CarouselTrack, Destination, LinearPose, Move } from './poses.js'
import { ringSwipe } from './ring.js'
import { depthPassage } from './stack-orbit.js'
import type { DepthPassage } from './stack-orbit.js'
import { WarpDeck } from './warp.js'

export interface CarouselInputs {
  /** Called when navigation settles on a new slide. Reconciliation after data changes is silent. */
  onActiveIndexChange?: (index: number) => void
  /** App-supplied video clips by slide key for a slideshow with media:active. */
  videos?: Readonly<Record<string, KuiVideoClip>>
}

export interface CarouselProps<Item> extends Omit<ComponentProps<typeof Animated.View>, 'children' | 'ref' | 'testID'> {
  data: readonly Item[]
  renderItem: (info: Pick<ListRenderItemInfo<Item>, 'item' | 'index'>) => ReactNode
  /** Return the same unique key for an item as it moves within the data. */
  keyExtractor: (item: Item, index: number) => string
  /** Holds autoplay while true. Manual navigation remains available. */
  paused?: boolean
  inputs?: CarouselInputs
  testID?: ViewProps['testID']
}

interface Passage {
  from: number
  playhead: KuiController
  pixels?: LoopPassage
  depth?: DepthPassage
  linear?: readonly LinearPose[]
}

interface Selection {
  keys: readonly string[]
  index: number
  passage?: Passage
}

interface SelectionOptions {
  active: boolean
  run: KuiController | undefined
  notify: CarouselInputs['onActiveIndexChange']
  bounded: boolean
  layout: LoopLayout | undefined
  depth: boolean
  transition: CarouselTrack['transition']
  position: number
}

function sameKeys(previous: readonly string[], next: readonly string[]): boolean {
  return previous.length === next.length && previous.every((key, i) => key === next[i])
}

function useDeckKeys<Item>(data: readonly Item[], extract: CarouselProps<Item>['keyExtractor']) {
  const next = useMemo(() => data.map(extract), [data, extract])
  const [keys, setKeys] = useState(next)
  if (!sameKeys(keys, next)) setKeys(next)
  return keys
}

interface PassageOptions {
  from: number
  to: number
  count: number
  destination: Destination
  pickup: number | undefined
  previous: Passage | undefined
  layout: LoopLayout | undefined
  depth: boolean
  bounded: boolean
  transition: CarouselTrack['transition']
  position: number
}

function startPassage(run: KuiController, options: PassageOptions): Passage {
  const { from, to, count, destination, pickup, previous, layout, depth, bounded, transition, position } = options
  const passage: Passage = { from, playhead: run }
  const progress = previous ? run.samples.value[position]!.progress : 0
  if (layout) passage.pixels = loopPassage(layout, { from, to, adjacent: typeof destination !== 'number', previous: previous?.pixels, pickup, progress })
  if (depth) passage.depth = depthPassage({ from, to, count, bounded, destination, previous: previous?.depth, progress })
  if (transition === 'slide' || transition === 'fade') {
    const painted = previous?.linear
    passage.linear = Array.from({ length: count }, (_, at) => {
      const rest = carouselPose(transition, from - at)
      return painted ? mixCarouselPose(painted[at]!, rest, progress) : rest
    })
  }
  return passage
}

function useSelection(keys: readonly string[], { active, run, notify, bounded, layout, depth, transition, position }: SelectionOptions) {
  const [selection, setSelection] = useState<Selection>(() => ({ keys, index: 0 }))
  const current = useRef(selection)
  const callback = useRef(notify)
  const commit = useCallback((next: Selection) => {
    current.current = next
    setSelection(next)
  }, [])

  const reordered = !sameKeys(selection.keys, keys)
  const index = reordered ? reconcileActiveIndex(selection.keys, keys, selection.index) : selection.index
  const passage = selection.passage
  const valid = !reordered && active && passage?.playhead === run

  useLayoutEffect(() => { callback.current = notify }, [notify])
  useLayoutEffect(() => {
    if (reordered || (passage && !valid)) commit({ keys, index })
  }, [commit, keys, index, reordered, passage, valid])
  useLayoutEffect(() => run?.onComplete(() => {
    const pending = current.current
    if (!pending.passage) return
    // A reduced-motion settle notifies on JS before its final elapsed write reaches the UI thread.
    const instant = deviceSnapshot().reducedMotion && run.declaration?.compiled.reducedMotion === 'disable'
    const forward = instant || run.elapsed.value > 0
    commit({ keys: pending.keys, index: forward ? pending.index : pending.passage.from })
    if (forward && pending.passage.from !== pending.index) callback.current?.(pending.index)
  }), [commit, run])

  useLayoutEffect(() => run && playbackIntent(run).subscribe(() => {
    const pending = current.current
    if (pending.passage?.playhead === run && cadenceState(run) === 'idle') {
      commit({ keys: pending.keys, index: pending.passage.from })
    }
  }), [commit, run])

  const move = useCallback<Move>((destination, pickup) => {
    const { index: from, passage } = current.current
    const to = destinationIndex(destination, from, keys.length, bounded)
    if (from === to && (pickup === undefined || !run)) return false
    const next = run ? startPassage(run, { from, to, count: keys.length, destination, pickup, previous: passage, layout, depth, bounded, transition, position }) : undefined
    commit({ keys, index: to, passage: next })
    if (run) run.restart()
    else callback.current?.(to)
    return true
  }, [keys, run, commit, bounded, layout, depth, transition, position])
  return { index, passage: valid ? passage : undefined, move }
}

const swipeVelocity = Number(SWIPEABLE_PARAMETERS.velocity.default)
const swipeOptions: Record<'x' | 'y', SwipeOptions> = {
  x: { axis: 'x', velocity: swipeVelocity }, y: { axis: 'y', velocity: swipeVelocity },
}
const staticTrack: CarouselTrack = { transition: 'slide', controls: 'auto', intervalMs: 0, swipe: false }

interface AutoplayOptions {
  active: boolean
  media: boolean
  period: number
  playhead: KuiController
  paused: boolean
  index: number
  device: DeviceState
  edge: Director['edge']
  move: Move
  drag: SharedValue<LoopDrag | null>
  dragEpoch: number
}

function useAutoplay({ active, media, period, playhead, paused, index, device, edge, move, drag, dragEpoch }: AutoplayOptions) {
  const node = useRef<ComponentRef<typeof View>>(null)
  const [onscreen, setOnscreen] = useState<boolean>()
  const { focused } = useContext(KuiContext)
  const { paused: scopePaused } = useContext(KuiPlaybackScope)
  const timed = active && period > 0
  const onVisibility = timed || media ? setOnscreen : undefined
  const options = { active: active || media, spec: undefined, threshold: undefined, edge }
  const row = useRowVisibility({ ...options, playhead, onVisibility })
  const onLayout = useVisibility(node, { ...options, onVisibility: row ? undefined : onVisibility })
  const eligible = timed && !paused && !device.reducedMotion && deviceAllowsMotion(device, onscreen === true && focused, scopePaused)

  useLayoutEffect(() => {
    if (!eligible) return
    const timer = globalThis.setTimeout(() => {
      const current = deviceSnapshot()
      // Check the UI-owned drag even if JS has not received a gesture callback yet.
      if (!drag.value && deviceAllowsMotion(current, true) && !current.reducedMotion) move('next')
    }, period)
    return () => globalThis.clearTimeout(timer)
  }, [eligible, period, move, index, drag, dragEpoch])
  return { node, onLayout, onscreen: onscreen === true }
}

interface SlideProps {
  transition: CarouselTrack['transition']
  samples: KuiController['samples']
  position: number
  index: number
  start: LinearPose | undefined
  current: number
  direction: number
  children: ReactNode
}

function Slide({ transition, samples, position, index, start, current, direction, children }: Readonly<SlideProps>) {
  const active = index === current
  const to = carouselPose(transition, current - index)
  const animated = useAnimatedStyle(() => {
    'worklet'
    return carouselStyle(start ?? to, to, start ? samples.value[position]!.progress : 1, direction)
  })
  return (
    <Animated.View
      style={[active ? styles.activeSlide : styles.inactiveSlide, animated]}
      pointerEvents={active ? 'auto' : 'none'}
      accessibilityElementsHidden={!active}
      importantForAccessibility={active ? 'auto' : 'no-hide-descendants'}
    >
      {children}
    </Animated.View>
  )
}

interface NavigationProps {
  mode: string
  keys: readonly string[]
  index: number
  move: Move
  bounded: boolean
  pause?: { paused: boolean; toggle: () => void }
}

function Navigation({ mode, keys, index, move, bounded, pause }: Readonly<NavigationProps>) {
  const arrows = mode === 'auto' || mode === 'arrows'
  const dots = mode === 'auto' || mode === 'dots'
  return (
    <View style={styles.controls}>
      {pause && <Button title={pause.paused ? 'Play slideshow' : 'Pause slideshow'} onPress={pause.toggle} />}
      {arrows && <Button title="Previous" accessibilityLabel="Previous slide" disabled={bounded && index === 0} onPress={() => move('previous')} />}
      {dots && keys.map((key, at) => (
        <Pressable
          key={key}
          accessibilityRole="button"
          accessibilityLabel={`Go to slide ${at + 1} of ${keys.length}`}
          accessibilityState={{ selected: at === index }}
          onPress={() => move(at)}
          style={styles.dot}
        >
          <Text>{at + 1}</Text>
        </Pressable>
      ))}
      {arrows && <Button title="Next" accessibilityLabel="Next slide" disabled={bounded && index === keys.length - 1} onPress={() => move('next')} />}
    </View>
  )
}

type ContentProps<Item> = CarouselProps<Item> & {
  hostRef: Ref<ComponentRef<typeof View>>
  active: boolean
  edge: Director['edge']
}

function useCarouselTrack(reduced: boolean) {
  const playhead = useContext(KuiPlayheadContext)!
  const compiled = useContext(KuiCompiledContext)
  const position = compiled?.steps.findIndex((step) => step.renderer === 'carousel')
  const step = compiled?.steps[position!]
  const track = step?.style.carousel ?? staticTrack
  const run = step && step.durationMs > 0 ? playhead : undefined
  const crossfade = reduced && compiled?.reducedMotion === 'crossfade'
  return { playhead, position: position!, track, run, crossfade, ...carouselPresentation(track, crossfade) }
}

function carouselPresentation(track: CarouselTrack, crossfade: boolean) {
  // Android's matrix decomposition cannot preserve a translated plane's perspective.
  if (track.transition === 'ring' && Platform.OS === 'android') return { transition: 'fade' as const, depth: undefined }
  const depth = track.transition === 'stack' || track.transition === 'orbit' || track.transition === 'ring' ? track : undefined
  return { transition: crossfade ? 'fade' as const : track.transition, depth }
}

interface SwipeProps {
  active: boolean
  axis: 'x' | 'y'
  direction: number
  move: Move
  testID: string | undefined
  children: ReactNode
}

function Swipe({ active, axis, direction, move, testID, children }: Readonly<SwipeProps>) {
  const { gestureRoot } = useContext(KuiContext)
  const state = useSharedValue<PanState>(REST_PAN)
  const advance = axis === 'y' ? 'down' : 'left'
  const onSwipe = (swipe: Direction) => move((swipe === advance) === (direction === 1) ? 'next' : 'previous')
  if (!gestureRoot) return <View>{children}</View>
  return (
    <HostGestures active={active} swipe={swipeOptions[axis]} options={undefined} range={undefined} hold={undefined}
      state={state} inputs={{ onSwipe }} testID={testID && `${testID}-swipe`}>
      <View>{children}</View>
    </HostGestures>
  )
}

export function Carousel<Item>({
  data, keyExtractor, renderItem, paused = false, inputs, hostRef, active, edge, testID, ...props
}: Readonly<ContentProps<Item>>) {
  const device = useDevice()
  const keys = useDeckKeys(data, keyExtractor)
  const deck = useDeck(keys, { active, inputs, device })
  const { playhead, track, index, passage, move, bounded, advance } = deck
  const [pausedHere, setPausedHere] = useState(false)
  const drag = useSharedValue<LoopDrag | null>(null)
  const [dragEpoch, setDragEpoch] = useState(0)
  const onDragSettled = useCallback(() => setDragEpoch((epoch) => epoch + 1), [])
  const videos = track.activeVideo ? inputs?.videos : undefined
  const autoplay = useAutoplay({ active: advance, media: active && videos !== undefined, period: track.intervalMs, playhead, index, move, device, edge, drag, dragEpoch,
    paused: paused || pausedHere || passage !== undefined })
  const pause = track.intervalMs > 0 ? { paused: pausedHere, toggle: () => setPausedHere((current) => !current) } : undefined
  return (
    <Animated.View {...props} ref={hostRef} testID={testID}>
      <View ref={autoplay.node} collapsable={false} style={styles.viewport} onLayout={autoplay.onLayout}>
        <DeckCards deck={deck} keys={keys} testID={testID} drag={drag} onDragSettled={onDragSettled} cards={data.map((item, at) => {
          const card = renderItem({ item, index: at })
          const clip = videos?.[keys[at]!]
          return <>{clip ? <VideoSurface clip={clip} track={contentVideo} controls
            active={active && at === index && autoplay.onscreen}>{card}</VideoSurface> : card}</>
        })} />
      </View>
      {advance && track.controls !== 'none' && <Navigation mode={track.controls} keys={keys} index={index} move={move} bounded={bounded} pause={pause} />}
    </Animated.View>
  )
}

interface DeckCardsProps {
  deck: ReturnType<typeof useDeck>
  keys: readonly string[]
  cards: ReactNode[]
  testID: string | undefined
  drag: SharedValue<LoopDrag | null>
  onDragSettled: () => void
}

function DeckCards({ deck, keys, cards, testID, drag, onDragSettled }: Readonly<DeckCardsProps>) {
  const { playhead, index, passage, position, move, transition, direction, geometry, swipe, swipeAxis, swipeDirection, depth, crossfade } = deck
  const { samples } = playhead
  if (transition === 'loop') {
    return <LoopRow keys={keys} index={index} direction={direction} geometry={geometry} passage={passage?.pixels}
      samples={samples} position={position} swipe={swipe} move={move} drag={drag} onDragSettled={onDragSettled} testID={testID} cards={cards} />
  }
  return (
    <Swipe active={swipe} axis={swipeAxis} direction={swipeDirection} move={move} testID={testID}>
      {depth ? <DepthDeck track={depth} keys={keys} index={index} direction={direction} passage={passage?.depth}
        samples={samples} position={position} crossfade={crossfade} cards={cards} /> : <LinearCards {...{ transition, position, samples, index, passage, direction, keys, cards }} />}
    </Swipe>
  )
}

function LinearCards({ transition, position, samples, index, passage, direction, keys, cards }: Omit<SlideProps, 'current' | 'children' | 'start'> & {
  keys: readonly string[]; cards: ReactNode[]; passage: Passage | undefined
}) {
  if (transition === 'warp') return <WarpDeck {...{ keys, cards, index }} from={passage?.from} timing={{ samples, step: position }} />
  return <>{cards.map((card, at) => (
    <Slide key={keys[at]} transition={transition} position={position} samples={samples}
      index={at} current={index} start={passage?.linear?.[at]} direction={direction}>
      {card}
    </Slide>
  ))}</>
}

function useDeck(keys: readonly string[], { active, inputs, device }: Pick<ContentProps<unknown>, 'active' | 'inputs'> & { device: DeviceState }) {
  const carousel = useCarouselTrack(device.reducedMotion)
  const direction = inlineDirection()
  const geometry = useLoopLayout(keys, direction)
  const layout = carousel.transition === 'loop' ? geometry.layout : undefined
  const { track } = carousel
  const bounded = 'bounded' in track ? track.bounded : track.transition === 'loop' && !geometry.layout?.looping
  const gesture = track.transition === 'ring' ? ringSwipe(track, direction) : { axis: 'x' as const, direction }
  const selection = useSelection(keys, { active, run: carousel.run, notify: inputs?.onActiveIndexChange,
    bounded, layout, depth: carousel.depth !== undefined, transition: carousel.transition, position: carousel.position })
  const advance = active && keys.length > 1
  return { ...carousel, ...selection, direction, geometry, bounded, advance,
    swipeAxis: gesture.axis, swipeDirection: gesture.direction, swipe: advance && track.swipe && device.active }
}

const styles = StyleSheet.create({
  viewport: { overflow: 'hidden' },
  activeSlide: { zIndex: 1 },
  inactiveSlide: { position: 'absolute', width: '100%', top: 0, start: 0 },
  controls: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', flexWrap: 'wrap' },
  dot: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
})
