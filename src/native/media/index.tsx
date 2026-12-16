import { Children, useEffect, useId, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { Image as NativeImage, Platform, StyleSheet, View } from 'react-native'
import Animated, { useAnimatedProps } from 'react-native-reanimated'
import Svg, { Defs, G, Image, RNSVGGroup } from 'react-native-svg'
import { BLUR_TRACK_SETS, MEDIA_FILTER_TRACK_SETS } from '../../shared/motion/filters.js'
import { MEDIA_TRACK_PRESETS } from '../../shared/motion/media.js'
import { WIPE_PRESETS } from '../../shared/motion/reveals.js'
import { clamp01 } from '../../shared/scroll/progress.js'
import { DESATURATE_TRACK } from '../../shared/scroll/tracks.js'
import { parseViewBox } from '../../shared/svg/draw.js'
import type { ViewBox } from '../../shared/svg/draw.js'
import { styleTrackOf } from '../compile/styles.js'
import type { ResolvedEffect } from '../compile/resolve.js'
import type { CompiledDeclaration, CompiledStep, StyleTrack } from '../compile/types.js'
import { useDevice } from '../device.js'
import type { Attachment, KuiParts } from '../renderers.js'
import { filterAmount, presetFilter, SvgFilters } from './filters.js'
import { FramingArtwork, framingProblem, prepareFraming } from './framing.js'
import type { FramingInputs, FramingTrack, MediaSource as Source } from './framing.js'
import type { Timeline } from '../../shared/types.js'
import type { KuiController } from '../playhead/index.js'
import { NativeWipe, presetMask, SvgClip } from './masks.js'
import { activePaint } from './sample.js'
import type { MediaPlayback } from './sample.js'
import { prepareVideo, videoContent, videoProblem } from './video.js'
import type { KuiVideoClip } from './video.js'

export interface MediaInputs extends FramingInputs {
  /** SVG coordinates for `parts.media` or the supplied image. The Kui host sizes the viewport. */
  viewBox: string
  image?: Source
  /** Optional pre-blurred rendition of the same image. Crossfades over the sharp source. */
  prepared?: Source
}

const Group = Animated.createAnimatedComponent(RNSVGGroup)
const WIPE_NAMES = new Set([...WIPE_PRESETS, MEDIA_TRACK_PRESETS['wipe-circle'], MEDIA_TRACK_PRESETS['wipe-diagonal'],
  MEDIA_TRACK_PRESETS['curtain-reveal'], MEDIA_TRACK_PRESETS['mask-reveal']].map(({ name }) => name))
const FILTER_TRACKS = new Set([...BLUR_TRACK_SETS, ...MEDIA_FILTER_TRACK_SETS].flatMap(({ tracks }) => tracks.map(({ id }) => id)).concat(DESATURATE_TRACK.id))

export function prepareMedia(effect: ResolvedEffect): { track: StyleTrack; problems: string[] } | undefined {
  const video = prepareVideo(effect)
  if (video) return { track: { channels: [], video }, problems: [] }
  return prepareArtwork(effect)
}

function prepareArtwork(effect: ResolvedEffect): { track: StyleTrack; problems: string[] } | undefined {
  const track = effect.tracks[0]
  if (WIPE_NAMES.has(effect.spec.name)) {
    const unsupported = effect.spec.params['start-size'] !== undefined || effect.spec.params.edges !== undefined
    return { track: { channels: [], mask: presetMask(effect) }, problems: unsupported
      ? [`"${effect.spec.name}": native media masks support rectangular insets and horizontal direction`] : [] }
  }
  if (!track || !FILTER_TRACKS.has(track.id)) return prepareFraming(effect)
  const declaration = (at: 'from' | 'to') => track.stops.find((stop) => stop.at === at)?.declarations.find(({ property }) => property === 'filter')
  const from = declaration('from')?.values ?? []
  const to = declaration('to')?.values ?? []
  const style = styleTrackOf({ ...effect, tracks: [{ ...track, stops: track.stops.map((stop) => ({
    ...stop, declarations: stop.declarations.filter(({ property }) => property !== 'filter'),
  })) }] })
  const problems: string[] = []
  const filter = presetFilter([from, to], effect, problems)
  return { track: { ...style.track, filter }, problems: [...style.problems, ...problems.map((message) => `"${effect.spec.name}": ${message}`)] }
}

export function mediaProblem({ filter, framing, mask, video }: StyleTrack, host: Attachment): string | undefined {
  if (video) return videoProblem(video, host)
  const { kind, media, parts } = host
  if (!filter && !mask && !framing) return
  if (!['view', 'pressable'].includes(kind)) return `no media renderer for the "${kind}" host`
  return framing ? framingProblem(framing, media) : maskArtworkProblem({ filter, mask }, media, parts)
}

export function mediaTimelineProblem(framing: FramingTrack | undefined, timeline: Timeline) {
  if (timeline !== 'time' && framing && ['slats', 'flight', 'boil'].includes(framing.kind)) {
    return `timeline:${timeline} has no native media driver`
  }
}

/** These surfaces have no single SVG destination for a declaration-level mask or filter. */
export function incompatibleFraming(steps: CompiledStep[]) {
  return steps.find(({ style: { framing } }) => framing && framing.kind !== 'pan' && framing.kind !== 'compare')
}

function maskArtworkProblem({ filter, mask }: Pick<StyleTrack, 'filter' | 'mask'>, media: MediaInputs | undefined, parts: KuiParts | undefined) {
  if (!media && mask?.kind === 'rect' && !filter) return
  if (!hasArtwork(media, parts)) {
    return filter ? 'filter channels require a supported SVG surface (inputs.media and an image or parts.media)'
      : 'media masks require a valid inputs.media viewBox and an image or parts.media'
  }
}

function hasArtwork(media: MediaInputs | undefined, parts: KuiParts | undefined) {
  return Boolean(media && parseViewBox(media.viewBox) && (media.image !== undefined || Children.toArray(parts?.media).length > 0))
}

function tracks<Kind extends 'mask' | 'filter'>(bound: CompiledDeclaration, kind: Kind) {
  return bound.steps.flatMap(({ style }, step) => style[kind] ? [{ step, track: style[kind]! }] : [])
}

export interface MediaSurface {
  bound: CompiledDeclaration | undefined
  inputs: MediaInputs | undefined
  samples: MediaPlayback['samples']
  elapsed: KuiController['elapsed']
}

export function mediaSurface(bound: CompiledDeclaration | undefined, inputs: { media?: MediaInputs } | undefined, samples: MediaPlayback['samples'], elapsed: KuiController['elapsed']): MediaSurface {
  return { bound, inputs: inputs?.media, samples, elapsed }
}

type SurfaceProps = Readonly<{ children: ReactNode; bound: CompiledDeclaration; samples: MediaPlayback['samples'] }>

function PreparedImage({ source, playback, ready, onLoad, bounds }: Readonly<{
  source: Source; playback: Parameters<typeof SvgFilters>[0]['playback']; ready: boolean;
  onLoad: () => void; bounds: { x: number; y: number; width: number; height: number }
}>) {
  const animatedProps = useAnimatedProps(() => {
    const { step, track } = activePaint(playback.paints, playback.samples.value)
    const blur = track.ops.find(({ name }) => name === 'blur')
    return { opacity: ready && blur ? clamp01(filterAmount(playback, step, blur) / Math.max(1, ...blur.values)) : 0 }
  }, [playback, ready])
  return <Group animatedProps={animatedProps}><Image {...bounds} href={source} onLoad={onLoad} /></Group>
}

function imageFilters(media: MediaInputs, filters: ReturnType<typeof tracks<'filter'>>) {
  const prepared = media.image !== undefined && media.prepared !== undefined &&
    filters.some(({ track }) => track.ops.some(({ name }) => name === 'blur'))
  const hasFilter = filters.some(({ track }) => track.ops.some(({ name }) => name !== 'blur' || !prepared))
  return { prepared, hasFilter, preparedSource: prepared ? media.prepared : undefined }
}

function ImageFallback({ children, hidden }: Readonly<{ children: ReactNode; hidden: boolean }>) {
  return <View accessibilityElementsHidden={hidden} importantForAccessibility={hidden ? 'no-hide-descendants' : 'auto'}
    pointerEvents={hidden ? 'none' : 'auto'} style={hidden && styles.hidden}>{children}</View>
}

function useImageReady(source: Source | undefined) {
  const [ready, setReady] = useState(false)
  useEffect(() => {
    if (Platform.OS !== 'android' || source === undefined) return
    const uri = NativeImage.resolveAssetSource(source)?.uri
    if (!uri) return
    // The Android SVG image emits onLoad for a fresh decode. A memory-cache hit paints directly.
    let mounted = true
    void NativeImage.queryCache([uri]).then((cache) => {
      if (mounted && cache[uri] === 'memory') setReady(true)
    }, () => {})
    return () => { mounted = false }
  }, [source])
  return { ready, onLoad: () => setReady(true) }
}

function MediaArtwork({ children, bound, samples, media, parts }: SurfaceProps & Readonly<{ media: MediaInputs; parts: KuiParts | undefined }>) {
  const box = useMemo(() => parseViewBox(media.viewBox)!, [media.viewBox])
  const masks = useMemo(() => tracks(bound, 'mask'), [bound])
  const filters = useMemo(() => tracks(bound, 'filter'), [bound])
  const { reducedMotion } = useDevice()
  const playback = { samples, reduced: reducedMotion === true && bound.reducedMotion !== 'shorten' }
  const { image } = media
  const { prepared, hasFilter, preparedSource } = imageFilters(media, filters)
  const sharp = useImageReady(image)
  const blurred = useImageReady(preparedSource)
  const bounds = { x: box.left, y: box.top, width: box.width, height: box.height }
  // SVG Image reports successful decode only. Until then keep the caller's fallback in flow and unmasked.
  return <>
    <ImageFallback hidden={sharp.ready}>{children}</ImageFallback>
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <Svg width="100%" height="100%" viewBox={media.viewBox}>
        <ArtworkEffects {...{ box, masks, filters, playback, prepared, hasFilter }}>
          {parts?.media}
          {image !== undefined && <Image {...bounds} href={image} onLoad={sharp.onLoad} />}
          {preparedSource !== undefined && <PreparedImage bounds={bounds} source={preparedSource} playback={{ ...playback, paints: filters }}
            ready={sharp.ready && blurred.ready} onLoad={blurred.onLoad} />}
        </ArtworkEffects>
      </Svg>
    </View>
  </>
}

function ArtworkEffects({ children, box, masks, filters, playback, prepared, hasFilter }: Readonly<{
  children: ReactNode; box: ViewBox; masks: ReturnType<typeof tracks<'mask'>>; filters: ReturnType<typeof tracks<'filter'>>;
  playback: MediaPlayback; prepared: boolean; hasFilter: boolean
}>) {
  const id = useId()
  if (!masks.length && !hasFilter) return <>{children}</>
  const clipPath = masks.length > 0 ? `url(#${id}-clip)` : undefined
  const filter = hasFilter ? `url(#${id}-filter)` : undefined
  return <>
    <Defs>
      {clipPath && <SvgClip id={`${id}-clip`} box={box} playback={{ ...playback, paints: masks }} />}
      {filter && <SvgFilters id={`${id}-filter`} playback={{ ...playback, paints: filters }} prepared={prepared} />}
    </Defs>
    <G clipPath={clipPath} filter={filter}>{children}</G>
  </>
}

function sourceKey(source: Source | undefined): string {
  return typeof source === 'number' ? `asset:${source}` : source?.uri ?? ''
}

function FramedSurface({ children, bound, samples, media, elapsed }: SurfaceProps & { media: MediaInputs; elapsed: KuiController['elapsed'] }) {
  const { reducedMotion } = useDevice()
  const masks = useMemo(() => tracks(bound, 'mask'), [bound])
  const filters = useMemo(() => tracks(bound, 'filter'), [bound])
  const playback = { samples, reduced: reducedMotion === true && bound.reducedMotion !== 'shorten' }
  return <FramingArtwork {...{ children, media, elapsed }} steps={bound.steps}
    playback={{ samples, reduced: reducedMotion === true }}
    surface={(size, artwork) => <ArtworkEffects box={{ left: 0, top: 0, ...size }} {...{ masks, filters, playback }}
      prepared={false} hasFilter={filters.length > 0}>{artwork}</ArtworkEffects>} />
}

export function mediaInView(bound: CompiledDeclaration | undefined) {
  return bound?.steps.some(({ style }) => style.video?.autoplay === 'in-view')
}

export function mediaContent(children: ReactNode, { bound, inputs, samples, elapsed }: MediaSurface, parts: KuiParts | undefined,
  { clip, active, onscreen, playhead, waits }: { clip?: KuiVideoClip; active: boolean; onscreen: boolean; playhead: KuiController; waits: boolean },
) {
  const video = bound?.steps.find(({ style }) => style.video)?.style.video
  if (video) children = videoContent(children, video, clip, { active, onscreen, playhead, waits })
  if (inputs && bound?.steps.some(({ style }) => style.framing)) {
    return { children: <FramedSurface {...{ children, bound, samples, elapsed }} media={inputs} /> }
  }
  if (inputs && bound?.steps.some(({ style }) => style.mask || style.filter)) {
    const key = JSON.stringify([sourceKey(inputs.image), sourceKey(inputs.prepared)])
    return { children: <MediaArtwork key={key} {...{ children, bound, media: inputs, parts, samples }} /> }
  }
  return { children }
}

function Wipe({ children, bound, samples }: SurfaceProps) {
  const masks = useMemo(() => tracks(bound, 'mask'), [bound])
  const { reducedMotion } = useDevice()
  return <NativeWipe playback={{ samples, paints: masks, reduced: reducedMotion === true && bound.reducedMotion !== 'shorten' }}>{children}</NativeWipe>
}

export function mediaClip(children: ReactNode, { bound, inputs, samples }: MediaSurface) {
  if (!inputs && bound?.steps.some(({ style }) => style.mask)) return { children: <Wipe {...{ children, bound, samples }} /> }
  return { children }
}

const styles = StyleSheet.create({ hidden: { opacity: 0 } })
