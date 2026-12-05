import { Fragment, useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Image, StyleSheet } from 'react-native'
import { useAnimatedReaction } from 'react-native-reanimated'
import type { SharedValue } from 'react-native-reanimated'
import { scheduleOnRN } from 'react-native-worklets'
import { MEDIA_SCRUB_DESCRIPTOR } from '../../shared/scroll/mechanics.js'
import { stickyParams } from '../../shared/scroll/parameters.js'
import { frameIndexAt, frameSrc, srcFrameCount } from '../../shared/scroll/scrub.js'
import type { ResolvedEffect } from '../compile/resolve.js'
import { bindPlayer } from '../media/player.js'
import type { KuiPlayer } from '../media/player.js'
import type { KuiParts } from '../renderers.js'
import type { PinFrame, PinTrack } from './pin.js'

export interface ScrubTrack {
  mode: 'frames' | 'video'
  count: number
  pattern: string
  range: PinTrack
}

export function prepareScrub({ primitive, params, spec }: ResolvedEffect) {
  if (primitive.id !== MEDIA_SCRUB_DESCRIPTOR.id) return undefined
  const offset = params['offset-top']
  const scrub: ScrubTrack = {
    mode: spec.name === 'video-scrub' ? 'video' : 'frames',
    count: srcFrameCount(Number(params.frames)), pattern: params.src!,
    range: { distance: params.distance!, spacer: params.spacer === 'true',
      top: offset === stickyParams['offset-top']!.default ? undefined : offset },
  }
  return { renderer: 'scroll-scrub' as const, style: { channels: [], scrub }, channels: [...primitive.channels], problems: [] }
}

function useScrubProgress(frame: SharedValue<PinFrame>, update: (value: number) => void) {
  useAnimatedReaction(
    () => frame.value.progress,
    (progress, previous) => {
      if (progress !== previous) scheduleOnRN(update, progress)
    },
  )
}

function PlayerScrub({ frame, player }: Readonly<{ frame: SharedValue<PinFrame>; player: KuiPlayer }>) {
  const { duration } = player
  const sink = useMemo<{ seek?: ReturnType<typeof bindPlayer>; duration: number }>(() => ({ duration: 0 }), [player, frame])
  useLayoutEffect(() => {
    const seek = bindPlayer(player, player.duration)
    sink.seek = seek
    return () => {
      sink.seek = undefined
      seek.dispose()
    }
  }, [player, sink])
  const update = useCallback((value: number) => sink.seek?.update(value, sink.duration), [sink])
  useLayoutEffect(() => {
    sink.duration = duration
    update(frame.value.progress)
  }, [duration, frame, sink, update])
  useScrubProgress(frame, update)
  return null
}

function FrameScrub({ frame, parts, track, enabled }: Readonly<{
  frame: SharedValue<PinFrame>; parts: KuiParts | undefined; track: ScrubTrack; enabled: boolean;
}>) {
  const frames = Object.entries(parts ?? {})
  const count = frames.length || track.count
  const [index, setIndex] = useState(0)
  const frameCount = useRef(count)
  const update = useCallback((progress: number) => setIndex(frameIndexAt(progress, frameCount.current)), [])
  useLayoutEffect(() => {
    frameCount.current = count
    update(frame.value.progress)
  }, [count, frame, update])
  useScrubProgress(frame, update)
  const selected = Math.min(enabled ? index : 0, count - 1)
  const part = frames[selected]
  if (part) return <Fragment key={part[0]}>{part[1]}</Fragment>
  if (!track.pattern) return null
  return <Image style={StyleSheet.absoluteFill} source={{ uri: frameSrc(track.pattern, selected, count) }} />
}

export function ScrollScrub({ track, frame, parts, player, enabled }: Readonly<{
  track: ScrubTrack; frame: SharedValue<PinFrame>; parts: KuiParts | undefined; player: KuiPlayer | undefined;
  enabled: boolean;
}>) {
  if (track.mode === 'frames') return <FrameScrub {...{ track, frame, parts, enabled }} />
  return enabled && player ? <PlayerScrub frame={frame} player={player} /> : null
}
