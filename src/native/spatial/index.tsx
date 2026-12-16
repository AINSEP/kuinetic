import type { ReactNode } from 'react'
import { Button, StyleSheet, View } from 'react-native'
import type { ViewProps, ViewStyle } from 'react-native'
import Animated, { useAnimatedProps, useAnimatedStyle, useDerivedValue } from 'react-native-reanimated'
import type { DerivedValue } from 'react-native-reanimated'
import { flipTriggerEvents, nextFlipState } from '../../shared/geometry/three-d/scenes.js'
import type { FlipEvent } from '../../shared/geometry/three-d/scenes.js'
import type { Director } from '../activation.js'
import type { CompiledDeclaration } from '../compile/types.js'
import { cadenceState, playbackDirection, playbackForward } from '../playhead/index.js'
import type { KuiController } from '../playhead/index.js'
import type { KuiParts } from '../renderers.js'
import { cubeContent } from './cube.js'
import { isBack, turnTransform } from './flip.js'
import type { FlipCardTrack } from './flip.js'

interface FaceProps {
  angle: DerivedValue<number>
  perspective: number
  back: boolean
  active: boolean
  children: ReactNode
}

function Face({ angle, perspective, back, active, children }: Readonly<FaceProps>) {
  const visible = useDerivedValue(() => isBack(angle.value) === back)
  const painted = useAnimatedStyle((): ViewStyle => ({
    opacity: Number(visible.value),
    transform: turnTransform(perspective, 'rotateY', angle.value + (back ? 180 : 0)),
  }))
  const access = useAnimatedProps<ViewProps>(() => {
    const eligible = active && visible.value
    return { pointerEvents: eligible ? 'auto' : 'none', accessibilityElementsHidden: !eligible,
      importantForAccessibility: eligible ? 'auto' : 'no-hide-descendants' }
  })
  return (
    <Animated.View collapsable={false} style={[back ? StyleSheet.absoluteFill : styles.front, painted]} animatedProps={access}>
      {children}
    </Animated.View>
  )
}

interface CardBinding {
  position: number
  track: FlipCardTrack
  instantAt?: number
}

export function flipCardBinding(compiled: CompiledDeclaration | undefined): CardBinding | undefined {
  const position = compiled?.steps.findIndex((step) => step.renderer === 'flip-card') ?? -1
  const step = compiled?.steps[position]
  const track = step?.style.flipCard
  if (track) return { position, track, instantAt: step.durationMs === 0 ? step.startMs : undefined }
}

interface CardContent {
  playhead: KuiController
  director: Director
  parts: KuiParts | undefined
  active: boolean
  children: ReactNode
}

function useCardAngle({ position, instantAt }: Pick<CardBinding, 'position' | 'instantAt'>, playhead: KuiController) {
  const { samples, elapsed, state } = playhead
  const direction = playbackDirection(playhead)
  return useDerivedValue(() => {
    if (instantAt === undefined) return -180 * (samples.value[position]?.progress ?? 0)
    // A zero-length turn switches at its start, including when reversing back to that instant.
    const local = elapsed.value - instantAt
    const flipped = local > 0 || (local === 0 && direction.value > 0 && state.value !== 'idle')
    return flipped ? -180 : 0
  })
}

function FlipCard({ position, track, instantAt, playhead, director, parts, active }: Readonly<CardBinding & Omit<CardContent, 'children' | 'parts'> & { parts: KuiParts }>) {
  const { perspective, trigger } = track
  const angle = useCardAngle({ position, instantAt }, playhead)
  const goal = () => {
    const state = cadenceState(playhead)
    return state === 'running' || state === 'finished' ? playbackForward(playhead) : isBack(angle.value) === true
  }
  const turn = (next: boolean, current: boolean) => {
    if (next === current) return
    if (next) director.forward()
    else director.backward()
  }
  const hover = (edge: FlipEvent): NonNullable<ViewProps['onPointerEnter']> => (event) => {
    if (!active || event.nativeEvent.pointerType === 'touch') return
    const current = goal()
    turn(nextFlipState(trigger, current, edge)!, current)
  }
  const press = () => {
    const current = goal()
    turn(!current, current)
  }
  const events = flipTriggerEvents(trigger)
  return (
    <View style={styles.stage} onPointerEnter={events.enter ? hover('enter') : undefined}
      onPointerLeave={events.leave ? hover('leave') : undefined}>
      <View style={styles.stage}>
        <Face angle={angle} perspective={perspective} back={false} active={active}>{parts.front}</Face>
        <Face angle={angle} perspective={perspective} back active={active}>{parts.back}</Face>
      </View>
      <Button title="Flip card" disabled={!active} onPress={press} />
    </View>
  )
}

export function spatialChildren(compiled: CompiledDeclaration | undefined, binding: CardBinding | undefined, { parts, children, ...runtime }: CardContent) {
  const cube = cubeContent(compiled, parts, runtime.playhead, runtime.active)
  return { children: binding || cube ? <>{binding && <FlipCard {...binding} {...runtime} parts={parts!} />}{cube}{children}</> : children }
}

const styles = StyleSheet.create({
  stage: { flexGrow: 1, flexShrink: 1 },
  front: { flexGrow: 1 },
})
