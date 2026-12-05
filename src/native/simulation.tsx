import { useCallback, useContext, useLayoutEffect, useMemo } from 'react'
import type { ReactNode } from 'react'
import { StyleSheet, View } from 'react-native'
import type { LayoutChangeEvent } from 'react-native'
import type { PanGestureConfig } from 'react-native-gesture-handler'
import Animated, { processColor, useAnimatedProps, useAnimatedReaction, useFrameCallback, useSharedValue } from 'react-native-reanimated'
import type { FrameInfo, SharedValue } from 'react-native-reanimated'
import Svg, { Circle } from 'react-native-svg'
import type { CircleProps } from 'react-native-svg'
import { scheduleOnRN } from 'react-native-worklets'
import { createFluidDrop, FLUID_PRESET_DESCRIPTORS, stepFluidDrop } from '../shared/simulation/fluid.js'
import type { FluidDrop } from '../shared/simulation/fluid.js'
import { PARTICLE_PRESET_DESCRIPTORS, spawnParticlesGrid, stepParticle } from '../shared/simulation/particles.js'
import type { Particle } from '../shared/simulation/particles.js'
import { MAX_FRAME_MS } from '../shared/timing/cadence.js'
import type { CompiledDeclaration } from './compile/types.js'
import { KuiContext, KuiPlaybackScope } from './context.js'
import { deviceAllowsMotion, deviceSnapshot, useDevice } from './device.js'
import type { KuiController, PlayheadState } from './playhead/index.js'

const MAX_PARTICLES = 60
const MAX_DROPS = 32
const STEP_MS = 16
// A stall can contribute at most six 16 ms steps, including any carried time.
const FRAME_BUDGET_MS = Math.floor(MAX_FRAME_MS / STEP_MS) * STEP_MS
const AnimatedCircle = Animated.createAnimatedComponent(Circle)

export type SimulationTrack =
  | { kind: 'particles'; count: number; color: string; radius: number }
  | { kind: 'fluid'; size: number; color: string; viscosity: number }

export function prepareSimulation(name: string, params: Record<string, string>): SimulationTrack | undefined {
  if (PARTICLE_PRESET_DESCRIPTORS.some((preset) => preset.name === name)) {
    return { kind: 'particles', count: Math.min(MAX_PARTICLES, Math.round(Number(params.count))),
      radius: Number(params.radius), color: params.color! }
  }
  if (FLUID_PRESET_DESCRIPTORS.some((preset) => preset.name === name)) {
    return { kind: 'fluid', size: Number(params.size), viscosity: Number(params.viscosity), color: params.color! }
  }
}

export interface SimulationTouch {
  enabled: boolean
  id: number | null
  x: number
  y: number
  vx: number
  vy: number
  sample: number
}

const NO_TOUCH: SimulationTouch = { enabled: false, id: null, x: 0, y: 0, vx: 0, vy: 0, sample: 0 }

function inkVelocity(delta: number) {
  'worklet'
  return Math.max(-20, Math.min(20, delta * 0.2))
}

/** Observe the existing pan recognizer, including touches below its activation threshold. */
export function simulationTouchEvents(touch: SharedValue<SimulationTouch> | undefined, manualActivation: boolean): Partial<PanGestureConfig> {
  if (!touch) return {}
  const release = () => {
    'worklet'
    if (touch.value.id !== null) touch.value = { ...touch.value, id: null }
  }
  return {
    manualActivation,
    onTouchesDown: ({ changedTouches }) => {
      'worklet'
      const first = changedTouches[0]
      const current = touch.value
      if (!current.enabled || current.id !== null || !first) return
      const { id, x, y } = first
      touch.value = { enabled: true, id, x, y, vx: 0, vy: 0, sample: current.sample + 1 }
    },
    onTouchesMove: ({ changedTouches }) => {
      'worklet'
      const current = touch.value
      const next = changedTouches.find(({ id }) => id === current.id)
      if (!next) return
      const { id, x, y } = next
      touch.value = { enabled: true, id, x, y, vx: inkVelocity(x - current.x), vy: inkVelocity(y - current.y), sample: current.sample + 1 }
    },
    onTouchesUp: ({ changedTouches }) => {
      'worklet'
      if (changedTouches.some(({ id }) => id === touch.value.id)) release()
    },
    onTouchesCancel: release,
    onFinalize: release,
  }
}

type Bounds = { width: number; height: number }
type TimedTrack = { startMs: number; track: SimulationTrack }
type World = { particles: Particle[]; drops: FluidDrop[] }
const EMPTY_WORLD: World = { particles: [], drops: [] }

function canTick(enabled: boolean, awake: boolean, state: PlayheadState) {
  'worklet'
  return enabled && awake && state !== 'paused' && state !== 'idle'
}

function makeWorld(track: SimulationTrack | undefined, { width, height }: Bounds): World {
  'worklet'
  const particles = track?.kind === 'particles' ? spawnParticlesGrid(track.count, track.color, width, height) : []
  return { particles, drops: [] }
}

function addDrop(drops: FluidDrop[], track: Extract<SimulationTrack, { kind: 'fluid' }>, touch: SimulationTouch) {
  'worklet'
  if (drops.length === MAX_DROPS) drops.shift()
  drops.push(createFluidDrop(touch.x, touch.y, touch.vx, touch.vy, track))
}

function advanceParticles(particles: Particle[], track: Extract<SimulationTrack, { kind: 'particles' }>, touch: SimulationTouch) {
  'worklet'
  const held = touch.id !== null
  let moving = held
  for (const p of particles) {
    stepParticle(p, touch.x, touch.y, held ? track.radius : 0)
    moving ||= Math.abs(p.x - p.originX) + Math.abs(p.y - p.originY) > 0.5 || Math.abs(p.vx) + Math.abs(p.vy) > 0.02
  }
  if (!moving) {
    for (const p of particles) {
      p.x = p.originX
      p.y = p.originY
      p.vx = p.vy = 0
    }
  }
  return moving
}

function advanceWorld(world: World, track: SimulationTrack, touch: SimulationTouch, steps: number) {
  'worklet'
  for (let step = 0; step < steps; step++) {
    if (track.kind === 'particles') {
      if (!advanceParticles(world.particles, track, touch)) return false
    } else {
      world.drops = world.drops.filter((drop) => !stepFluidDrop(drop, track.viscosity))
      if (world.drops.length === 0) return false
    }
  }
  return true
}

type SimulationProps = { timed: TimedTrack; touch: SharedValue<SimulationTouch>; playhead: KuiController; active: boolean }

function useSimulationInput(
  { timed, touch, playhead: { state, elapsed } }: SimulationProps,
  { awake, bounds, world, remainder }: {
    awake: SharedValue<boolean>; bounds: SharedValue<Bounds>; world: SharedValue<World>; remainder: SharedValue<number>
  },
) {
  useAnimatedReaction(() => {
    const size = bounds.value
    const input = touch.value
    const hasTrack = input.enabled && size.width > 0 && size.height > 0 && state.value !== 'idle' && elapsed.value >= timed.startMs
    return { track: hasTrack ? timed.track : undefined, size, input, paused: state.value === 'paused' }
  }, ({ track, size, input, paused }, previous) => {
    if (!previous || track !== previous.track || size !== previous.size) {
      awake.value = false
      remainder.value = 0
      world.value = makeWorld(track, size)
    }
    if (!track || paused || !previous) return
    if (track.kind === 'particles') {
      if (input.id !== null) awake.value = true
    } else if (input.sample > previous.input.sample) {
      world.modify((data) => {
        addDrop(data.drops, track, input)
        return data
      }, true)
      awake.value = true
    }
  })
}

function useSimulation(props: SimulationProps) {
  const { timed, touch, playhead: { state, elapsed }, active } = props
  const { focused } = useContext(KuiContext)
  const { paused: scopePaused } = useContext(KuiPlaybackScope)
  const device = useDevice()
  const enabled = active && !device.reducedMotion && deviceAllowsMotion(device, focused, scopePaused)
  const awake = useSharedValue(false)
  const bounds = useSharedValue<Bounds>({ width: 0, height: 0 })
  const world = useSharedValue<World>(EMPTY_WORLD)
  const remainder = useSharedValue(0)
  const shouldTick = useCallback(() => {
    'worklet'
    return canTick(touch.value.enabled, awake.value, state.value) && elapsed.value >= timed.startMs
  }, [touch, awake, state, elapsed, timed])
  const frame = useFrameCallback(useCallback(({ timeSincePreviousFrame }: FrameInfo) => {
    'worklet'
    if (!shouldTick() || timeSincePreviousFrame === null) return
    const budget = Math.min(FRAME_BUDGET_MS, remainder.value + Math.max(0, timeSincePreviousFrame))
    const steps = Math.floor(budget / STEP_MS)
    remainder.value = budget - steps * STEP_MS
    if (steps === 0) return
    world.modify((data) => {
      awake.value = advanceWorld(data, timed.track, touch.value, steps)
      if (!awake.value) remainder.value = 0
      return data
    }, true)
  }, [awake, remainder, shouldTick, timed, touch, world]), false)
  const syncFrame = useCallback(() => {
    const snapshot = deviceSnapshot()
    frame.setActive(deviceAllowsMotion(snapshot, true) && !snapshot.reducedMotion && shouldTick())
  }, [frame, shouldTick])
  useLayoutEffect(() => {
    touch.value = { ...NO_TOUCH, enabled }
    return () => {
      touch.value = NO_TOUCH
      frame.setActive(false)
    }
  }, [enabled, frame, touch])

  useAnimatedReaction(() => canTick(touch.value.enabled, awake.value, state.value), (running, wasRunning) => {
    if (running !== wasRunning) scheduleOnRN(syncFrame)
  })
  useSimulationInput(props, { awake, bounds, world, remainder })
  const onLayout = ({ nativeEvent: { layout: { width, height } } }: LayoutChangeEvent) => {
    if (width !== bounds.value.width || height !== bounds.value.height) bounds.value = { width, height }
  }
  return { world, onLayout }
}

function fillBrush(props: Record<string, unknown>) {
  'worklet'
  props.fill = { type: 0, payload: processColor(props.fill as string) }
}

function Dot({ world, index }: Readonly<{ world: SharedValue<World>; index: number }>) {
  const animatedProps = useAnimatedProps<CircleProps>(() => {
    const { particles, drops } = world.value
    const particle = particles[index]
    if (particle) return { cx: particle.x, cy: particle.y, r: particle.radius, opacity: 1, fill: particle.color }
    const drop = drops[index]
    if (drop) return { cx: drop.x, cy: drop.y, r: drop.size / 2, opacity: drop.alpha, fill: drop.color }
    return { cx: 0, cy: 0, r: 0, opacity: 0, fill: 'transparent' }
  }, [index, world], fillBrush)
  return <AnimatedCircle animatedProps={animatedProps} />
}

function Simulation(props: Readonly<SimulationProps>) {
  const { world, onLayout } = useSimulation(props)
  const { track } = props.timed
  const capacity = track.kind === 'particles' ? track.count : MAX_DROPS
  return (
    <View pointerEvents="none" importantForAccessibility="no-hide-descendants" style={StyleSheet.absoluteFill} onLayout={onLayout}>
      <Svg width="100%" height="100%">
        {Array.from({ length: capacity }, (_, index) => <Dot key={index} index={index} world={world} />)}
      </Svg>
    </View>
  )
}

export function useHostSimulation(bound: CompiledDeclaration | undefined, playhead: KuiController, active: boolean) {
  const timed = useMemo(() => {
    const step = bound?.steps.find(({ style }) => style.simulation !== undefined)
    return step && { track: step.style.simulation!, startMs: step.startMs }
  }, [bound])
  const touch = useSharedValue(NO_TOUCH)
  return { timed, touch, playhead, active, input: timed ? touch : undefined }
}

export function simulationContent(children: ReactNode, { timed, touch, playhead, active }: ReturnType<typeof useHostSimulation>) {
  return { children: timed ? <>{children}<Simulation timed={timed} touch={touch} playhead={playhead} active={active} /></> : children }
}
