import { StyleSheet, View } from 'react-native'
import Animated, { useAnimatedProps, useAnimatedStyle } from 'react-native-reanimated'
import type { SharedValue } from 'react-native-reanimated'
import Svg, { Circle, Path } from 'react-native-svg'
import { CONFETTI_DELAY_SPREAD, CONFETTI_PIECE_TRACK, confettiPose } from '../../shared/motion/bursts.js'
import type { ConfettiPose } from '../../shared/motion/bursts.js'
import { clamp01 } from '../../shared/scroll/progress.js'
import type { ResolvedEffect } from '../compile/resolve.js'
import { quantity, styleTrackOf } from '../compile/styles.js'
import type { StyleChannelTrack } from '../compile/types.js'
import type { KuiController } from '../playhead/index.js'
import { valueAt } from '../style.js'

export interface Point {
  x: number
  y: number
}

interface Piece {
  channels: StyleChannelTrack[]
  delay: number
  color: string
  round: boolean
}

export interface Particles {
  kind: 'particles'
  pointer: boolean
  heart: boolean
  size: number
  pieces: Piece[]
}

export interface Ripple {
  kind: 'ripple'
  pointer: boolean
  color: string
  start: number
  extent: number
}

const COLORS = ['#f43f5e', '#fbbf24', '#34d399', '#60a5fa', '#c084fc']
const HEART = 'M5 9.5 C2 7 0 5.4 0 3.3 C0 0.5 3.6 0 5 2.4 C6.4 0 10 0.5 10 3.3 C10 5.4 8 7 5 9.5Z'
const AnimatedCircle = Animated.createAnimatedComponent(Circle)

function pieceTracks(effect: ResolvedEffect, pose: ConfettiPose, fan: number) {
  // Resolve the particle track's web custom properties against the seeded pose on JS.
  const variables = new Map([
    ['calc(var(--kui-piece-x) * 0.4 * var(--kui-confetti-fan, 1))', String(pose.x * fan * 0.4)],
    ['calc(var(--kui-piece-x) * var(--kui-confetti-fan, 1))', String(pose.x * fan)],
    ['var(--kui-piece-rise)', String(pose.rise)],
    ['calc(80px - var(--kui-piece-rise) * 0.5)', String(80 - pose.rise * 0.5)],
    ['var(--kui-piece-turn)', `${pose.turn}deg`],
  ])
  const stops = CONFETTI_PIECE_TRACK.stops.map((stop) => ({
    ...stop,
    declarations: stop.declarations.map((declaration) => ({
      ...declaration, values: declaration.values.map((value) => {
        const literal = variables.get((value as { literal: string }).literal)
        return literal === undefined ? value : { literal }
      }),
    })),
  }))
  return styleTrackOf({ ...effect, tracks: [{ ...CONFETTI_PIECE_TRACK, stops }] }).track.channels
}

export function prepareParticles(effect: ResolvedEffect, heart: boolean): Particles {
  const { params } = effect
  const size = quantity(params.size ?? '10px', 'length')
  const fan = Number(params.fan ?? 1)
  const pieces = Array.from({ length: Number(params.pieces) || COLORS.length }, (_, i) => {
    const pose = confettiPose(i)
    return {
      channels: pieceTracks(effect, pose, fan), delay: pose.delayShare * CONFETTI_DELAY_SPREAD,
      color: heart ? COLORS[0]! : params[`color${pose.slot}`] || COLORS[pose.slot - 1]!, round: pose.round,
    }
  })
  return { kind: 'particles', pointer: params.origin === 'pointer', heart, pieces,
    size: 'value' in size && size.value.unit === 'px' ? Math.max(0, size.value.value) : 6 }
}

export interface BurstFrame {
  index: number
  samples: KuiController['samples']
  state: KuiController['state']
  reduced: boolean
  origin: SharedValue<Point | null>
  center: SharedValue<Point>
}

function progressOf({ samples, index, state, reduced }: BurstFrame): number {
  'worklet'
  const sample = samples.value[index]
  return reduced || state.value === 'idle' || sample?.state !== 'active' ? 0 : clamp01(sample.progress)
}

function originOf({ origin, center }: BurstFrame, pointer: boolean): Point {
  'worklet'
  return (pointer ? origin.value : null) ?? center.value
}

export function RipplePaint({ mark, track, frame }: Readonly<{ mark: Ripple; track: StyleChannelTrack[]; frame: BurstFrame }>) {
  const { color, extent, start, pointer } = mark
  const [scale, alpha] = track
  const animatedProps = useAnimatedProps(() => {
    const progress = progressOf(frame)
    const { x, y } = originOf(frame, pointer)
    return { cx: x, cy: y, r: 6 * (start + (extent - start) * valueAt(scale!, progress, 0, 1)),
      opacity: valueAt(alpha!, progress, 0, 1) }
  }, [frame, pointer, extent, start, scale, alpha])
  return <Svg width="100%" height="100%"><AnimatedCircle fill={color} animatedProps={animatedProps} /></Svg>
}

function Particle({ piece, size, mark, frame }: Readonly<{ piece: Piece; size: number; mark: Particles; frame: BurstFrame }>) {
  const { heart, pointer } = mark
  const { channels, delay, color, round } = piece
  const [x, y, rotate, alpha] = channels
  const animated = useAnimatedStyle(() => {
    const progress = clamp01((progressOf(frame) - delay) / (1 - delay))
    const origin = originOf(frame, pointer)
    return {
      left: origin.x - size / 2, top: origin.y - size / 2,
      opacity: valueAt(alpha!, progress, 0, 1),
      transform: [
        { translateX: valueAt(x!, progress, 0, 1) }, { translateY: valueAt(y!, progress, 0, 1) },
        { rotate: `${valueAt(rotate!, progress, 0, 1)}deg` },
      ],
    }
  }, [frame, pointer, size, x, y, rotate, alpha, delay])
  return (
    <Animated.View style={[{ position: 'absolute', width: size, height: size }, animated]}>
      {heart ? <Svg width={size} height={size} viewBox="0 0 10 10"><Path fill={color} d={HEART} /></Svg>
        : <View style={[StyleSheet.absoluteFill, { backgroundColor: color, borderRadius: round ? size / 2 : 0 }]} />}
    </Animated.View>
  )
}

export function ParticlePool({ mark, frame }: Readonly<{ mark: Particles; frame: BurstFrame }>) {
  return mark.pieces.map((piece, index) => <Particle key={index} piece={piece} mark={mark} size={mark.size} frame={frame} />)
}
