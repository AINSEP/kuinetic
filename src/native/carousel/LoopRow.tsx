import { useCallback, useContext, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { StyleSheet, View } from 'react-native'
import type { LayoutChangeEvent } from 'react-native'
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler'
import type { PanGestureConfig } from 'react-native-gesture-handler'
import Animated, { useAnimatedStyle, useDerivedValue, useSharedValue } from 'react-native-reanimated'
import type { SharedValue } from 'react-native-reanimated'
import { scheduleOnRN } from 'react-native-worklets'
import { SWIPEABLE_PARAMETERS } from '../../shared/gesture/descriptors.js'
import { swipeDirection } from '../../shared/gesture/math.js'
import { KuiContext, KuiScrollContext } from '../context.js'
import { directionConfig } from '../gesture/index.js'
import type { KuiController } from '../playhead/index.js'
import { LOOP_GAP, loopDragIndex, loopPixel, loopTranslation, measureLoop, sampleLoop } from './loop.js'
import type { LoopLayout, LoopPassage } from './loop.js'
import type { Move } from './poses.js'

export function useLoopLayout(keys: readonly string[], direction: 1 | -1) {
  const [viewport, setViewport] = useState(0)
  const [widths, setWidths] = useState<ReadonlyMap<string, number>>(() => new Map())
  useLayoutEffect(() => {
    const live = new Set(keys)
    setWidths((current) => {
      const retained = [...current].filter(([key]) => live.has(key))
      return retained.length === current.size ? current : new Map(retained)
    })
  }, [keys])
  const layout = useMemo(() => measureLoop(keys.map((key) => widths.get(key) ?? 0), viewport, direction), [keys, widths, viewport, direction])
  const measure = (key: string, { nativeEvent: { layout: { width } } }: LayoutChangeEvent) => {
    setWidths((current) => current.get(key) === width ? current : new Map(current).set(key, width))
  }
  return { layout, measure, onLayout: ({ nativeEvent }: LayoutChangeEvent) => setViewport(nativeEvent.layout.width) }
}

interface LoopRowProps {
  keys: readonly string[]
  index: number
  direction: 1 | -1
  geometry: ReturnType<typeof useLoopLayout>
  passage: LoopPassage | undefined
  samples: KuiController['samples']
  position: number
  swipe: boolean
  move: Move
  drag: SharedValue<LoopDrag | null>
  onDragSettled: () => void
  testID?: string
  cards: ReactNode[]
}

export interface LoopDrag {
  id: number
  origin: number
  pixel: number
}

const swipeVelocity = Number(SWIPEABLE_PARAMETERS.velocity.default)

// Pointer updates stay on the UI thread until the gesture hands off its final position.
function loopDragConfig({ enabled, testID, drag, layout, shown, generation, finish }: {
  enabled: boolean; testID?: string; drag: LoopRowProps['drag']; layout: LoopLayout | undefined
  shown: SharedValue<number>; generation: SharedValue<number>
  finish: (id: number, pixel: number, velocityX: number, canceled: boolean) => void
}): PanGestureConfig {
  return {
    enabled, testID: testID && `${testID}-swipe`,
    onActivate: () => {
      'worklet'
      const origin = drag.value?.pixel ?? shown.value
      drag.value = { id: ++generation.value, origin, pixel: origin }
    },
    onUpdate: ({ translationX }) => {
      'worklet'
      const current = drag.value
      if (!current) return
      const pixel = loopPixel(layout!, current.origin - layout!.direction * translationX)
      drag.value = { ...current, pixel }
    },
    onDeactivate: ({ velocityX, canceled }) => {
      'worklet'
      const current = drag.value
      if (!current) return
      scheduleOnRN(finish, current.id, current.pixel, velocityX, canceled)
    },
  }
}

function useLoopDrag({ index, swipe, move, geometry: { layout }, testID, drag, onDragSettled }: LoopRowProps, shown: SharedValue<number>) {
  const { focused } = useContext(KuiContext)
  const viewport = useContext(KuiScrollContext)
  const generation = useSharedValue(0)
  const handoff = useRef<number | undefined>(undefined)
  const enabled = swipe && focused && layout !== undefined
  const lifetime = useMemo(() => ({ live: false }), [layout, index, enabled])
  useLayoutEffect(() => () => { drag.value = null }, [drag])
  const clear = useCallback(() => {
    if (!drag.value) return
    drag.value = null
    onDragSettled()
  }, [drag, onDragSettled])
  useLayoutEffect(() => {
    lifetime.live = enabled
    clear()
    return () => { lifetime.live = false }
  }, [lifetime, enabled, clear])
  useLayoutEffect(() => {
    if (handoff.current === undefined) return
    if (drag.value?.id === handoff.current) clear()
    handoff.current = undefined
  })
  const finish = (id: number, pixel: number, velocityX: number, canceled: boolean) => {
    if (!lifetime.live || drag.value?.id !== id) return
    const next = canceled ? index : loopDragIndex(layout!, index, pixel)
    const direction = swipeDirection({ dx: 0, dy: 0, vx: velocityX, vy: 0 }, swipeVelocity)
    const forward = (direction === 'left') === (layout!.direction === 1)
    const flick = forward ? 'next' : 'previous'
    const destination = !canceled && next === index && direction ? flick : next
    handoff.current = id
    if (!move(destination, pixel)) {
      handoff.current = undefined
      clear()
    }
  }
  const config = loopDragConfig({ enabled, testID, drag, layout, shown, generation, finish })
  Object.assign(config, directionConfig('x', viewport))
  return usePanGesture(config)
}

interface LoopCardProps {
  active: boolean
  at: number
  measure: (event: LayoutChangeEvent) => void
  layout: LoopLayout | undefined
  shown: SharedValue<number>
  drag: SharedValue<LoopDrag | null>
  children: ReactNode
}

function LoopCard({ active, at, measure, layout, shown, drag, children }: Readonly<LoopCardProps>) {
  const animated = useAnimatedStyle(() => {
    'worklet'
    const translateX = layout ? loopTranslation(layout, at, drag.value?.pixel ?? shown.value) : 0
    return { transform: [{ translateX }] }
  })
  return (
    <Animated.View onLayout={measure} style={[styles.card, animated]} pointerEvents={active ? 'auto' : 'none'}
      accessibilityElementsHidden={!active} importantForAccessibility={active ? 'auto' : 'no-hide-descendants'}>
      {children}
    </Animated.View>
  )
}

export function LoopRow(props: Readonly<LoopRowProps>) {
  const { keys, index, direction, geometry: { layout, measure, onLayout }, passage, samples, position, cards, drag } = props
  const { gestureRoot } = useContext(KuiContext)
  const resting = layout?.row.centres[index] ?? 0
  const motion = passage?.layout === layout ? passage : undefined
  const shown = useDerivedValue(() => {
    'worklet'
    return motion ? sampleLoop(motion, samples.value[position]!.progress) : resting
  })
  const gesture = useLoopDrag(props, shown)
  const row = (
    <View onLayout={onLayout} style={[styles.row, { direction: direction === 1 ? 'ltr' : 'rtl' }]}>
      {keys.map((key, at) => (
        <LoopCard key={key} active={index === at} at={at} measure={(event) => measure(key, event)} layout={layout} shown={shown} drag={drag}>
          {cards[at]}
        </LoopCard>
      ))}
    </View>
  )
  return gestureRoot ? <GestureDetector gesture={gesture}>{row}</GestureDetector> : row
}

const styles = StyleSheet.create({
  // Yoga measures scroll-overflow children without the viewport's width cap. The outer view clips.
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: LOOP_GAP, overflow: 'scroll' },
  card: { flexShrink: 0 },
})
