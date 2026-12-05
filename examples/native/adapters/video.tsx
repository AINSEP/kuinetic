import { createVideoPlayer, VideoView } from 'expo-video'
import type { VideoPlayer, VideoPlayerStatus } from 'expo-video'
import type { KuiVideoClip, KuiVideoPlayer, KuiVideoStatus } from 'kuinetic/native'
import { StyleSheet } from 'react-native'

const statusOf = (status: VideoPlayerStatus): KuiVideoStatus => {
  if (status === 'readyToPlay') return 'ready'
  return status === 'error' ? 'error' : 'loading'
}

class ExpoPlayer implements KuiVideoPlayer {
  readonly native: VideoPlayer
  constructor(uri: string) {
    this.native = createVideoPlayer(uri)
  }

  get duration() { return this.native.duration }
  seek(seconds: number) { this.native.currentTime = seconds }
  play({ rate, loop }: Parameters<KuiVideoPlayer['play']>[0]) {
    this.native.playbackRate = rate
    this.native.loop = loop
    this.native.play()
  }
  pause() { this.native.pause() }
  setMuted(muted: boolean) { this.native.muted = muted }
  subscribe(listener: (status: KuiVideoStatus) => void) {
    const subscription = this.native.addListener('statusChange', ({ status }) => listener(statusOf(status)))
    listener(statusOf(this.native.status))
    return () => subscription.remove()
  }
  release() { this.native.release() }
}

export function expoClip(uri: string): KuiVideoClip {
  return {
    uri,
    create: source => new ExpoPlayer(source),
    render: (player, { fit }) => <VideoView player={(player as ExpoPlayer).native} style={StyleSheet.absoluteFill}
      nativeControls={false} contentFit={fit} surfaceType="textureView" />,
  }
}
