import { useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { StyleSheet, View } from 'react-native'
import type { ImageURISource, LayoutRectangle, ViewProps } from 'react-native'
import Animated, { useAnimatedProps, useAnimatedReaction, useAnimatedStyle, useSharedValue } from 'react-native-reanimated'
import type { SharedValue } from 'react-native-reanimated'
import { scheduleOnUI } from 'react-native-worklets'
import Svg, { ClipPath, Defs, G, Image as SvgImage, Polygon, RNSVGGroup } from 'react-native-svg'
import { boilIntervalMs, LINE_BOIL_DESCRIPTOR } from '../../shared/media/boil.js'
import { SLAT_ASSEMBLE_DESCRIPTOR } from '../../shared/media/descriptors.js'
import { IMAGE_FLIGHT_DESCRIPTOR } from '../../shared/media/flight.js'
import { slatAngleDegrees, slatBandClip, slatOrder, slatTravelVector } from '../../shared/media/slats.js'
import type { SlatAxis, SlatFrom } from '../../shared/media/slats.js'
import { BEFORE_AFTER_WIPE_TRACK, KEN_BURNS_OUT_TRACK, KEN_BURNS_TRACK, PARALLAX_FRAME_TRACK, overscanLength } from '../../shared/motion/media.js'
import { clamp01 } from '../../shared/scroll/progress.js'
import { toMilliseconds } from '../../shared/js-params.js'
import type { EffectSpec } from '../../shared/types.js'
import type { ResolvedEffect } from '../compile/resolve.js'
import { quantity, styleTrackOf } from '../compile/styles.js'
import type { CompiledStep, StyleChannelTrack } from '../compile/types.js'
import { useLayoutFrame } from '../layout/measure.js'
import { applyCurve, curveOf } from '../playhead/sample.js'
import type { Curve } from '../playhead/sample.js'
import { flightBox, segment } from './flight.js'
import type { FlightPath } from './flight.js'
import { presetMask, SvgClip } from './masks.js'
import type { MaskTrack } from './masks.js'
import { activePaint, mix, paintSample } from './sample.js'
import type { MediaPlayback, Paint } from './sample.js'

export type MediaSource = ImageURISource | number
export interface FramingInputs {
  /** The second image for before-after-wipe. */
  after?: MediaSource
  /** Prepared drawings in playback order for line-boil. Each shares the same crop. */
  frames?: readonly MediaSource[]
  /** Destination boxes by the authored destination name, in Kui host-local points. */
  destinations?: Readonly<Record<string, LayoutRectangle>>
}

type Pan = { kind: 'pan'; channels: StyleChannelTrack[]; parallax: boolean }
type Slats = { kind: 'slats'; ranks: number[]; angle: number; stagger: number; duration: number; curve: Curve; fold: boolean }
type Flight = { kind: 'flight'; destination: string; lift: string }
type Boil = { kind: 'boil'; interval: number }
type Compare = { kind: 'compare'; mask: MaskTrack }
export type FramingTrack = Pan | Slats | Flight | Boil | Compare

const Group = Animated.createAnimatedComponent(RNSVGGroup)
const PAN = new Set([KEN_BURNS_TRACK, KEN_BURNS_OUT_TRACK, PARALLAX_FRAME_TRACK])
const isSlats = (id: string) => id === SLAT_ASSEMBLE_DESCRIPTOR.id
const slatRanks = ({ slats, from }: Record<string, string>) =>
  Array.from({ length: Number(slats) }, (_, i) => slatOrder(i, Number(slats), from as SlatFrom))
const slatStagger = (params: Record<string, string>) => Math.max(0, toMilliseconds(params.stagger!))

export function framingTiming(id: string, params: Record<string, string>, duration: number, spec: EffectSpec) {
  if (id === LINE_BOIL_DESCRIPTOR.id) return { repeat: 'infinite', ease: 'linear', durationMs: boilIntervalMs(Number(params.fps)) }
  if (isSlats(id)) {
    const durationMs = duration + Math.max(...slatRanks(params)) * slatStagger(params)
    return { durationMs, ease: 'linear', spec: { ...spec, duration: `${durationMs}ms` } }
  }
}

function prepareFramingTrack(effect: ResolvedEffect, problems: string[]): FramingTrack | undefined {
  const { primitive, tracks, params } = effect
  if (PAN.has(tracks[0]!)) {
    const style = styleTrackOf(effect)
    problems.push(...style.problems)
    return { kind: 'pan', channels: style.track.channels, parallax: tracks[0] === PARALLAX_FRAME_TRACK }
  }
  if (tracks[0] === BEFORE_AFTER_WIPE_TRACK) return { kind: 'compare', mask: presetMask(effect) }
  if (isSlats(primitive.id)) return {
    kind: 'slats', angle: slatAngleDegrees(params.angle!, params.axis as SlatAxis), ranks: slatRanks(params),
    duration: effect.durationMs - Math.max(...slatRanks(params)) * slatStagger(params), stagger: slatStagger(params),
    curve: curveOf(effect.spec.easing ?? params.ease, (message) => problems.push(message)), fold: params.fold === 'true',
  }
  if (primitive.id === IMAGE_FLIGHT_DESCRIPTOR.id) {
    const lift = quantity(params.lift!, 'length')
    if ('why' in lift) problems.push(`"${effect.spec.name}": lift ${lift.why}`)
    return { kind: 'flight', destination: params.destination!, lift: params.lift! }
  }
  if (primitive.id === LINE_BOIL_DESCRIPTOR.id) return { kind: 'boil', interval: boilIntervalMs(Number(params.fps)) }
}

export function prepareFraming(effect: ResolvedEffect) {
  const problems: string[] = []
  const framing = prepareFramingTrack(effect, problems)
  if (framing) return { track: { channels: [], framing }, problems }
}

type FramingMedia = FramingInputs & { image?: MediaSource }
type Size = { width: number; height: number }
type Destination = LayoutRectangle | undefined
const destinationOf = (media: FramingMedia, track: Flight): Destination => media.destinations?.[track.destination]

function validBox(box: Destination) {
  return box && [box.x, box.y, box.width, box.height].every(Number.isFinite) && box.width > 0 && box.height > 0
}

function boilProblem(frames: readonly MediaSource[] | undefined) {
  if (!frames?.length) return 'line-boil requires inputs.media.frames'
}

export function framingProblem(track: FramingTrack, media: FramingMedia | undefined) {
  if (track.kind === 'boil') return boilProblem(media?.frames)
  if (media?.image === undefined) return 'media framing requires inputs.media.image'
  if (track.kind === 'compare' && media.after === undefined) return 'before-after-wipe requires inputs.media.after'
  if (track.kind === 'flight' && !validBox(destinationOf(media, track))) return 'image-flight requires a positive measured inputs.media.destinations box'
}

function useSize() {
  const [size, setSize] = useState<Size>()
  const pending = useRef<Size | undefined>(undefined)
  const flush = useLayoutFrame(() => setSize(pending.current))
  const onLayout: NonNullable<ViewProps['onLayout']> = ({ nativeEvent: { layout: { width, height } } }) => {
    pending.current = width > 0 && height > 0 ? { width, height } : undefined
    flush()
  }
  return { size, onLayout }
}

function motionStops({ channels, parallax }: Pan, { width, height }: Size) {
  const read = (name: 'translateX' | 'translateY' | 'scale', extent: number, rest: number) => {
    const channel = channels.find(({ channel }) => channel === name)
    return [0, 1].map((edge) => {
      if (!channel) return rest
      const { value } = channel.stops[edge]!
      return channel.unit === '%' ? Number.parseFloat(overscanLength(`${value}%`, extent)) : value
    })
  }
  const x = read('translateX', width, 0)
  const y = read('translateY', height, 0)
  const zoom = read('scale', 1, 1)
  // Numeric equivalent of overscanScale's 1 + 2 * tan(atan2(abs(distance), extent)).
  const cover = zoom.map((value, i) => Math.max(value, 1 + 2 * Math.abs(x[i]!) / width, 1 + 2 * Math.abs(y[i]!) / height))
  const scale = parallax ? [Math.max(...cover), Math.max(...cover)] : cover
  return { x, y, scale }
}

function PanImage({ source, size, playback, paint }: Readonly<{
  source: MediaSource; size: Size; playback: MediaPlayback; paint: Paint<Pan>
}>) {
  const { step, track } = paint
  const { x, y, scale } = useMemo(() => motionStops(track, size), [track, size])
  const { width, height } = size
  const { samples, reduced } = playback
  const animatedProps = useAnimatedProps(() => {
    if (reduced) return { matrix: [1, 0, 0, 1, 0, 0] }
    const p = clamp01(paintSample(samples.value, step).progress)
    const dx = mix(x[0]!, x[1]!, p)
    const dy = mix(y[0]!, y[1]!, p)
    const s = mix(scale[0]!, scale[1]!, p)
    return { matrix: [s, 0, 0, s, dx + (1 - s) * width / 2, dy + (1 - s) * height / 2] }
  }, [step, x, y, scale, samples, reduced, width, height])
  return <Group animatedProps={animatedProps}><Crop source={source} size={size} /></Group>
}

function Crop({ source, size }: Readonly<{ source: MediaSource; size: Size }>) {
  return <SvgImage {...size} href={source} preserveAspectRatio="xMidYMid slice" />
}

function Slat({ id, source, size, paint, index, playback }: Readonly<{
  id: string; source: MediaSource; size: Size; paint: Paint<Slats>; index: number; playback: MediaPlayback
}>) {
  const { track, step } = paint
  const { angle, curve, duration, stagger, ranks, fold } = track
  const { width, height } = size
  const rank = ranks[index]!
  const total = duration + Math.max(...ranks) * stagger
  const { x, y } = slatTravelVector(angle)
  const sign = index % 2 === 0 ? -1 : 1
  const points = slatBandClip(index, ranks.length, angle, size).slice(8, -1).replaceAll('px', '')
  const { samples, reduced } = playback
  const style = useAnimatedStyle(() => {
    const elapsed = paintSample(samples.value, step).progress * total - rank * stagger
    const normalized = duration > 0 ? clamp01(elapsed / duration) : Number(elapsed >= 0)
    const p = reduced ? 1 : applyCurve(curve, normalized)
    const push = sign * 0.38 * (1 - p)
    return {
      opacity: clamp01(p / 0.12),
      transform: [{ translateX: x * width * push }, { translateY: y * height * push }, ...(fold ? [
        { perspective: 600 }, { rotateX: `${-x * push * 100}deg` }, { rotateY: `${y * push * 100}deg` },
      ] : [])],
    }
  }, [samples, reduced, step, total, rank, stagger, duration, curve, sign, fold, width, height, x, y])
  return <Animated.View style={[StyleSheet.absoluteFill, style]} pointerEvents="none">
    <Svg width="100%" height="100%">
      <Defs><ClipPath id={id}><Polygon points={points} /></ClipPath></Defs>
      <G clipPath={`url(#${id})`}><Crop source={source} size={size} /></G>
    </Svg>
  </Animated.View>
}

function CompareImage({ media, size, playback, paints, surface }: Readonly<{
  media: FramingMedia; size: Size; playback: MediaPlayback; paints: Paint<MaskTrack>[]; surface: FramingProps['surface']
}>) {
  const id = useId()
  return <Svg width="100%" height="100%">
    <Defs><SvgClip id={id} box={{ left: 0, top: 0, ...size }} playback={{ ...playback, paints }} /></Defs>
    {surface(size, <>
      <Crop source={media.image!} size={size} />
      <G clipPath={`url(#${id})`}><Crop source={media.after!} size={size} /></G>
    </>)}
  </Svg>
}

function sourceKey(source: MediaSource) {
  return JSON.stringify(source)
}

function FlightImage({ source, size, target, paint, playback }: Readonly<{
  source: MediaSource; size: Size; target: LayoutRectangle; paint: Paint<Flight>; playback: MediaPlayback
}>) {
  const { width, height } = size
  const { x, y, width: toWidth, height: toHeight } = target
  const { samples, reduced } = playback
  const { step } = paint
  const lift = Number.parseFloat(overscanLength(paint.track.lift, height))
  const from = { x: 0, y: 0, width, height }
  const direct = segment(from, target, lift)
  const path = useSharedValue<FlightPath>({ first: direct, last: direct, at: 0 })
  useLayoutEffect(() => {
    const start = { x: 0, y: 0, width, height }
    const end = { x, y, width: toWidth, height: toHeight }
    scheduleOnUI(() => {
      'worklet'
      const p = clamp01(paintSample(samples.value, step).progress)
      const at = p > 0 && p < 1 ? p : 0
      // The frame and path must be read on the same UI turn as the write.
      const displayed = at > 0 ? flightBox(path.value, at) : start
      path.value = { first: segment(start, displayed, 0), last: segment(displayed, end, lift), at }
    })
  }, [width, height, x, y, toWidth, toHeight, lift, step, path, samples])

  // Keep the successfully decoded node mounted until the requested source actually loads.
  const [loaded, setLoaded] = useState<MediaSource>()
  const key = sourceKey(source)
  const current = useRef(key)
  useLayoutEffect(() => { current.current = key }, [key])
  const layers = loaded !== undefined && sourceKey(loaded) !== key ? [loaded, source] : [source]
  return layers.map((layer) => {
    const id = sourceKey(layer)
    return <FlightLayer key={id} {...{ path, samples, reduced, step }} source={layer}
      ready={loaded !== undefined && sourceKey(loaded) === id}
      onLoad={() => { if (current.current === id) setLoaded(layer) }} />
  })
}

function FlightLayer({ source, ready, onLoad, path, samples, reduced, step }: Readonly<MediaPlayback & {
  source: MediaSource; ready: boolean; onLoad: () => void; path: SharedValue<FlightPath>; step: number
}>) {
  const animatedStyle = useAnimatedStyle(() => {
    const box = flightBox(path.value, reduced ? 1 : clamp01(paintSample(samples.value, step).progress))
    return { left: box.x, top: box.y, width: box.width, height: box.height }
  }, [path, samples, reduced, step])

  return <Animated.Image source={source} resizeMode="cover" fadeDuration={0}
    style={[styles.absolute, animatedStyle, !ready && styles.hidden]} onLoad={onLoad} />
}

type Decode = 'pending' | 'loaded' | 'failed'

function BoilFrame({ source, index, selected, onLoad, onError }: Readonly<{
  source: MediaSource; index: number; selected: SharedValue<number>; onLoad: () => void; onError: () => void
}>) {
  const style = useAnimatedStyle(() => ({ opacity: Number(index === selected.value) }), [index, selected])
  return <Animated.Image source={source} fadeDuration={0} resizeMode="cover" onLoad={onLoad} onError={onError} style={[StyleSheet.absoluteFill, style]} />
}

function BoilImages({ frames, elapsed, paint, reduced }: {
  frames: readonly MediaSource[]; elapsed: SharedValue<number>; paint: Paint<Boil> & { start: number }; reduced: boolean
}) {
  const status = useSharedValue<Decode[]>(frames.map(() => 'pending'))
  const selected = useSharedValue(0)
  const { track: { interval }, start } = paint
  const count = frames.length
  useAnimatedReaction(() => ({
    wanted: reduced ? 0 : Math.floor(Math.max(0, elapsed.value - start) / interval) % count,
    decoded: status.value,
  }), ({ wanted, decoded }) => {
    if (decoded[wanted] === 'loaded') selected.value = wanted
    else if (reduced || decoded[selected.value] !== 'loaded') {
      const first = decoded.indexOf('loaded')
      if (first >= 0) selected.value = first
      else if (decoded[0] === 'failed') selected.value = -1
    }
  })
  const record = (index: number, decode: Decode) => status.modify((previous) => {
    'worklet'
    const next = previous.slice()
    next[index] = decode
    return next
  })
  return frames.map((source, index) => <BoilFrame key={index} {...{ source, index, selected }}
    onLoad={() => record(index, 'loaded')} onError={() => record(index, 'failed')} />)
}

const styles = StyleSheet.create({ absolute: { position: 'absolute' }, clip: { overflow: 'hidden' }, hidden: { opacity: 0 } })

type FramingProps = Readonly<{
  media: FramingMedia; playback: MediaPlayback; elapsed: SharedValue<number>; steps: CompiledStep[]
  surface: (size: Size, children: ReactNode) => ReactNode
}>

type FramingPaintStep = Paint<FramingTrack> & { start: number }
type FramingSurfaceProps = Readonly<Omit<FramingProps, 'steps'> & { size: Size }>

function FramingPaint({ media, size, playback, paint, elapsed, surface }: Readonly<FramingSurfaceProps & { paint: FramingPaintStep }>) {
  const id = useId()
  const { track } = paint
  if (track.kind === 'pan') return <Svg width="100%" height="100%">
    {surface(size, <PanImage source={media.image!} {...{ size, playback }} paint={{ ...paint, track }} />)}
  </Svg>
  if (track.kind === 'compare') return <CompareImage {...{ media, size, playback, surface }} paints={[{ step: paint.step, track: track.mask }]} />
  if (track.kind === 'flight') return <FlightImage source={media.image!} {...{ size, playback }}
    target={destinationOf(media, track)!} paint={{ ...paint, track }} />
  if (track.kind === 'boil') return <BoilImages key={JSON.stringify(media.frames!.map(sourceKey))} frames={media.frames!}
    elapsed={elapsed} paint={{ ...paint, track }} reduced={playback.reduced} />
  return <>{track.ranks.map((_, index) => <Slat key={index} {...{ index, size, playback }}
    id={`${id}-${index}`} source={media.image!} paint={{ ...paint, track }} />)}</>
}

function FramingLayer({ paint, paints, ...props }: Readonly<FramingSurfaceProps & { paint: FramingPaintStep; paints: FramingPaintStep[] }>) {
  const { step, track } = paint
  const { samples } = props.playback
  const style = useAnimatedStyle(() => ({ opacity: Number(activePaint(paints, samples.value).step === step) }), [paints, samples, step])
  return <Animated.View style={[StyleSheet.absoluteFill, track.kind !== 'flight' && styles.clip, style]}>
    <FramingPaint {...props} paint={paint} />
  </Animated.View>
}

export function FramingArtwork({ children, media, playback, steps, elapsed, surface }: Readonly<FramingProps & { children: ReactNode }>) {
  const { size, onLayout } = useSize()
  const paints = useMemo(() => steps.flatMap(({ style, startMs: start }, step) => style.framing ? [{ step, track: style.framing, start }] : []), [steps])
  return <>{children}<View pointerEvents="none" onLayout={onLayout} accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
    style={StyleSheet.absoluteFill}>
    {size && paints.map((paint) => <FramingLayer key={paint.step} {...{ media, size, playback, paint, paints, elapsed, surface }} />)}
  </View></>
}
