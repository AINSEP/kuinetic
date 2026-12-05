import { StyleSheet, View } from 'react-native'
import type { ColorValue, TextLayoutEvent, TextStyle } from 'react-native'
import type { ComponentProps } from 'react'
import Animated, { useAnimatedProps, useAnimatedStyle } from 'react-native-reanimated'
import Svg, { Defs, LinearGradient, Stop, Text as SvgText } from 'react-native-svg'
import {
  GRADIENT_SHIMMER_TRACK, GRADIENT_SWEEP_TRACK, HIGHLIGHT_SWEEP_TRACK, REDACTION_REVEAL_TRACK,
  TEXT_OUTLINE_FILL_TRACK, TEXT_PRESET_DESCRIPTORS, UNDERLINE_DRAW_TRACK, gradientSweepVariant,
} from '../../shared/text/tracks.js'
import type { TrackDescriptor, TrackValue } from '../../shared/motion/descriptors.js'
import type { ResolvedEffect } from '../compile/resolve.js'
import type { KuiController } from '../playhead/index.js'
import type { StepSample } from '../playhead/sample.js'
import { hiddenRun } from './split.js'

const PAINT_TRACKS = {
  highlight: HIGHLIGHT_SWEEP_TRACK, underline: UNDERLINE_DRAW_TRACK, redaction: REDACTION_REVEAL_TRACK,
  outline: TEXT_OUTLINE_FILL_TRACK, shimmer: GRADIENT_SHIMMER_TRACK, sweep: GRADIENT_SWEEP_TRACK,
}
const PAINT_PRESETS = new Map(TEXT_PRESET_DESCRIPTORS.map(({ name, track }) => [name, track]))
const PAINT_KINDS = new Map(Object.entries(PAINT_TRACKS).map(([kind, track]) => [track.id, kind as keyof typeof PAINT_TRACKS]))

type RectangleTrack = { kind: 'highlight' | 'underline' | 'redaction'; extent: number; height: number; position: number; color: string }
type OutlineTrack = { kind: 'outline'; fill: string }
type GradientTrack = { kind: 'shimmer' | 'sweep'; from: number; to: number; size: number; fill: boolean; color: string }
type GlyphTrack = OutlineTrack | GradientTrack
export type PaintTrack = RectangleTrack | GlyphTrack
export type PaintLine = TextLayoutEvent['nativeEvent']['lines'][number]

function paintValue(value: TrackValue, params: Record<string, string>) {
  // These tracks store only literals and parameter references.
  const ref = value as Extract<TrackValue, { param: string }>
  return 'literal' in value ? value.literal : params[ref.param] ?? ref.fallback!
}

function endpoints(track: TrackDescriptor, params: Record<string, string>) {
  return track.stops.map(({ declarations }) => parseFloat(paintValue(declarations[0]!.values[0]!, params)) / 100)
}

function rectangleTrack(kind: RectangleTrack['kind'], params: Record<string, string>): RectangleTrack {
  const value = paintValue(PAINT_TRACKS[kind].stops[0]!.declarations[0]!.values[0]!, params)
  return {
    kind, extent: parseFloat(value) / 100,
    height: kind === 'underline' ? parseFloat(value.split(' ')[1]!) : 0,
    position: kind === 'underline' ? parseFloat(params.position!) / 100 : 0,
    color: kind === 'redaction' ? '#111' : params.color!,
  }
}

function glyphTrack(kind: GlyphTrack['kind'], effect: ResolvedEffect): GlyphTrack {
  if (kind === 'outline') {
    return { kind, fill: paintValue(TEXT_OUTLINE_FILL_TRACK.stops[0]!.declarations[0]!.values[0]!, effect.params) }
  }
  const { params } = effect
  const variant = gradientSweepVariant({ params }).params
  const [from, to] = endpoints(PAINT_TRACKS[kind], variant ?? params)
  const softSize = kind === 'shimmer' ? 2.2 : 2.6
  return {
    kind, from: from!, to: to!, fill: variant !== undefined,
    size: variant ? parseFloat(variant['fill-size']!) / 100 : softSize,
    color: params.color ?? 'currentColor',
  }
}

export function preparePaint(effect: ResolvedEffect) {
  const kind = PAINT_KINDS.get(PAINT_PRESETS.get(effect.spec.name)!)
  if (!kind) return
  const paint = kind === 'outline' || kind === 'shimmer' || kind === 'sweep'
    ? glyphTrack(kind, effect) : rectangleTrack(kind, effect.params)
  return { renderer: 'text-paint' as const, style: { channels: [], paint }, channels: [...effect.primitive.channels], problems: [] }
}

export type PaintStep<T = PaintTrack> = { index: number; track: T }
type Clock = Pick<KuiController, 'samples'>
type LayerProps = { lines: PaintLine[]; clock: Clock; ink: ColorValue }

function paintSlot(steps: readonly PaintStep[], samples: readonly StepSample[]) {
  'worklet'
  let current = 0
  for (let i = 1; i < steps.length; i += 1) {
    const sample = samples[steps[i]!.index]
    if (sample && sample.state !== 'before') current = i
  }
  return current
}

function progressAt(samples: readonly StepSample[], index: number) {
  'worklet'
  return samples[index]?.progress ?? 0
}

function RectLine({ line, steps, clock: { samples }, ink }: Readonly<Omit<LayerProps, 'lines'> & {
  line: PaintLine; steps: PaintStep<RectangleTrack>[]
}>) {
  const colors = steps.map(({ track }) => track.color.toLowerCase() === 'currentcolor' ? ink : track.color)
  const { x, y, width, height } = line
  const style = useAnimatedStyle(() => {
    const slot = paintSlot(steps, samples.value)
    const { index, track } = steps[slot]!
    const progress = Math.min(1, Math.max(0, progressAt(samples.value, index)))
    const { kind, position } = track
    const h = track.height || height
    const covered = width * track.extent * progress
    return {
      left: kind === 'redaction' ? covered : 0, top: (height - h) * position,
      width: kind === 'redaction' ? width - covered : covered, height: h,
      backgroundColor: colors[slot], opacity: kind === 'highlight' ? 0.55 : 1,
    }
  })
  return (
    <View style={[styles.clip, { left: x, top: y, width, height }]}>
      <Animated.View testID={steps[0]!.track.kind} style={[styles.paint, style]} />
    </View>
  )
}

const AnimatedGlyph = Animated.createAnimatedComponent(SvgText)
const MovingGradient = Animated.createAnimatedComponent(LinearGradient)

type GlyphProps = Omit<LayerProps, 'lines'> & { line: PaintLine; font: TextStyle; em: number }
type SvgFont = Pick<TextStyle, 'fontFamily' | 'fontStyle' | 'fontWeight' | 'letterSpacing'>

function Glyph({ line, font, em, ink, track, clock, index }: Readonly<GlyphProps & PaintStep<GlyphTrack>>) {
  const { x, y, width, height, ascender, text } = line
  const face: SvgFont = {
    fontFamily: font.fontFamily, fontStyle: font.fontStyle, fontWeight: font.fontWeight, letterSpacing: font.letterSpacing,
  }
  const glyph = { x: 0, y: ascender, fontSize: em, ...face, children: text.replace(/\r?\n$/, '') }
  return (
    <View style={[styles.clip, { left: x, top: y, width, height }]}>
      <Svg width="100%" height="100%" color={ink}>
        {track.kind === 'outline' ? <Outline clock={clock} index={index} track={track} {...glyph} /> : (
          <>
            <Sweep clock={clock} index={index} track={track} ink={ink} width={width} />
            <SvgText {...glyph} fill="url(#kui-ink)" />
          </>
        )}
      </Svg>
    </View>
  )
}

function Outline({ clock: { samples }, index, track, ...glyph }: Readonly<PaintStep<OutlineTrack> & {
  clock: Clock
} & ComponentProps<typeof SvgText>>) {
  const animatedProps = useAnimatedProps(() => ({ fillOpacity: Math.min(1, Math.max(0, progressAt(samples.value, index))) }))
  return <AnimatedGlyph {...glyph} animatedProps={animatedProps} fill={track.fill} stroke="currentColor" strokeWidth={1} />
}

const SHIMMER_STOPS = [[0.4, 1], [0.5, 0.35], [0.6, 1]] as const
// Keep a faint copy of the ink while the soft sweep travels outside the glyphs.
const SWEEP_STOPS = [[0.3, 0.2], [0.5, 0.7], [0.7, 0.2]] as const
const FILL_STOPS = [[0.5, 1], [0.5, 0.2]] as const

function Sweep({ clock: { samples }, index, track, ink, width }: Readonly<PaintStep<GradientTrack> & {
  clock: Clock; ink: ColorValue; width: number
}>) {
  const { from, to, size, color, fill, kind } = track
  const span = width * size
  const tilt = fill ? 0 : span * Math.tan(Math.PI / 18)
  const animatedProps = useAnimatedProps(() => {
    const p = progressAt(samples.value, index)
    const x = (width - span) * (from + (to - from) * p)
    return { x1: x, x2: x + span }
  })
  const softStops = kind === 'shimmer' ? SHIMMER_STOPS : SWEEP_STOPS
  const stops = fill ? FILL_STOPS : softStops
  const pigment = color.toLowerCase() === 'currentcolor' ? ink : color
  return (
    <Defs>
      <MovingGradient id="kui-ink" gradientUnits="userSpaceOnUse" y1={-tilt / 2} y2={tilt / 2} animatedProps={animatedProps}>
        {stops.map(([offset, opacity], i) => <Stop key={i} offset={offset} stopColor={pigment} stopOpacity={opacity} />)}
      </MovingGradient>
    </Defs>
  )
}

function GlyphLayer({ step, steps, lines, clock, ink, font, em }: Readonly<LayerProps & {
  step: PaintStep<GlyphTrack>; steps: PaintStep<GlyphTrack>[]; font: TextStyle; em: number
}>) {
  const { samples } = clock
  const index = step.index
  const style = useAnimatedStyle(() => ({ opacity: Number(steps[paintSlot(steps, samples.value)]!.index === index) }))
  return (
    <Animated.View style={[StyleSheet.absoluteFill, style]}>
      {lines.map((line, i) => <Glyph key={i} line={line} clock={clock} ink={ink} font={font} em={em} {...step} />)}
    </Animated.View>
  )
}

export function paintLayers(steps: readonly PaintStep[]) {
  const backdrop: PaintStep<RectangleTrack>[] = []
  const cover: PaintStep<RectangleTrack>[] = []
  const glyphs: PaintStep<GlyphTrack>[] = []
  for (const step of steps) {
    const { track, index } = step
    if ('extent' in track) {
      const layer = track.kind === 'redaction' ? cover : backdrop
      layer.push({ track, index })
    } else glyphs.push({ track, index })
  }
  return { backdrop, cover, glyphs }
}

export function Rectangles({ steps, lines, clock, ink }: Readonly<LayerProps & { steps: PaintStep<RectangleTrack>[] }>) {
  if (steps.length === 0) return null
  return (
    <View {...hiddenRun} pointerEvents="none" style={StyleSheet.absoluteFill}>
      {lines.map((line, i) => <RectLine key={i} line={line} steps={steps} clock={clock} ink={ink} />)}
    </View>
  )
}

export function Glyphs({ steps, ...props }: Readonly<LayerProps & { steps: PaintStep<GlyphTrack>[]; font: TextStyle; em: number }>) {
  if (steps.length === 0) return null
  return (
    <View {...hiddenRun} pointerEvents="none" style={StyleSheet.absoluteFill}>
      {steps.map((step) => <GlyphLayer key={step.index} step={step} steps={steps} {...props} />)}
    </View>
  )
}

export const CLEAR_INK = { color: 'transparent', textShadowColor: 'transparent', textDecorationColor: 'transparent' } as const
const styles = StyleSheet.create({ paint: { position: 'absolute' }, clip: { position: 'absolute', overflow: 'hidden' } })
