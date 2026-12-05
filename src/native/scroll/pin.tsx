import { useState } from 'react'
import type { ReactNode } from 'react'
import { StyleSheet, View } from 'react-native'
import Animated, { useAnimatedStyle } from 'react-native-reanimated'
import type { SharedValue } from 'react-native-reanimated'
import { ABSOLUTE_BASIS, toPixels } from '../../shared/js-params.js'
import { HORIZONTAL_TRACK_DESCRIPTOR, PIN_DESCRIPTOR } from '../../shared/scroll/mechanics.js'
import { stickyParams } from '../../shared/scroll/parameters.js'
import { isPinHolding, progressBetween, resolveDistance, trackTravelFor } from '../../shared/scroll/progress.js'
import type { ViewportSize } from '../../shared/scroll/progress.js'
import type { ResolvedEffect } from '../compile/resolve.js'
import { scrollPosition } from './timeline.js'
import type { ScrollMetrics, ViewBounds } from './timeline.js'

export interface PinTrack {
  distance: string
  top?: string
  spacer: boolean
  travel?: string
}

function readTravel(travel: string, name: string, problems: string[]): string {
  if (travel === 'auto') return travel
  if (!/(?:%|vw|vh|vmin|vmax)$/i.test(travel) && Number.isFinite(toPixels(travel, ABSOLUTE_BASIS, NaN))) return travel
  problems.push(`"${name}": travel needs auto or an absolute length`)
  return 'auto'
}

export function preparePinRenderer({ primitive, params, spec }: ResolvedEffect) {
  const rail = primitive.id === HORIZONTAL_TRACK_DESCRIPTOR.id
  if (!rail && primitive.id !== PIN_DESCRIPTOR.id) return undefined
  const offset = params['offset-top']
  const problems: string[] = []
  const travel = rail ? readTravel(params.travel!, spec.name, problems) : undefined
  const pin: PinTrack = {
    distance: params.distance!, top: offset === stickyParams['offset-top']!.default ? undefined : offset,
    spacer: rail || params.spacer === 'true', travel,
  }
  return { renderer: 'scroll-pin' as const, style: { channels: [], pin },
    channels: [...primitive.channels, ...(rail ? ['position'] : [])], problems }
}

export function pinLengths(pin: PinTrack, height: number, viewport: ViewportSize) {
  return {
    distance: Math.max(0, resolveDistance(pin.distance, height, viewport)),
    top: pin.top === undefined ? 0 : resolveDistance(pin.top, height, viewport),
  }
}

export interface PinFrame { progress: number; offset: number; holding: boolean }

export const REST_PIN: PinFrame = { progress: 0, offset: 0, holding: false }

export function pinFrame(
  frame: ScrollMetrics['y'], bounds: ViewBounds | undefined,
  { distance, top, spacer }: { distance: number; top: number; spacer: boolean },
): PinFrame {
  'worklet'
  if (!bounds) return REST_PIN
  const { position } = scrollPosition(frame, false)
  const fromTop = frame.start + top - bounds.leading
  // The anchor stays in flow. Without a spacer, end at the content boundary if reached first.
  const bottom = frame.content - (bounds.leading + position - frame.start + bounds.size)
  const span = spacer ? distance : Math.max(0, Math.min(distance, bottom))
  const progress = progressBetween(0, span, fromTop)
  return { progress, offset: Math.min(span, Math.max(0, fromTop)), holding: isPinHolding(progress, true) }
}

const pinStyles = StyleSheet.create({
  contents: { display: 'contents' },
  clip: { overflow: 'hidden' },
  row: { width: 'max-content', flexDirection: 'row', alignSelf: 'flex-start', flexShrink: 0 },
})

/** Keep the spacer inside one flow item, including in parents with a layout gap. */
export function PinSpace({ children, distance, zIndex }: Readonly<{
  children: ReactNode; distance: number; zIndex: number | undefined
}>) {
  return (
    <View style={distance > 0 ? { zIndex } : pinStyles.contents} pointerEvents="box-none">
      {children}
      {distance > 0 && <View aria-hidden pointerEvents="none" style={{ height: distance }} />}
    </View>
  )
}

export function PinRail({ children, frame, travel, rtl }: Readonly<{
  children: ReactNode; frame: SharedValue<PinFrame>; travel: string; rtl: boolean
}>) {
  const [width, setWidth] = useState(0)
  const [row, setRow] = useState(0)
  const distance = Math.max(0, trackTravelFor(travel, row, row, width))
  const direction = rtl ? 'rtl' : 'ltr'
  const sign = rtl ? 1 : -1
  const style = useAnimatedStyle(() => ({ transform: [{ translateX: sign * distance * frame.value.progress }] }))
  return (
    <View onLayout={(event) => setWidth(event.nativeEvent.layout.width)} style={[pinStyles.clip, { direction }]}>
      <Animated.View onLayout={(event) => setRow(event.nativeEvent.layout.width)} style={[pinStyles.row, style]}>
        {children}
      </Animated.View>
    </View>
  )
}
