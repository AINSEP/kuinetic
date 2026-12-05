import { createContext, Fragment, useCallback, useContext, useId, useLayoutEffect, useMemo, useState } from 'react'
import type { ComponentPropsWithRef, ReactNode } from 'react'
import { View } from 'react-native'
import type { ViewStyle } from 'react-native'
import Animated, { useAnimatedStyle, useDerivedValue, useFrameCallback, useSharedValue } from 'react-native-reanimated'
import type { SharedValue } from 'react-native-reanimated'
import { cameraLayerDepth, cameraTravel, pointerTarget, stageTiltFor, stepTilt } from '../shared/scene/camera.js'
import { lerp, stepLocalProgress } from '../shared/scene/scenes.js'
import type { StepConfig, TransitionValue } from '../shared/scene/scenes.js'
import { clamp01 } from '../shared/scroll/progress.js'
import { useKuiAudioBands } from './audio.js'
import { useWarnings } from './context.js'
import { inside } from './interaction/touch-paint.js'
import type { useTouch } from './interaction/touch.js'
import type { StepSample } from './playhead/sample.js'
import { compareDepth, projectPlane } from './projection.js'
import type { KuiParts } from './renderers.js'
import type { Layer, Stage } from './scene-track.js'

type Register = (key: string, depth: number) => () => void
type Camera = {
  depth: number; travel: SharedValue<number>; tilt: SharedValue<{ x: number; y: number }>
  ranks: ReadonlyMap<string, number>; register: Register
}
const SceneProgress = createContext<SharedValue<number> | null>(null)
const SceneCamera = createContext<Camera | null>(null)
const ZERO_TILT = { x: 0, y: 0 }
const RAD = Math.PI / 180

type Tracking = ReturnType<typeof useTouch>['tracking']
type StageProps = Readonly<{
  stage: Stage; step: number; samples: SharedValue<StepSample[]>; scroll: SharedValue<number>; scrollDriven: boolean
  tracking: Tracking; touching: boolean; live: boolean; reduced: boolean
  children: ReactNode; parts?: KuiParts
}>

function useCameraTilt(tracking: Tracking, enabled: boolean) {
  const tilt = useSharedValue(ZERO_TILT)
  const frame = useFrameCallback(() => {
    const point = inside(tracking)
    const box = tracking.bounds.value!
    const { x, y } = tilt.value
    const targetX = point ? pointerTarget(point.x - box.left, box.width) : 0
    const targetY = point ? pointerTarget(point.y - box.top, box.height) : 0
    const next = stepTilt({ x, y, targetX, targetY })
    if (next.x !== x || next.y !== y) tilt.value = { x: next.x, y: next.y }
  }, false)
  useLayoutEffect(() => {
    frame.setActive(enabled)
    if (!enabled) tilt.value = ZERO_TILT
    return () => frame.setActive(false)
  }, [enabled, frame, tilt])
  return tilt
}

function useDepthRanks() {
  const [depths, setDepths] = useState<ReadonlyMap<string, number>>(() => new Map())
  const register = useCallback<Register>((key, depth) => {
    setDepths((current) => new Map(current).set(key, depth))
    return () => setDepths((current) => {
      const next = new Map(current)
      next.delete(key)
      return next
    })
  }, [])
  const ranks = useMemo(() => new Map(Array.from(depths, ([key, depth]) => ({ key, depth }))
    .sort((a, b) => compareDepth(a.depth, b.depth, a.key, b.key)).map(({ key }, index) => [key, index + 1])), [depths])
  return { register, ranks }
}

type StageInput = Pick<StageProps, 'tracking' | 'touching' | 'live'>
function CameraScope({ stage: { depth, audio, tilt: tiltEnabled }, progress, tracking, touching, live, children }:
  Readonly<StageInput & { stage: Extract<Stage, { kind: 'camera-scene' }>; progress: SharedValue<number>; children: ReactNode }>) {
  const bands = useKuiAudioBands()
  const level = live && audio ? bands[audio] : 0
  const travel = useDerivedValue(() => cameraTravel(progress.value, level, depth))
  const tilt = useCameraTilt(tracking, live && tiltEnabled && touching)
  const { register, ranks } = useDepthRanks()
  return <SceneCamera.Provider value={{ depth, travel, tilt, register, ranks }}>{children}</SceneCamera.Provider>
}

export function SceneScope({ stage, step, samples, scroll, scrollDriven, reduced, parts, children, ...runtime }: StageProps) {
  const readScroll = scrollDriven || stage.scroll
  const progress = useDerivedValue(() => {
    if (reduced) return stage.kind === 'scene' ? 1 : 0
    return readScroll ? scroll.value : samples.value[step]?.progress ?? 0
  })
  const content = <>{children}{Object.entries(parts ?? {}).map(([key, node]) => <Fragment key={key}>{node}</Fragment>)}</>
  return stage.kind === 'scene'
    ? <SceneProgress.Provider value={progress}>{content}</SceneProgress.Provider>
    : <CameraScope {...runtime} stage={stage} progress={progress}>{content}</CameraScope>
}

function translation(axis: 'translateX' | 'translateY', value: TransitionValue, progress: number) {
  'worklet'
  const next = lerp(value.from, value.to, progress)
  return { [axis]: value.unit === '%' ? `${next}%` : next }
}

function stepStyle({ range, opacity, scale, x, y }: StepConfig, global: number): ViewStyle {
  'worklet'
  if (range[0] >= range[1]) return {}
  const progress = stepLocalProgress(range, global)
  const transform: NonNullable<ViewStyle['transform']> & object[] = []
  if (x) transform.push(translation('translateX', x, progress) as { translateX: number | `${number}%` })
  if (y) transform.push(translation('translateY', y, progress) as { translateY: number | `${number}%` })
  if (scale) transform.push({ scale: lerp(scale.from, scale.to, progress) })
  return { ...(opacity && { opacity: clamp01(lerp(opacity.from, opacity.to, progress)) }),
    ...(transform.length > 0 && { transform }) }
}

type Surface = ComponentPropsWithRef<typeof View>

function StepSurface({ config, progress, surface }: Readonly<{ config: StepConfig; progress: SharedValue<number>; surface: Surface }>) {
  const style = useAnimatedStyle(() => stepStyle(config, progress.value))
  return <Animated.View {...surface} style={[surface.style, style]} />
}

function CameraSurface({ z, camera, surface }: Readonly<{ z: number; camera: Camera; surface: Surface }>) {
  const key = useId()
  const { depth, travel, tilt, register, ranks } = camera
  useLayoutEffect(() => register(key, z), [register, key, z])
  const size = useSharedValue({ width: 0, height: 0 })
  const style = useAnimatedStyle(() => {
    const { rotateX, rotateY } = stageTiltFor(tilt.value.x, tilt.value.y)
    const { width, height } = size.value
    const matrix = projectPlane({ x: 0, y: 0, z: cameraLayerDepth(z, travel.value), pitch: rotateX * RAD, yaw: rotateY * RAD },
      depth, width, height)
    return { opacity: Number(Boolean(matrix)), transform: matrix ? [{ matrix }] : [], pointerEvents: matrix ? 'box-none' : 'none' }
  })
  const onLayout: NonNullable<Surface['onLayout']> = (event) => {
    const { width, height } = event.nativeEvent.layout
    size.value = { width, height }
    surface.onLayout?.(event)
  }
  return <Animated.View {...surface} onLayout={onLayout} style={[surface.style, { zIndex: ranks.get(key) }, style]} />
}

/** Paint on the layer's outer box so projected layers are ordered as native siblings. */
export function SceneSurface({ layer, surface }: Readonly<{ layer: Layer; surface: Surface }>) {
  const progress = useContext(SceneProgress)
  const camera = useContext(SceneCamera)
  const valid = layer.kind === 'scene-step' ? Boolean(progress) : Boolean(camera)
  useWarnings(valid ? undefined : [`"${layer.kind}": requires a ${layer.kind === 'scene-step' ? 'scene' : 'camera-scene'} ancestor`])
  if (layer.kind === 'scene-step' && progress) return <StepSurface config={layer.config} progress={progress} surface={surface} />
  if (layer.kind === 'camera-layer' && camera) return <CameraSurface z={layer.z} camera={camera} surface={surface} />
  return <View {...surface} />
}
