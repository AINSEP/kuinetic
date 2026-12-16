import { useId } from 'react'
import type { ReactNode } from 'react'
import { StyleSheet, View } from 'react-native'
import type { StyleProp, ViewStyle } from 'react-native'
import Animated, { Extrapolation, interpolate, useAnimatedProps, useAnimatedStyle } from 'react-native-reanimated'
import Svg, { Circle, Defs, Ellipse, LinearGradient, Path, Pattern, RadialGradient, Rect, Stop } from 'react-native-svg'
import { AMBIENT_PRESET_DESCRIPTORS } from '../shared/motion/ambient.js'
import { GLASS_DESCRIPTOR, GLASS_PRESET } from '../shared/motion/materials.js'
import { clamp01 } from '../shared/scroll/progress.js'
import type { ResolvedEffect } from './compile/resolve.js'
import { positions, quantity } from './compile/styles.js'
import type { CompiledDeclaration } from './compile/types.js'
import type { KuiController } from './playhead/index.js'
import type { KuiInputs } from './gesture/release.js'
import type { KuiParts } from './renderers.js'

const AnimatedEllipse = Animated.createAnimatedComponent(Ellipse)
const AnimatedRect = Animated.createAnimatedComponent(Rect)
const AnimatedGradient = Animated.createAnimatedComponent(LinearGradient)
const AnimatedPattern = Animated.createAnimatedComponent(Pattern)
const FULL = { width: '100%', height: '100%' } as const
const CLIPPED = [StyleSheet.absoluteFill, { overflow: 'hidden' }] as const

const ambientNames = new Set(AMBIENT_PRESET_DESCRIPTORS.map(({ name }) => name))
type MotionTrack = { at: number[]; x: number[]; y: number[]; size: number[] }
type Gradient = { color: string; opacity: number }
type Paint = {
  kind: 'wash' | 'aurora' | 'spotlight' | 'scanline' | 'ring' | 'dots' | 'grid' | 'stars'
  gradients: Gradient[]
  tracks: MotionTrack[]
}
type Glass = {
  kind: 'glass'; tint: string; opacity: number; rim: string; width: number; radius?: ViewStyle['borderRadius']; sheen: number; blur: boolean
}
export type AmbientTrack = Glass | Paint
export type AmbientPoint = { x: number; y: number }

export function hasAmbientMotion(bound: CompiledDeclaration | undefined): boolean {
  return bound?.steps.some(({ effect, support }) => support === 'supported' && ambientNames.has(effect)) ?? false
}

const palettes = new Map<string, readonly [Paint['kind'], string[], number[]]>([
  ['gradient-mesh', ['wash', ['#7c3aed', '#06b6d4', '#f97316'], [0.55, 0.5, 0.45]]],
  ['aurora', ['aurora', ['#34d399', '#60a5fa', '#c084fc'], [0.45, 0.45, 0.4]]],
  ['gradient-rotate-border', ['ring', ['#f472b6', '#60a5fa', '#34d399', '#fbbf24'], [1, 1, 1, 1]]],
  ['gradient-border', ['ring', ['#7c3aed', '#fbbf24'], [1, 1]]],
  ['scanline', ['scanline', ['#ffffff'], [0.35]]],
  ['dot-grid-drift', ['dots', ['#ffffff'], [0.45]]],
  ['line-grid-drift', ['grid', ['#ffffff'], [0.3]]],
  ['starfield', ['stars', ['#ffffff'], [0.75]]],
  ['spotlight-follow', ['spotlight', ['#fde68a'], [0.65]]],
  ['wave-blob', ['wash', ['#22d3ee'], [0.5]]],
])

/** Decode the shared position and size stops once, before the worklet samples them. */
function positionTracks(effect: ResolvedEffect): MotionTrack[] {
  const frames = effect.tracks[0]!.stops.flatMap(({ at, declarations }) => {
    // These catalog tracks are literal backgrounds with one x/y pair per layer.
    const [position, size] = declarations.map(({ values }) => (values[0] as { literal: string }).literal)
    const pairs = position!.split(',').map((pair) => pair.trim().split(' ').map((value) => Number.parseFloat(value)))
    return positions(at).map((at) => ({ at, pairs, size: size === undefined ? 0 : Number.parseFloat(size) }))
  }).sort((a, b) => a.at - b.at)
  return frames[0]!.pairs.map((_, i) => ({
    at: frames.map(({ at }) => at),
    x: frames.map(({ pairs }) => pairs[i]![0]!),
    y: frames.map(({ pairs }) => pairs[i]![1]!),
    size: frames.map(({ size }) => size),
  }))
}

function length(text: string, fallback: number) {
  const parsed = quantity(text, 'length')
  return 'value' in parsed && parsed.value.unit === 'px' ? Math.max(0, parsed.value.value) : fallback
}

function glass(params: ResolvedEffect['params']): Glass {
  let radius: ViewStyle['borderRadius']
  if (params.radius) {
    radius = params.radius.endsWith('%') ? params.radius as `${number}%` : length(params.radius, 16)
  }
  return {
    kind: 'glass', tint: params.tint || '#ffffff', opacity: Number(params.opacity),
    rim: params.rim || 'rgba(255,255,255,0.22)', width: length(params['rim-width']!, 1),
    radius,
    sheen: Number(params.sheen), blur: length(params.blur!, 16) > 0,
  }
}

export function prepareAmbient(effect: ResolvedEffect): AmbientTrack | undefined {
  const { spec: { name }, params } = effect
  if (name === GLASS_PRESET.name) return glass(params)
  const palette = palettes.get(name)
  if (!palette) return undefined
  const [kind, defaults, opacity] = palette
  const authored = [params.from, params.to]
  const gradients = defaults.map((color, index) => ({ color: authored[index] || color, opacity: opacity[index]! }))
  return { kind, gradients, tracks: positionTracks(effect) }
}

export function ambientChannels(track: AmbientTrack): string[] {
  if (track.kind === 'glass') return [...GLASS_DESCRIPTOR.channels]
  return [track.kind === 'ring' ? 'border' : 'background']
}

type Sampler = { samples: KuiController['samples']; step: number }
type Layer = Sampler & { track: MotionTrack; gradient: Gradient }

function phase({ samples, step }: Sampler) {
  'worklet'
  return samples.value[step]?.progress ?? 0
}

function axis(at: number[], values: number[], progress: number) {
  'worklet'
  return interpolate(progress, at, values, Extrapolation.CLAMP)
}

function Wash({ track, gradient, samples, step, wide, point }: Layer & { wide: boolean; point?: AmbientPoint }) {
  const id = useId()
  const animatedProps = useAnimatedProps(() => {
    const progress = phase({ samples, step })
    const r = axis(track.at, track.size, progress) * 0.42 || (wide ? 65 : 42)
    return {
      cx: point ? point.x * 100 : axis(track.at, track.x, progress),
      cy: point ? point.y * 100 : axis(track.at, track.y, progress),
      rx: r, ry: wide ? r * 0.48 : r,
    }
  })
  return (
    <>
      <Defs><RadialGradient id={id}>
        <Stop offset={0} stopColor={gradient.color} stopOpacity={gradient.opacity} />
        <Stop offset={1} stopColor={gradient.color} stopOpacity={0} />
      </RadialGradient></Defs>
      <AnimatedEllipse fill={`url(#${id})`} animatedProps={animatedProps} />
    </>
  )
}

function Scanline({ track, gradient, samples, step }: Layer) {
  const id = useId()
  const animatedProps = useAnimatedProps(() => ({ y: axis(track.at, track.y, phase({ samples, step })) + 35 }))
  return (
    <>
      <Defs><LinearGradient id={id} x2={0} y2="100%">
        <Stop offset={0} stopColor={gradient.color} stopOpacity={0} />
        <Stop offset={0.5} stopColor={gradient.color} stopOpacity={gradient.opacity} />
        <Stop offset={1} stopColor={gradient.color} stopOpacity={0} />
      </LinearGradient></Defs>
      <AnimatedRect fill={`url(#${id})`} width={100} height={30} animatedProps={animatedProps} />
    </>
  )
}

function Ring({ track, gradients, samples, step, radius }: Sampler & { track: MotionTrack; gradients: Gradient[]; radius?: ViewStyle['borderRadius'] }) {
  const id = useId()
  const animatedProps = useAnimatedProps(() => {
    const angle = axis(track.at, track.x, phase({ samples, step })) * Math.PI / 150
    const x = Math.cos(angle) * 50
    const y = Math.sin(angle) * 50
    return { x1: `${50 - x}%`, y1: `${50 - y}%`, x2: `${50 + x}%`, y2: `${50 + y}%` }
  })
  return (
    <Svg {...FULL}>
      <Defs><AnimatedGradient id={id} animatedProps={animatedProps}>
        {gradients.map(({ color }, i) => <Stop key={i} offset={i / (gradients.length - 1)} stopColor={color} />)}
      </AnimatedGradient></Defs>
      <Rect {...FULL} rx={radius ?? 8} fill="none" stroke={`url(#${id})`} strokeWidth={6} />
    </Svg>
  )
}

/** One SVG tile per shared layer, regardless of how large the host becomes. */
function Tile({ track, gradient, samples, step, kind, index }: Layer & { kind: 'grid' | 'dots' | 'stars'; index: number }) {
  const id = useId()
  const dx = track.x.at(-1)!
  const dy = track.y.at(-1)!
  const size = Math.max(dx, dy)
  const animatedProps = useAnimatedProps(() => {
    const progress = phase({ samples, step })
    return { x: axis(track.at, track.x, progress), y: axis(track.at, track.y, progress) }
  })
  return (
    <>
      <Defs><AnimatedPattern id={id} width={size} height={size} patternUnits="userSpaceOnUse" animatedProps={animatedProps}>
        {kind === 'grid'
          ? <Path d={dx === 0 ? `M0 0 H${size}` : `M0 0 V${size}`} stroke={gradient.color} opacity={gradient.opacity} strokeWidth={2} />
          : <Circle cx={size * (0.22 + index * 0.09)} cy={size * (0.34 + index * 0.07)} r={kind === 'stars' ? 1 + index % 3 * 0.4 : 1.5}
              fill={gradient.color} opacity={gradient.opacity} />}
      </AnimatedPattern></Defs>
      <Rect {...FULL} fill={`url(#${id})`} />
    </>
  )
}

function GlassLayer({ track, blur, radius }: Readonly<{ track: Glass; blur: ReactNode; radius?: ViewStyle['borderRadius'] }>) {
  const id = useId()
  const borderRadius = track.radius ?? radius ?? 16
  return (
    <View pointerEvents="none" style={[...CLIPPED, { borderRadius }]}>
      {track.blur && blur}
      <Svg {...FULL} style={StyleSheet.absoluteFill}>
        <Defs><LinearGradient id={id} x2={0} y2="100%">
          <Stop offset={0} stopColor={track.rim} stopOpacity={track.sheen} />
          <Stop offset={0.62} stopColor={track.rim} stopOpacity={0} />
        </LinearGradient></Defs>
        <Rect {...FULL} fill={track.tint} fillOpacity={track.opacity} />
        <Rect {...FULL} fill={`url(#${id})`} />
      </Svg>
      <View style={[StyleSheet.absoluteFill, { borderRadius, borderWidth: track.width, borderColor: track.rim }]} />
    </View>
  )
}

function AmbientLayer({ track, samples, step, point, radius }: Sampler & { track: Paint; point?: AmbientPoint; radius?: ViewStyle['borderRadius'] }) {
  const { kind, gradients, tracks } = track
  const first = { samples, step, track: tracks[0]!, gradient: gradients[0]! }
  if (kind === 'ring') return <Ring {...first} gradients={gradients} radius={radius} />
  if (kind === 'grid' || kind === 'dots' || kind === 'stars') {
    return <Svg {...FULL}>{tracks.map((track, index) => <Tile key={index} {...first} track={track} kind={kind} index={index} />)}</Svg>
  }
  return (
    <Svg {...FULL} viewBox="0 0 100 100" preserveAspectRatio="none">
      {kind === 'scanline' ? <Scanline {...first} /> : gradients.map((gradient, index) => (
        <Wash key={index} samples={samples} step={step} track={tracks[index]!} gradient={gradient}
          wide={kind === 'aurora'} point={kind === 'spotlight' ? point : undefined} />
      ))}
    </Svg>
  )
}

function PaintLayer({ track, samples, step, later, radius, point }: Sampler & {
  track: Paint; later: number[]; radius?: ViewStyle['borderRadius']; point?: AmbientPoint
}) {
  const style = useAnimatedStyle(() => ({
    opacity: later.some((index) => (samples.value[index]?.state ?? 'before') !== 'before') ? 0 : 1,
  }))
  return (
    <Animated.View pointerEvents="none" style={[...CLIPPED, { borderRadius: radius ?? 0 }, style]}>
      <AmbientLayer track={track} samples={samples} step={step} point={point} radius={radius} />
    </Animated.View>
  )
}

export function ambientContent(
  children: ReactNode, bound: CompiledDeclaration | undefined, playhead: Pick<KuiController, 'samples'>,
  { parts, style, inputs }: { parts?: KuiParts; style: StyleProp<ViewStyle>; inputs?: KuiInputs },
) {
  const paints = bound?.steps.flatMap(({ style: { ambient } }, step) => ambient ? [{ ambient, step }] : [])
  if (!paints?.length) return { children }
  const radius = StyleSheet.flatten(style)?.borderRadius
  const point = inputs?.ambientPoint
  const touch = point && Number.isFinite(point.x) && Number.isFinite(point.y) ? { x: clamp01(point.x), y: clamp01(point.y) } : undefined
  return { children: (
    <>
      {paints.map(({ ambient, step }) => ambient.kind === 'glass'
        ? <GlassLayer key={step} track={ambient} blur={parts?.blur} radius={radius} />
        : <PaintLayer key={step} track={ambient} samples={playhead.samples} step={step} radius={radius} point={touch}
            later={paints.filter((paint) => paint.step > step && (paint.ambient.kind === 'ring') === (ambient.kind === 'ring'))
              .map((paint) => paint.step)} />)}
      {children}
    </>
  ) }
}
