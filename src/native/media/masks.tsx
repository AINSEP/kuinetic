import type { ReactNode } from 'react'
import { StyleSheet, View } from 'react-native'
import Animated, { useAnimatedProps, useAnimatedStyle } from 'react-native-reanimated'
import { ClipPath, RNSVGPath } from 'react-native-svg'
import { BEFORE_AFTER_WIPE_TRACK, CURTAIN_REVEAL_TRACK, MASK_REVEAL_TRACK, WIPE_CIRCLE_TRACK, WIPE_DIAGONAL_TRACK } from '../../shared/motion/media.js'
import { WIPE_TRACK_SETS } from '../../shared/motion/reveals.js'
import { clamp01 } from '../../shared/scroll/progress.js'
import type { ViewBox } from '../../shared/svg/draw.js'
import type { ResolvedEffect } from '../compile/resolve.js'
import { activePaint, paintSample } from './sample.js'
import type { MediaPlayback, Paint } from './sample.js'

const ClipShape = Animated.createAnimatedComponent(RNSVGPath)
type Insets = [number, number, number, number]
export type MaskTrack = { kind: 'rect'; insets: Insets } | { kind: 'circle' | 'diagonal'; extent: number }

const INSETS = new Map([...WIPE_TRACK_SETS[0]!.tracks, BEFORE_AFTER_WIPE_TRACK].map((track) => {
  const value = track.stops[0]!.declarations[0]!.values[0] as { literal: string }
  const [top, right, bottom, left = right] = value.literal.slice(6, -1).split(' ').map(Number.parseFloat)
  return [track.id, [top!, right!, bottom!, left!] as Insets]
}))
const CIRCLE = WIPE_CIRCLE_TRACK.stops[1]!.declarations[0]!.values[0] as { literal: string }
const DIAGONAL = WIPE_DIAGONAL_TRACK.stops[1]!.declarations[0]!.values[0] as { literal: string }

export function presetMask({ tracks, params }: ResolvedEffect): MaskTrack {
  const id = tracks[0]!.id
  if (id === WIPE_CIRCLE_TRACK.id) return { kind: 'circle', extent: Number.parseFloat(CIRCLE.literal.slice(7)) / 100 }
  if (id === WIPE_DIAGONAL_TRACK.id) return { kind: 'diagonal', extent: Number.parseFloat(DIAGONAL.literal.split(', ')[1]!) / 100 }
  if (id === MASK_REVEAL_TRACK.id) return { kind: 'rect', insets: params.direction === 'left' ? [0, 0, 0, 100] : [0, 100, 0, 0] }
  if (id === CURTAIN_REVEAL_TRACK.id) {
    const inset = Math.min(50, Math.max(0, Number.parseFloat(params['start-inset']!)))
    return { kind: 'rect', insets: [0, inset, 0, inset] }
  }
  return { kind: 'rect', insets: INSETS.get(id)! }
}

interface MaskPlayback extends MediaPlayback {
  paints: Paint<MaskTrack>[]
}

function maskPose({ paints, samples, reduced }: MaskPlayback) {
  'worklet'
  const { step, track } = activePaint(paints, samples.value)
  return { track, progress: reduced ? 1 : clamp01(paintSample(samples.value, step).progress) }
}

function nativeOffset(playback: MaskPlayback, layer: number) {
  'worklet'
  const { track, progress } = maskPose(playback)
  const [top, right, bottom, left] = (track as Extract<MaskTrack, { kind: 'rect' }>).insets
  const hidden = 1 - progress
  const x = [-right, left + right, -left][layer]!
  const y = [-bottom, top + bottom, -top][layer]!
  return { transform: [{ translateX: `${x * hidden}%` }, { translateY: `${y * hidden}%` }] }
}

export function NativeWipe({ children, playback }: Readonly<{ children: ReactNode; playback: MaskPlayback }>) {
  const leading = useAnimatedStyle(() => nativeOffset(playback, 0), [playback])
  const trailing = useAnimatedStyle(() => nativeOffset(playback, 1), [playback])
  const content = useAnimatedStyle(() => nativeOffset(playback, 2), [playback])
  // The two shifted overflow bounds intersect. The final transform cancels both shifts, so
  // intrinsic layout and the position of the paint node stay fixed throughout the reveal.
  return <View style={styles.clip}>
    <Animated.View style={[styles.clip, leading]}>
      <Animated.View style={[styles.clip, trailing]}>
        <Animated.View style={[styles.fill, content]}>{children}</Animated.View>
      </Animated.View>
    </Animated.View>
  </View>
}

export function SvgClip({ id, box, playback }: Readonly<{ id: string; box: ViewBox; playback: MaskPlayback }>) {
  const animatedProps = useAnimatedProps(() => {
    const { track, progress } = maskPose(playback)
    const { left, top, width, height } = box
    if (track.kind === 'circle') {
      const r = track.extent * progress * Math.hypot(width, height) / Math.SQRT2
      const x = left + width / 2
      const y = top + height / 2
      return { d: `M${x - r},${y} a${r},${r} 0 1 0 ${2 * r},0 a${r},${r} 0 1 0 ${-2 * r},0 Z` }
    }
    if (track.kind === 'diagonal') {
      const fraction = track.extent * progress
      return { d: `M${left},${top} H${left + width * fraction} L${left},${top + height * fraction} Z` }
    }
    const [t, r, b, l] = (track as Extract<MaskTrack, { kind: 'rect' }>).insets.map((inset) => inset * (1 - progress) / 100)
    const x1 = left + width * l!
    const x2 = left + width * (1 - r!)
    const y1 = top + height * t!
    const y2 = top + height * (1 - b!)
    return { d: `M${x1},${y1} H${x2} V${y2} H${x1} Z` }
  }, [box, playback])
  return <ClipPath id={id}><ClipShape animatedProps={animatedProps} /></ClipPath>
}

const styles = StyleSheet.create({
  fill: { flexGrow: 1, flexShrink: 1 },
  clip: { flexGrow: 1, flexShrink: 1, overflow: 'hidden' },
})
