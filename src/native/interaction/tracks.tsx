import { Platform, processColor, StyleSheet } from 'react-native'
import type { BoxShadowValue, StyleProp, ViewStyle } from 'react-native'
import { interpolateColor } from 'react-native-reanimated'
import { BEAM_ROTATE_TRACK, HOVER_PRESET_DESCRIPTORS, SHINE_SWEEP_TRACK, SPLIT_FLAP_TRACK_SETS, timingParameters } from '../../shared/motion/hover.js'
import { PRESS_DESCRIPTOR, PRESS_PRESET_NAME, PRESS_TIMING } from '../../shared/motion/press.js'
import { clamp01 } from '../../shared/scroll/progress.js'
import type { ResolvedEffect } from '../compile/resolve.js'
import { quantity, styleTrackOf } from '../compile/styles.js'
import type { Quantity } from '../compile/styles.js'
import type { StyleChannel, StyleChannelTrack, StyleTrack } from '../compile/types.js'

const hoverNames = new Set(HOVER_PRESET_DESCRIPTORS.map(({ name }) => name))
export const interactionPreset = (name: string) => name === PRESS_PRESET_NAME || hoverNames.has(name)
export const interactionTiming = (id: string) => id === PRESS_DESCRIPTOR.id ? timingParameters(PRESS_TIMING.duration, PRESS_TIMING.ease) : undefined
export const linearInteraction = (name: string) => name === 'icon-spin' || beam(name)
const beam = (name: string) => name === 'beam-border' || name === 'beam-border-auto'
export const interactionRepeat = (name: string) => beam(name) ? 'infinite' : undefined

interface Border {
  kind: 'draw' | 'beam'
  color: string
  width: number
  outset: number
  arc: number
  softness: number
}
interface Shine { kind: 'shine'; color: string; width: number; angle: number; from: number; to: number }
interface Underline { kind: 'underline'; color: string; center: boolean }
export type Decoration = Border | Shine | Underline
export interface Shadow { y: number; blur: number; spread: number; color: string }
export interface InteractionTrack {
  decoration?: Decoration
  shadow?: Shadow
  radius?: number
  press?: number
  depth?: true
}

function channel(channel: StyleChannel, from: number, to: number, unit: StyleChannelTrack['unit']): StyleChannelTrack {
  return { channel, unit, stops: [{ at: 0, value: from }, { at: 1, value: to }] }
}

function literal(value: string, pattern: RegExp) {
  return Number(pattern.exec(value)![1])
}

function flapChannels() {
  const [flat, tipped] = SPLIT_FLAP_TRACK_SETS[0]!.tracks[0]!.stops.map(({ declarations }) =>
    (declarations[0]!.values[0] as { literal: string }).literal)
  const peak = Number(SPLIT_FLAP_TRACK_SETS[0]!.tracks[0]!.stops[1]!.at) / 100
  const angle = literal(tipped!, /rotateX\((-?\d+)deg\)/)
  const depth = literal(tipped!, /\* ([\d.]+)\)/)
  const perspective = literal(flat!, /, (\d+)px/)
  const rotation = channel('rotateX', 0, 0, 'deg')
  const projection = channel('flapScale', 1, 1, '')
  rotation.stops.splice(1, 0, { at: peak, value: angle })
  projection.stops.splice(1, 0, { at: peak, value: 1 / (1 - depth) })
  return [channel('perspective', perspective, perspective, ''), rotation, projection]
}

function dimensions(effect: ResolvedEffect, problems: string[]) {
  return (key: string, fallback: number) => {
    const raw = effect.params[key]
    if (!raw) return fallback
    const result = quantity(raw, 'length')
    if ('value' in result && result.value.unit === 'px') return result.value.value
    problems.push(`"${effect.spec.name}": parameter "${key}" needs a native length in px`)
    return fallback
  }
}

// Shared validation has converted and checked angles before binding.
const asAngle = (text: string) => (quantity(text, 'angle') as { value: Quantity }).value.value

function borderOf(name: string, params: ResolvedEffect['params'], length: ReturnType<typeof dimensions>): Border {
  const rotation = literal((BEAM_ROTATE_TRACK.stops[0]!.declarations[0]!.values[0] as { literal: string }).literal, /^(\d+)deg$/)
  const moving = beam(name)
  const color = moving ? '#22a6e8' : '#d2691e'
  return { kind: moving ? 'beam' : 'draw', color: params.color || color,
    width: Math.max(0, length('width', moving ? 3 : 2)), outset: length('outset', 0),
    arc: clamp01(asAngle(params.arc ?? '360deg') / rotation), softness: Number(params.softness ?? '0') }
}

function shineOf(params: ResolvedEffect['params']): Shine {
  // The web gradient is 220% of the host width. Convert its background positions to band offsets.
  const [from, to] = SHINE_SWEEP_TRACK.stops.map(({ declarations }) =>
    0.6 - 1.2 * parseFloat((declarations[0]!.values[0] as { literal: string }).literal) / 100)
  return { kind: 'shine', color: params.color || 'rgba(255,255,255,0.35)', width: clamp01(Number(params.width)),
    angle: asAngle(params.angle!), from: from!, to: to! }
}

function decorationOf(name: string, params: ResolvedEffect['params'], length: ReturnType<typeof dimensions>): Decoration | undefined {
  if (name === 'border-draw' || beam(name)) return borderOf(name, params, length)
  if (name === 'shine-sweep') return shineOf(params)
  if (name === 'underline-slide' || name === 'underline-center') {
    return { kind: 'underline', color: params.color || '#176181', center: name === 'underline-center' }
  }
}

function hostTracks(effect: ResolvedEffect, paint: InteractionTrack, problems: string[], length: ReturnType<typeof dimensions>) {
  const { params, spec: { name, params: authored } } = effect
  switch (name) {
    case 'lift-shadow':
      paint.shadow = { y: 14, blur: 28, spread: -12, color: 'rgba(0,0,0,0.45)' }
      // falls through
    case 'lift':
      return [channel('translateY', 0, -length('distance', 6), 'px')]
    case 'pop':
      if (authored.press !== undefined) paint.press = Number(params.press)
      return [channel('scale', 1, Number(params.scale), '')]
    case PRESS_PRESET_NAME: {
      const depth = length('depth', 2)
      paint.depth = true
      paint.shadow = { y: depth, blur: 2 * depth, spread: -depth, color: params.color || 'rgba(0,0,0,0.35)' }
      return [channel('scale', 1, Number(params.scale), '')]
    }
    case 'border-glow':
      paint.shadow = { y: 0, blur: 0, spread: 3, color: params.color || '#d2691e' }
      return []
    case 'split-flap':
      return flapChannels()
    default: {
      const { track, problems: unmapped } = styleTrackOf(effect)
      problems.push(...unmapped)
      return track.channels
    }
  }
}

export function prepareInteraction(effect: ResolvedEffect) {
  const problems: string[] = []
  const length = dimensions(effect, problems)
  const decoration = decorationOf(effect.spec.name, effect.params, length)
  const paint: InteractionTrack = { decoration }
  const channels = decoration ? [] : hostTracks(effect, paint, problems, length)
  return { renderer: 'interaction' as const, style: { channels, interaction: paint }, channels: [...effect.primitive.channels], problems }
}

export function bindInteraction(style: StyleTrack, authored: StyleProp<object>, problems: string[]) {
  const paint = { ...style.interaction! }
  if (paint.shadow && (!(Platform.OS === 'ios' || (Platform.OS === 'android' && Number(Platform.Version) >= 28)) || processColor(paint.shadow.color) == null)) {
    problems.push('box shadow is unavailable on this native surface')
    delete paint.shadow
  }
  if (paint.decoration) paint.radius = Number((StyleSheet.flatten(authored) as ViewStyle | undefined)?.borderRadius) || 0
  return { ...style, interaction: paint }
}

export function shadowAt({ y, blur, spread, color }: Shadow, progress: number): BoxShadowValue[] {
  'worklet'
  const p = clamp01(progress)
  return [{ offsetX: 0, offsetY: y * p, blurRadius: Math.max(0, blur * p), spreadDistance: spread * p,
    color: interpolateColor(p, [0, 1], ['transparent', color], 'RGB', { gamma: 1 }) }]
}

export const PRESS = 1
export const HOVER = 2
export const FOCUS = 4

export function pressProgress(input: number, mixed: boolean, progress: number, scale?: number): [number, number | undefined] {
  'worklet'
  const pressed = (input & PRESS) !== 0
  return [mixed && (input & (FOCUS | HOVER)) !== 0 ? Number(pressed) : progress, pressed ? scale : undefined]
}
