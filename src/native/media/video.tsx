import { useContext, useEffect, useLayoutEffect, useState, useSyncExternalStore } from 'react'
import type { ReactNode } from 'react'
import { Button, StyleSheet, View } from 'react-native'
import type { ImageSourcePropType } from 'react-native'
import Svg, { Image } from 'react-native-svg'
import { focalPosition, isVideoSource, paintsOverlay } from '../../shared/media/background.js'
import { BACKGROUND_MEDIA_DESCRIPTOR, VIDEO_DESCRIPTOR } from '../../shared/media/descriptors.js'
import type { ResolvedEffect } from '../compile/resolve.js'
import { KuiContext, KuiPlaybackScope } from '../context.js'
import { deviceAllowsMotion, useDevice } from '../device.js'
import { playbackIntent } from '../playhead/index.js'
import type { KuiController } from '../playhead/index.js'
import type { Attachment } from '../renderers.js'
import type { KuiVideoPlayer, KuiVideoStatus } from './player.js'

export interface KuiVideoFrame {
  fit: 'cover' | 'contain'
  /** Horizontal and vertical focal points, in percent. */
  focus: readonly [number, number]
}

export interface KuiVideoClip {
  /** An optional runtime source. A declaration's src wins for backgrounds. */
  uri?: string
  poster?: ImageSourcePropType
  create: (uri: string) => KuiVideoPlayer
  render(player: KuiVideoPlayer, frame: KuiVideoFrame): ReactNode
}

export type VideoTrack = KuiVideoFrame & {
  kind: 'direct' | 'background'
  src: string
  poster: string
  autoplay: string
  rate: number
  loop: boolean
  scrim?: { backgroundColor: string; opacity: number }
}

export const contentVideo: VideoTrack = {
  kind: 'direct', src: '', poster: '', fit: 'contain', focus: [50, 50], autoplay: 'in-view', rate: 1, loop: false,
}

export function prepareVideo({ primitive, params }: ResolvedEffect): VideoTrack | undefined {
  if (primitive.id === VIDEO_DESCRIPTOR.id) return contentVideo
  if (primitive.id !== BACKGROUND_MEDIA_DESCRIPTOR.id) return
  const [x, y] = focalPosition(params.focus!).split(' ').map(parseFloat)
  const overlayOpacity = parseFloat(params['overlay-opacity']!) / 100
  const overlay = params.overlay!
  return {
    kind: 'background', src: params.src!, poster: params.poster!, autoplay: params.autoplay!,
    fit: params.fit === 'contain' ? 'contain' : 'cover', focus: [x!, y!],
    rate: Number(params.rate), loop: params.loop === 'true',
    scrim: paintsOverlay({ overlay, overlayOpacity }) ? { backgroundColor: overlay, opacity: overlayOpacity } : undefined,
  }
}

export function videoProblem(track: VideoTrack, { kind, video }: Attachment) {
  if (kind !== 'view') return `no video renderer for the "${kind}" host`
  if (!video && track.kind === 'direct') return 'requires an inputs.video player adapter'
  if (!video && !track.src) return 'requires a background src or inputs.video'
}

const alignment = { 0: 'Min', 50: 'Mid', 100: 'Max' } as const
export function VideoPoster({ source, frame }: Readonly<{ source: ImageSourcePropType; frame: KuiVideoFrame }>) {
  const [x, y] = frame.focus as readonly [keyof typeof alignment, keyof typeof alignment]
  const crop = frame.fit === 'cover' ? 'slice' : 'meet'
  return <Svg width="100%" height="100%" style={StyleSheet.absoluteFill} pointerEvents="none">
    <Image href={source} width="100%" height="100%" preserveAspectRatio={`x${alignment[x]}Y${alignment[y]} ${crop}`} />
  </Svg>
}

function useVideoPlayer(create: KuiVideoClip['create'], uri: string) {
  const [binding, setBinding] = useState<{ create: typeof create; uri: string; player: KuiVideoPlayer; status: KuiVideoStatus }>()
  useEffect(() => {
    const player = create(uri)
    const publish = (status: KuiVideoStatus) => setBinding({ create, uri, player, status })
    publish('loading')
    let attached = true
    const unsubscribe = player.subscribe(status => { if (attached) publish(status) })
    return () => {
      attached = false
      unsubscribe()
      player.release()
    }
  }, [create, uri])
  return binding?.create === create && binding.uri === uri ? binding : undefined
}

function useVideoPlayback(player: KuiVideoPlayer | undefined, { active, muted, rate, loop, manual }: {
  active: boolean; muted: boolean; rate: number; loop: boolean; manual?: boolean
}) {
  const device = useDevice()
  const { focused } = useContext(KuiContext)
  const { paused: scopePaused } = useContext(KuiPlaybackScope)
  const playing = active && deviceAllowsMotion(device, focused, scopePaused) && (manual || !device.reducedMotion)
  useLayoutEffect(() => { player?.setMuted(muted) }, [player, muted])
  // React cleans up outgoing layout effects before starting incoming ones in the same commit.
  useLayoutEffect(() => {
    if (!playing) return
    player!.play({ rate, loop })
    return () => player!.pause()
  }, [player, playing, rate, loop])
}

function Scrim({ track }: Readonly<{ track: VideoTrack }>) {
  return track.scrim ? <View pointerEvents="none" style={[StyleSheet.absoluteFill, track.scrim]} /> : null
}

function VideoPicture({ clip, track, binding }: Readonly<{
  clip: KuiVideoClip; track: VideoTrack; binding: ReturnType<typeof useVideoPlayer>
}>) {
  const poster = track.poster ? { uri: track.poster } : clip.poster
  return <>
    {poster && <VideoPoster source={poster} frame={track} />}
    {binding && binding.status !== 'error' && <View pointerEvents="none" style={[StyleSheet.absoluteFill, binding.status !== 'ready' && hidden]}>
      {clip.render(binding.player, track)}
    </View>}
    <Scrim track={track} />
  </>
}

export function VideoSurface({ clip, track, active, controls, manual, children }: Readonly<{
  clip: KuiVideoClip; track: VideoTrack; active: boolean; controls?: boolean; manual?: boolean; children?: ReactNode
}>) {
  const binding = useVideoPlayer(clip.create, track.src || clip.uri || '')
  const ready = binding?.status === 'ready'
  const [muted, setMuted] = useState(true)
  useVideoPlayback(binding?.player, { active: active && ready, muted, manual, rate: track.rate, loop: track.loop })
  return <>
    <VideoPicture {...{ clip, track, binding }} />
    {children}
    {controls && active && ready && <Button title={muted ? 'Unmute video' : 'Mute video'} onPress={() => setMuted(value => !value)} />}
  </>
}

function AuthoredVideo({ clip, track, children, active, playhead, waits }: Readonly<{
  clip: KuiVideoClip; track: VideoTrack; children: ReactNode; active: boolean; playhead: KuiController; waits: boolean
}>) {
  const intent = playbackIntent(playhead)
  const started = useSyncExternalStore(intent.subscribe, intent.getSnapshot) !== 0
  return <VideoSurface {...{ clip, track, children }} active={active && (!waits || started)} controls={track.kind === 'direct'} />
}

export function videoContent(children: ReactNode, track: VideoTrack, clip: KuiVideoClip | undefined,
  { active, onscreen, playhead, waits }: { active: boolean; onscreen: boolean; playhead: KuiController; waits: boolean },
) {
  if (!clip) {
    const still = isVideoSource(track.src) ? track.poster : track.src
    return <>{Boolean(still) && <VideoPoster source={{ uri: still }} frame={track} />}<Scrim track={track} />{children}</>
  }
  const playing = active && (track.autoplay === 'always' || (track.autoplay === 'in-view' && onscreen))
  return <AuthoredVideo {...{ clip, track, children, playhead, waits }} active={playing} />
}

const hidden = { opacity: 0 }
