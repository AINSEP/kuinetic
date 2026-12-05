import { useLayoutEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { StyleSheet, View } from 'react-native'
import type { LayoutChangeEvent, ViewProps } from 'react-native'
import Animated, { useAnimatedProps, useAnimatedStyle, useDerivedValue } from 'react-native-reanimated'
import type { DerivedValue } from 'react-native-reanimated'
import type { KuiController } from '../playhead/index.js'
import { measureRing } from './ring.js'
import { depthCards, depthPosition, measureOrbit } from './stack-orbit.js'
import type { DepthPassage, DepthTrack } from './stack-orbit.js'

interface DepthDeckProps {
  track: DepthTrack
  keys: readonly string[]
  index: number
  direction: number
  passage: DepthPassage | undefined
  samples: KuiController['samples']
  position: number
  crossfade: boolean
  cards: ReactNode[]
}

interface CardSize { width: number; height: number }

function useDepthSize(keys: readonly string[], track: DepthTrack, direction: number) {
  const [viewport, setViewport] = useState(0)
  const [sizes, setSizes] = useState<ReadonlyMap<string, CardSize>>(() => new Map())
  useLayoutEffect(() => {
    const live = new Set(keys)
    setSizes((current) => {
      const retained = [...current].filter(([key]) => live.has(key))
      return retained.length === current.size ? current : new Map(retained)
    })
  }, [keys])
  const measure = (key: string, { nativeEvent: { layout: { width, height } } }: LayoutChangeEvent) => {
    setSizes((current) => {
      const before = current.get(key)
      return before?.width === width && before.height === height ? current : new Map(current).set(key, { width, height })
    })
  }
  const width = Math.max(0, ...keys.map((key) => sizes.get(key)?.width ?? 0))
  const tallest = Math.max(0, ...keys.map((key) => sizes.get(key)?.height ?? 0))
  const count = keys.length
  const layers = Math.max(0, count - 2)
  const stack = track.transition === 'stack' ? track.stack : undefined
  const rise = stack ? stack.rise * Math.min(stack.depth, layers) : 0
  const shift = stack ? stack.shift * Math.min(stack.depth, layers) : 0
  const reach = Math.min(Math.max(0, viewport - width), Math.abs(shift)) * Math.sign(shift)
  const geometry = useMemo(() => {
    if (track.transition === 'ring') return measureRing(track, { width, height: tallest, count, viewport, direction })
    const planar = { scale: 1, latitudes: [] }
    if (track.transition === 'orbit') return { ...planar, ...measureOrbit(track, { width, extent: Math.max(width, tallest), count, viewport }) }
    return { ...planar, radius: 0, spacing: 0, height: tallest + Math.abs(rise) }
  }, [track, width, tallest, count, viewport, rise, direction])
  return { ...geometry, width, tallest, measure, onLayout: ({ nativeEvent }: LayoutChangeEvent) => setViewport(nativeEvent.layout.width),
    top: (key: string) => (geometry.height - Math.abs(rise) - (sizes.get(key)?.height ?? 0)) / 2 + Math.max(0, rise),
    left: Math.max(0, -reach), right: Math.max(0, reach) }
}

interface DepthCardProps {
  cardKey: string
  at: number
  poses: DerivedValue<ReturnType<typeof depthCards>>
  top: number
  onLayout: (event: LayoutChangeEvent) => void
  children: ReactNode
}

const unmeasuredStyle = { opacity: 0, zIndex: 0, transform: [] }

function DepthCard({ cardKey, at, poses, top, onLayout, children }: Readonly<DepthCardProps>) {
  const style = useAnimatedStyle(() => {
    const pose = poses.value[at]
    return pose?.key === cardKey ? pose.style : unmeasuredStyle
  })
  const interaction = useAnimatedProps<ViewProps>(() => {
    const pose = poses.value[at]
    const eligible = pose?.key === cardKey && pose.eligible
    return { pointerEvents: eligible ? 'auto' : 'none', accessibilityElementsHidden: !eligible,
      importantForAccessibility: eligible ? 'auto' : 'no-hide-descendants' }
  })
  return (
    <Animated.View collapsable={false} onLayout={onLayout} style={[styles.card, { top }, style]} animatedProps={interaction}>
      {children}
    </Animated.View>
  )
}

export function DepthDeck({ track, keys, index, direction, passage, samples, position, crossfade, cards }: Readonly<DepthDeckProps>) {
  const { radius, spacing, scale, latitudes, height, width, tallest, measure, onLayout, top, left, right } = useDepthSize(keys, track, direction)
  const poses = useDerivedValue(() => {
    'worklet'
    const progress = passage ? samples.value[position]!.progress : 1
    const at = crossfade ? Number(progress >= 0.5) : progress
    const shown = passage ? depthPosition(passage, at) : index
    return depthCards({ track, keys, shown, radius, spacing, scale, latitudes, direction, width, height: tallest,
      opacity: crossfade ? Math.abs(2 * progress - 1) : 1 })
  })
  return (
    <View onLayout={onLayout} style={{ height }}>
      <View style={[styles.align, { left, right }]}>
        {keys.map((key, at) => (
          <DepthCard key={key} cardKey={key} at={at} poses={poses} top={top(key)} onLayout={(event) => measure(key, event)}>
            {cards[at]}
          </DepthCard>
        ))}
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  align: { ...StyleSheet.absoluteFill, alignItems: 'center' },
  card: { position: 'absolute', maxWidth: '100%' },
})
