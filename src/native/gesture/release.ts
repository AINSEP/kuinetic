import type { SharedValue } from 'react-native-reanimated'
import type { AmbientPoint } from '../ambient.js'
import type { SvgInputs } from '../svg/draw.js'
import type { ShowcaseInputs } from '../showcase-widgets/index.js'
import type { KuiVideoClip } from '../media/video.js'
import type { MediaInputs } from '../media/index.js'
import type { FeedbackInputs } from '../feedback/index.js'
import type { DragPoint, DragRange } from '../../shared/gesture/drag.js'
import { applyAxis, endVector, releasePlan } from '../../shared/gesture/math.js'
import type { Axis, Direction, GestureVector } from '../../shared/gesture/math.js'
import { isSettled, MAX_SETTLE_MS, stepSpring } from '../../shared/spring.js'
import type { SpringConfig } from '../../shared/spring.js'
import type { KuiAudioSource } from '../audio.js'
import type { FormInputs } from '../forms/index.js'
import { settlePan } from './pan.js'
import type { PanOptions, PanState } from './pan.js'

/** Controlled host data and callbacks delivered on the React Native thread. */
export interface KuiInputs {
  /** Called when a released drag reaches its resting position. */
  onGestureComplete?: () => void
  onSwipe?: (direction: Direction) => void
  onLongPress?: () => void
  form?: FormInputs
  svg?: SvgInputs
  /** App-supplied frames for an audio declaration on this host. */
  audio?: KuiAudioSource
  media?: MediaInputs
  video?: KuiVideoClip
  /** Normalized host coordinates for spotlight-follow. */
  ambientPoint?: AmbientPoint
  feedback?: FeedbackInputs
  showcase?: ShowcaseInputs
}

export interface SwipeOptions {
  axis: Axis
  velocity: number
}

export interface ReleaseRuntime {
  state: SharedValue<PanState>
  generation: SharedValue<number>
  complete: (generation: number) => void
}

export function finishRelease({ state, generation, complete }: ReleaseRuntime, target: DragPoint) {
  'worklet'
  state.value = { offset: target, axis: state.value.axis }
  complete(generation.value)
}

function animateRelease(runtime: ReleaseRuntime, spring: SpringConfig, velocity: DragPoint) {
  'worklet'
  const { state, generation } = runtime
  const id = generation.value
  let started: number | undefined
  let previous: number | undefined
  function frame(time: number) {
    const current = state.value
    const { target, offset } = current
    if (id !== generation.value || !target) return
    started ??= time
    const dt = (time - (previous ?? time)) / 1000
    previous = time
    const x = stepSpring({ value: offset.x, velocity: velocity.x }, target.x, spring, dt)
    const y = stepSpring({ value: offset.y, velocity: velocity.y }, target.y, spring, dt)
    const finite = [x.value, y.value, x.velocity, y.velocity].every(Number.isFinite)
    if (!finite || time - started >= MAX_SETTLE_MS || (isSettled(x, target.x, spring) && isSettled(y, target.y, spring))) {
      finishRelease(runtime, target)
      return
    }
    velocity = { x: x.velocity, y: y.velocity }
    state.value = { ...current, offset: { x: x.value, y: y.value } }
    globalThis.requestAnimationFrame(frame)
  }
  globalThis.requestAnimationFrame(frame)
}

interface ReleaseEvent {
  vector: GestureVector
  canceled: boolean
  reduced: boolean
}

export function releasePan(runtime: ReleaseRuntime, options: PanOptions, range: DragRange | undefined, event: ReleaseEvent) {
  'worklet'
  const current = runtime.state.value
  const { axis, offset } = current
  const { release } = options
  const { canceled, reduced } = event
  if (!release) {
    const next = settlePan(current, options.detents, range)
    if (canceled) runtime.state.value = next
    else finishRelease(runtime, next.offset)
    return
  }
  const inertia = release.inertia && !reduced
  const vector = applyAxis(endVector(event.vector, canceled, true), axis)
  const { x, y } = releasePlan(offset, vector, {
    returns: release.returns, inertia, momentum: release.momentum,
    target: (key, value) => {
      const locked = axis !== 'both' && axis !== key
      return locked || !Number.isFinite(value) ? offset[key] : value
    },
  })
  const target = settlePan({ axis, offset: { x: x.destination, y: y.destination } }, options.detents, range).offset
  if (canceled) runtime.state.value = { axis, offset: target }
  else if (reduced) finishRelease(runtime, target)
  else {
    runtime.state.value = { axis, offset, target }
    animateRelease(runtime, release.spring, { x: x.velocity, y: y.velocity })
  }
}
