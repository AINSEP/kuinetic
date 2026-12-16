import { CAMERA_PRESET_DESCRIPTORS, parseDepth } from '../shared/scene/camera.js'
import { SCENE_PRESET_DESCRIPTORS, parseTransitionValue } from '../shared/scene/scenes.js'
import type { StepConfig } from '../shared/scene/scenes.js'
import { parseAudioBand } from '../shared/shader/options.js'
import type { AudioBand } from '../shared/shader/options.js'
import type { Timeline } from '../shared/types.js'
import type { ResolvedEffect } from './compile/resolve.js'
import type { CompiledDeclaration } from './compile/types.js'

export type Stage = { kind: 'scene'; scroll: boolean } |
  { kind: 'camera-scene'; scroll: boolean; depth: number; tilt: boolean; audio: AudioBand | null }
export type Layer = { kind: 'scene-step'; config: StepConfig } | { kind: 'camera-layer'; z: number }
export type SceneTrack = Stage | Layer

const NAMES = new Set([...SCENE_PRESET_DESCRIPTORS, ...CAMERA_PRESET_DESCRIPTORS].map(({ name }) => name))

function transition(raw: string, key: string, problems: string[]) {
  if (!raw) return null
  const value = parseTransitionValue(raw)
  const units = key === 'x' || key === 'y' ? ['', 'px', '%'] : ['']
  if (value && Number.isFinite(value.from) && Number.isFinite(value.to) && units.includes(value.unit)) return value
  problems.push(`scene-step parameter "${key}" needs a finite transition in native units`)
  return null
}

function sceneTrack({ spec, params }: ResolvedEffect, problems: string[]): SceneTrack {
  switch (spec.name) {
    case 'scene': return { kind: 'scene', scroll: params.progress !== 'time' }
    case 'camera-scene': return { kind: 'camera-scene', scroll: !spec.duration, depth: Number(params.depth),
      tilt: params['mouse-tilt'] === 'on', audio: parseAudioBand(params.audio!) }
    case 'camera-layer': return { kind: 'camera-layer', z: parseDepth(params.z) }
    default: return { kind: 'scene-step', config: { range: [Number(params.from), Number(params.to)],
      opacity: transition(params.opacity!, 'opacity', problems), scale: transition(params.scale!, 'scale', problems),
      x: transition(params.x!, 'x', problems), y: transition(params.y!, 'y', problems) } }
  }
}

export function prepareScene(effect: ResolvedEffect) {
  if (!NAMES.has(effect.spec.name)) return
  const problems: string[] = []
  const scene = sceneTrack(effect, problems)
  const channels = effect.primitive.channels.map((channel) => `scene:${channel}`)
  return { renderer: 'scene' as const, style: { channels: [], scene }, channels, problems }
}

export function sceneTimelineProblem(timeline: Timeline) {
  if (timeline === 'time' || timeline === 'scroll' || timeline === 'view') return
  return `timeline:${timeline} has no native scene driver`
}

export function sceneUsesScroll(track: SceneTrack | undefined) {
  return (track?.kind === 'scene' || track?.kind === 'camera-scene') && track.scroll
}

export function sceneBindings(bound: CompiledDeclaration | undefined) {
  const steps = bound?.steps ?? []
  const step = steps.findIndex(({ style }) => style.scene?.kind === 'scene' || style.scene?.kind === 'camera-scene')
  const stage = steps[step]?.style.scene as Stage | undefined
  const layer = steps.find(({ style }) => style.scene?.kind === 'scene-step' || style.scene?.kind === 'camera-layer')?.style.scene as Layer | undefined
  return { step, stage, layer, tilt: stage?.kind === 'camera-scene' && stage.tilt }
}
