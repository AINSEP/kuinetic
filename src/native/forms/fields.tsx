import type { ReactNode } from 'react'
import { StyleSheet } from 'react-native'
import type { ViewStyle } from 'react-native'
import Animated, { interpolateColor, useAnimatedProps, useAnimatedStyle } from 'react-native-reanimated'
import type { SharedValue } from 'react-native-reanimated'
import Svg, { Path } from 'react-native-svg'
import { FOCUS_RING_TRACK, VALIDATE_CHECK_TRACK } from '../../shared/forms/descriptors.js'
import { timingParameters } from '../../shared/motion/hover.js'
import { inlineDirection } from '../style.js'
import type { StepSample } from '../playhead/sample.js'

export const ACCENT = '#d2691e'
export const REST = '#9a8d80'
const CHECK_LENGTH = 24
const AnimatedPath = Animated.createAnimatedComponent(Path)

const ringTo = FOCUS_RING_TRACK.stops[1]!.declarations[0]!.values[0] as { literal: string }
const checkTo = VALIDATE_CHECK_TRACK.stops[0]!.declarations[0]!.values[0] as { literal: string }
const RING_WIDTH = Number.parseFloat(ringTo.literal.split(' ')[3]!)
const CHECK_END = Number(checkTo.literal)

const FIELD_DURATIONS = new Map([
  ['label-float', '180ms'], ['input-underline-grow', '220ms'], ['toggle-morph', '200ms'],
  ['checkbox-draw', '220ms'], ['radio-fill', '180ms'],
])

export function fieldTiming(name: string) {
  const duration = FIELD_DURATIONS.get(name)
  if (duration) return timingParameters(duration)
}

export interface FieldTarget {
  index: number
  to: number
}
export interface FieldTransition extends FieldTarget {
  from: number
  offset?: number
}

export function amountAt({ from, to }: FieldTransition, sample: StepSample | undefined): number {
  'worklet'
  const progress = Math.min(1, Math.max(0, sample?.progress ?? 0))
  return from + (to - from) * progress
}

export function fieldAmount(transition: FieldTransition, samples: StepSample[]): number {
  'worklet'
  return amountAt(transition, samples[transition.index])
}

export type FieldTransitions = Record<number, FieldTransition | undefined>

export interface FieldMotion {
  initial: FieldTransition
  transitions: SharedValue<FieldTransitions>
  samples: SharedValue<StepSample[]>
  reduced: boolean
}

export function amountOf({ initial, transitions, samples, reduced }: FieldMotion): number {
  'worklet'
  const transition = transitions.value[initial.index] ?? initial
  return reduced ? transition.to : fieldAmount(transition, samples.value)
}

// The real control owns focus, hit testing and accessibility, including its checked state.
export const DECORATION = { pointerEvents: 'none', accessible: false, accessibilityElementsHidden: true,
  importantForAccessibility: 'no-hide-descendants' } as const

const styles = StyleSheet.create({
  label: { position: 'absolute', top: 12, start: 0 },
  underline: { position: 'absolute', bottom: 0, left: 0, right: 0, height: 2, backgroundColor: ACCENT },
  ring: { ...StyleSheet.absoluteFill, borderColor: '#d2691e8c', borderRadius: 6 },
  toggle: { borderRadius: 999, justifyContent: 'center' },
  thumb: { borderRadius: 999, backgroundColor: 'white' },
  dot: { borderRadius: 999, backgroundColor: ACCENT },
  range: { height: 4, borderRadius: 999, backgroundColor: REST, overflow: 'hidden' },
  fill: { height: '100%', backgroundColor: ACCENT },
})

export type FieldVisual = 'label' | 'underline' | 'ring' | 'dot' | 'fill'

function fieldStyle(kind: FieldVisual, amount: number, dir: number): ViewStyle {
  'worklet'
  switch (kind) {
    case 'label': return { transformOrigin: dir === 1 ? 'left center' : 'right center',
      transform: [{ translateY: -21.6 * amount }, { scale: 1 - 0.18 * amount }] }
    case 'underline': return { transformOrigin: dir === 1 ? 'left center' : 'right center', transform: [{ scaleX: amount }] }
    case 'ring': return { borderWidth: RING_WIDTH * amount }
    case 'dot': return { transform: [{ scale: amount }] }
    case 'fill': return { width: `${amount}%` }
  }
}

interface FieldPaint {
  motion: FieldMotion
  kind: FieldVisual
  scale: number
  part: ReactNode
}

export function FieldToggle({ motion, scale, part }: Readonly<Omit<FieldPaint, 'kind'>>) {
  const dir = inlineDirection()
  const track = useAnimatedStyle(() => ({
    backgroundColor: interpolateColor(amountOf(motion), [0, 1], [REST, ACCENT]),
  }))
  const thumb = useAnimatedStyle(() => ({ transform: [{ translateX: dir * 18 * scale * amountOf(motion) }] }))
  return (
    <Animated.View {...DECORATION} style={[styles.toggle, { width: 40 * scale, height: 22 * scale, paddingStart: 2 * scale }, track]}>
      <Animated.View style={[styles.thumb, { width: 18 * scale, height: 18 * scale }, thumb]}>{part}</Animated.View>
    </Animated.View>
  )
}

export function FieldPart({ motion, kind, scale, part }: Readonly<FieldPaint>) {
  const dir = inlineDirection()
  const animated = useAnimatedStyle(() => fieldStyle(kind, amountOf(motion), dir))
  if (kind === 'fill') {
    return (
      <Animated.View {...DECORATION} style={styles.range}>
        <Animated.View style={[styles.fill, animated]}>{part}</Animated.View>
      </Animated.View>
    )
  }
  const size = kind === 'dot' ? { width: 10 * scale, height: 10 * scale } : undefined
  return <Animated.View {...DECORATION} style={[styles[kind], size, animated]}>{part}</Animated.View>
}

export function FieldCheck({ motion }: Readonly<{ motion?: FieldMotion }>) {
  const animatedProps = useAnimatedProps(() => ({
    strokeDashoffset: motion ? CHECK_LENGTH + (CHECK_END - CHECK_LENGTH) * amountOf(motion) : CHECK_END,
  }))
  return (
    <Animated.View {...DECORATION}>
      <Svg width={24} height={24} viewBox="0 0 24 24">
        <AnimatedPath d="M4 12l5 5L20 6" fill="none" stroke={ACCENT} strokeWidth={2}
          strokeLinecap="round" strokeLinejoin="round" strokeDasharray={CHECK_LENGTH} animatedProps={animatedProps} />
      </Svg>
    </Animated.View>
  )
}
