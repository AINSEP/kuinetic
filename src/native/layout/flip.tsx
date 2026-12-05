import { cloneElement, useCallback } from 'react'
import type { ReactElement, ReactNode } from 'react'
import type { ViewProps } from 'react-native'
import Animated, { useAnimatedStyle, useSharedValue } from 'react-native-reanimated'
import type { LayoutAnimationFunction, SharedValue } from 'react-native-reanimated'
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

export interface LayoutBatch {
  moves: Record<string, Move>
  boxes: Record<string, Box>
}

interface Inverse {
  from: Box
  to: Box
  delta: FlipDelta | null
}

function sameFrame(box: Box | undefined, target: Box) {
  'worklet'
  if (!box) return false
  // Native layout transactions and JS events can differ by subpixel rounding.
  return (['x', 'y', 'width', 'height'] as const).every((axis) => Math.abs(box[axis] - target[axis]) < 0.5)
}

function transformAt({ dx, dy, sx, sy }: FlipDelta, remaining: number) {
  'worklet'
  return [
    { translateX: dx * remaining }, { translateY: dy * remaining },
    { scaleX: 1 + (sx - 1) * remaining }, { scaleY: 1 + (sy - 1) * remaining },
  ]
}

const IDENTITY = { dx: 0, dy: 0, sx: 1, sy: 1 }

function priorPosition(prior: Inverse | undefined, current: Box, { ready, moving, progress }: {
  ready: boolean; moving: boolean; progress: number;
}): Box {
  'worklet'
  if (!prior?.delta || !sameFrame(prior.to, current)) return current
  const amount = moving ? progress : 1
  return nestedFrame(prior.from, prior.to, ready ? amount : 0)
}

function capturedTransform(native: Inverse, ready: boolean, moving: boolean, remaining: number) {
  'worklet'
  if (!native.delta || (ready && !moving)) return undefined
  return transformAt(native.delta, ready ? remaining : 1)
}

function cellPaint(move: Move | undefined, remaining: number) {
  'worklet'
  const opacity = move?.opacity
  const delta = move?.delta
  const t = opacity === undefined ? remaining : 1
  return {
    opacity: opacity === undefined ? undefined : Math.min(1, Math.max(0, opacity * remaining)),
    transform: delta ? transformAt(delta, t) : undefined,
  }
}

function useLayoutInverse({ id, batch, samples, step, scale }: Pick<CellProps, 'id' | 'batch' | 'samples' | 'step' | 'scale'>) {
  const captured = useSharedValue<Inverse | undefined>(undefined)
  const layout = useCallback<LayoutAnimationFunction>((values) => {
    'worklet'
    const current = { x: values.currentOriginX, y: values.currentOriginY, width: values.currentWidth, height: values.currentHeight }
    const to = { x: values.targetOriginX, y: values.targetOriginY, width: values.targetWidth, height: values.targetHeight }
    const prior = captured.value
    const measured = batch.value
    const progress = samples.value[step]!.progress
    const from = priorPosition(prior, current, {
      ready: sameFrame(measured.boxes[id], current), moving: Boolean(measured.moves[id]), progress,
    })
    const start = scale ? from : { ...from, width: to.width, height: to.height }
    const delta = deltaFor(start, to, scale)
    captured.value = { from: start, to, delta }
    const inverse = delta ?? IDENTITY
    const transform = transformAt(inverse, 1)
    // Fabric presents the new Yoga frame and this inverse in the same layout transaction.
    // The regular style worklet holds that pose until the JS batch starts the existing playhead.
    const pose = { originX: to.x, originY: to.y, width: to.width, height: to.height, transform }
    return { initialValues: pose, animations: { ...pose, transform: transformAt(inverse, 1) } }
  }, [batch, captured, id, scale, samples, step])
  return { captured, layout }
}

interface CellProps {
  id: string
  item: ReactElement<Pick<ViewProps, 'style' | 'onLayout'>>
  decorate: (paint: ReactElement) => ReactNode
  pinned?: Box
  report: (id: string, box: Box) => void
  batch: SharedValue<LayoutBatch>
  scale: boolean
  samples: SharedValue<StepSample[]>
  step: number
}

/** Yoga lays out the wrapper. Its inverse is sampled separately from the child's own styles. */
export function LayoutCell({ id, item, decorate, pinned, report, batch, samples, step, scale }: Readonly<CellProps>) {
  const { outer, inner } = visibilityStyles(item.props.style)
  const { captured, layout } = useLayoutInverse({ id, batch, samples, step, scale })
  const paint = useAnimatedStyle(() => {
    'worklet'
    const measured = batch.value
    const move = measured.moves[id]
    const remaining = 1 - (samples.value[step]?.progress ?? 0)
    const native = captured.value
    if (!pinned && native) {
      const ready = sameFrame(measured.boxes[id], native.to)
      return { opacity: undefined, transform: capturedTransform(native, ready, Boolean(move), remaining) }
    }
    return cellPaint(move, remaining)
  })
  const onLayout: ViewProps['onLayout'] = (event) => {
    report(id, event.nativeEvent.layout)
    item.props.onLayout?.(event)
  }
  return (
    <Animated.View
      collapsable={false}
      layout={step >= 0 && !pinned ? layout : undefined}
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
