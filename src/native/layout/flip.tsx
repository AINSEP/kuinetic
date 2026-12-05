import { cloneElement } from 'react'
import type { ReactElement, ReactNode } from 'react'
import type { ViewProps } from 'react-native'
import Animated, { useAnimatedStyle } from 'react-native-reanimated'
import type { SharedValue } from 'react-native-reanimated'
import { deltaFor, nestedFrame } from '../../shared/layout/flip.js'
import type { Box, FlipDelta } from '../../shared/layout/flip.js'
import type { StepSample } from '../playhead/index.js'
import { visibilityStyles } from '../visibility.js'

export interface Move {
  from: Box
  to: Box
  delta: FlipDelta | null
  opacity?: number
}

export function nextMove(from: Box, to: Box, scale: boolean, opacity: number | undefined): Move {
  return {
    from: scale ? from : { ...from, width: to.width, height: to.height },
    to, delta: deltaFor(from, to, scale), opacity,
  }
}

export function displayedBox(move: Move | undefined, rest: Box, progress: number): Box {
  if (!move?.delta) return rest
  return nestedFrame(move.from, move.to, move.opacity === undefined ? progress : 0)
}

interface CellProps {
  id: string
  item: ReactElement<Pick<ViewProps, 'style' | 'onLayout'>>
  decorate: (paint: ReactElement) => ReactNode
  pinned?: Box
  report: (id: string, box: Box) => void
  moves: SharedValue<Record<string, Move>>
  samples: SharedValue<StepSample[]>
  step: number
}

/** Yoga lays out the wrapper. Its inverse is sampled separately from the child's own styles. */
export function LayoutCell({ id, item, decorate, pinned, report, moves, samples, step }: Readonly<CellProps>) {
  const { outer, inner } = visibilityStyles(item.props.style)
  const paint = useAnimatedStyle(() => {
    'worklet'
    const move = moves.value[id]
    const remaining = 1 - (samples.value[step]?.progress ?? 0)
    const opacity = move?.opacity
    const delta = move?.delta
    const t = opacity === undefined ? remaining : 1
    return {
      opacity: opacity === undefined ? undefined : Math.min(1, Math.max(0, opacity * remaining)),
      transform: delta ? [
        { translateX: delta.dx * t }, { translateY: delta.dy * t },
        { scaleX: 1 + (delta.sx - 1) * t }, { scaleY: 1 + (delta.sy - 1) * t },
      ] : undefined,
    }
  })
  const onLayout: ViewProps['onLayout'] = (event) => {
    report(id, event.nativeEvent.layout)
    item.props.onLayout?.(event)
  }
  return (
    <Animated.View
      collapsable={false}
      onLayout={pinned ? undefined : onLayout}
      pointerEvents={pinned ? 'none' : 'box-none'}
      accessibilityElementsHidden={pinned !== undefined}
      importantForAccessibility={pinned ? 'no-hide-descendants' : 'auto'}
      style={[
        pinned ? { position: 'absolute', left: pinned.x, top: pinned.y, width: pinned.width, height: pinned.height, zIndex: 1 } : outer,
        { transformOrigin: '0px 0px' }, paint,
      ]}
    >
      {decorate(cloneElement(item, { style: inner, onLayout: undefined }))}
    </Animated.View>
  )
}
