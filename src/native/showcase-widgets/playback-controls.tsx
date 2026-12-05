import { isValidElement, useContext, useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import Animated, { measure, useAnimatedReaction, useAnimatedRef, useAnimatedStyle, useDerivedValue } from 'react-native-reanimated'
import { scheduleOnRN } from 'react-native-worklets'
import { fxToSource } from '../../shared/fx.js'
import { highestReachedIndex, offsetTopPixels } from '../../shared/scroll/navigation.js'
import { SCROLL_STORY_DESCRIPTOR, SLOW_MO_DESCRIPTOR, slowMoLabel, storyStep, storyVideoAction } from '../../shared/showcase/controls.js'
import { PAUSE_SCOPE_DESCRIPTOR, pauseControlState } from '../../shared/transitions/pause.js'
import { SWITCHER_DESCRIPTOR, switcherAttributeChanges, switcherCaption, switcherPressed, switcherReplayDeclaration } from '../../shared/transitions/switcher.js'
import { SUBTREE_CHANNEL } from '../../shared/types.js'
import type { ResolvedEffect } from '../compile/resolve.js'
import type { CompiledDeclaration, CompiledStep } from '../compile/types.js'
import { KuiContext, KuiPlaybackScope, KuiStageReplay } from '../context.js'
import { useDevice } from '../device.js'
import type { KuiDeclarationProps } from '../kui.js'
import { contentVideo, VideoSurface } from '../media/video.js'
import type { KuiVideoClip } from '../media/video.js'
import type { KuiParts } from '../renderers.js'
import { ScrollSourceContext } from '../scroll/bindings.js'
import { pinFrame } from '../scroll/pin.js'

export interface PlaybackControlInputs {
  /** Optional video adapters for scroll-story, indexed by the same key as section:<key> and media:<key>. */
  storyVideos?: Readonly<Record<string, KuiVideoClip>>
  /** For switcher attribute mode, apply the selected value to the app-owned stage. */
  onSwitchValue?: (value: string) => void
}

type StoryTrack = { kind: 'story'; sections: string; top: string; side: string }
type SwitchTrack = { kind: 'switch'; stage: string; print: string; attribute: string }
export type PlaybackControlTrack = StoryTrack | SwitchTrack
  | { kind: 'pause'; paused: boolean }
  | { kind: 'slow'; rate: number; button: boolean }

export function preparePlaybackControl({ primitive, params, spec }: ResolvedEffect) {
  let track: PlaybackControlTrack
  const problems: string[] = []
  switch (primitive.id) {
    case SCROLL_STORY_DESCRIPTOR.id:
      track = { kind: 'story', sections: params.sections || 'section', top: params['offset-top']!, side: params.side! }
      break
    case SLOW_MO_DESCRIPTOR.id:
      track = { kind: 'slow', rate: Number(params.rate), button: params.controls === 'button' }
      break
    case PAUSE_SCOPE_DESCRIPTOR.id:
      track = { kind: 'pause', paused: params.paused === 'true' }
      if (params.pause) problems.push('"pause-scope": native scopes render their own control; pause: selectors are unavailable')
      break
    case SWITCHER_DESCRIPTOR.id:
      track = { kind: 'switch', stage: params.stage || 'stage', print: params.print!, attribute: params.attribute! }
      if (params.reopen === 'true') problems.push('"switcher": native stages swap keyed content without reopening a DOM panel')
      break
    default:
      return undefined
  }
  return { renderer: 'playback-control' as const, style: { channels: [], playbackControl: track },
    channels: primitive.channels.map(channel => channel === SUBTREE_CHANNEL ? `playback:${spec.name}` : channel), problems }
}

function keyedParts(parts: KuiParts, prefix: string) {
  return Object.keys(parts).filter(key => key.startsWith(`${prefix}:`)).map(key => key.slice(prefix.length + 1))
}

export function bindPlaybackControl({ style }: CompiledStep, parts: KuiParts | undefined, diagnostics: string[]) {
  const track = style.playbackControl!
  const availableParts = parts === undefined ? {} : parts
  if (track.kind === 'story' && !keyedParts(availableParts, track.sections).length) {
    diagnostics.push('"scroll-story": requires keyed section:<key> parts')
    return false
  }
  if (track.kind === 'switch' && !keyedParts(availableParts, 'choice').length) {
    diagnostics.push('"switcher": requires keyed choice:<key> parts')
    return false
  }
  return true
}

function Toggle({ label, checked, children, onPress }: Readonly<{
  label: string; checked: boolean; children: string; onPress: () => void
}>) {
  return <Pressable accessibilityRole="togglebutton" accessibilityLabel={label} accessibilityState={{ checked }} onPress={onPress}>
    <Text>{children}</Text>
  </Pressable>
}

function PlaybackScope({ track, children }: Readonly<{
  track: Extract<PlaybackControlTrack, { kind: 'pause' | 'slow' }>; children: ReactNode
}>) {
  const parent = useContext(KuiPlaybackScope)
  const id = useRef(Symbol()).current
  const [override, setOverride] = useState<boolean>()
  const enabled = track.kind === 'pause' ? override ?? track.paused : !track.button || override === true
  const toggle = () => setOverride(!enabled)
  if (track.kind === 'pause') {
    const control = pauseControlState(enabled)
    return <KuiPlaybackScope.Provider value={{ ...parent, id, paused: parent.paused || enabled }}>
      <Toggle label={control.label} checked={control.pressed === 'true'} onPress={toggle}>{control.text}</Toggle>
      {children}
    </KuiPlaybackScope.Provider>
  }
  const label = slowMoLabel(track.rate)
  return <KuiPlaybackScope.Provider value={{ ...parent, id, rate: enabled ? track.rate : parent.rate }}>
    {track.button && <Toggle label={label} checked={enabled} onPress={toggle}>{label}</Toggle>}
    {children}
  </KuiPlaybackScope.Provider>
}

function useStoryPosition(top: string, keys: string[]) {
  const source = useContext(ScrollSourceContext)
  const { reporter } = useContext(KuiContext)
  const { reducedMotion } = useDevice()
  const subject = useAnimatedRef<View>()
  const [tops, setTops] = useState<Record<string, number>>({})
  const [{ height, media }, setSize] = useState({ height: 0, media: 0 })
  const [{ index, visible }, setStep] = useState({ index: 0, visible: false })
  const metrics = source?.metrics
  const ref = source?.ref
  const viewport = source?.pinViewport
  const line = viewport ? offsetTopPixels(top, viewport.width, viewport.height) : 0
  const sectionTops = keys.map(key => Object.hasOwn(tops, key) ? tops[key]! : Infinity)
  const geometry = JSON.stringify([line, sectionTops])
  useEffect(() => {
    if (__DEV__ && !viewport) reporter.warn('"scroll-story": sticky media require a vertical Kui.ScrollView ancestor')
  }, [viewport, reporter])

  const bounds = useDerivedValue(() => {
    if (!viewport || !height || !metrics!.value.y.viewport) return undefined
    const box = measure(subject)
    const scroll = measure(ref!)
    return box && scroll ? { leading: box.pageY - scroll.pageY, size: height } : undefined
  })
  const sticky = useAnimatedStyle(() => {
    const box = bounds.value
    const offset = box && !reducedMotion
      ? pinFrame(metrics!.value.y, box, { distance: Math.max(0, height - media), top: 0, spacer: true }).offset
      : 0
    return { transform: [{ translateY: offset }] }
  })
  const report = (position: number, inView: boolean) =>
    setStep({ index: storyStep(highestReachedIndex(sectionTops, position, line)), visible: inView })
  useAnimatedReaction(() => {
    const box = bounds.value
    if (!box) return { position: -Infinity, inView: false, geometry }
    const y = metrics!.value.y
    return { position: -box.leading, inView: box.leading < y.viewport && box.leading + box.size > 0, geometry }
  }, (next, prev) => {
    // Send only boundary crossings to JS, where the shared section model runs.
    if (!prev || prev.geometry !== next.geometry || prev.inView !== next.inView || sectionTops.some(y => (y <= next.position + line) !== (y <= prev.position + line))) {
      scheduleOnRN(report, next.position, next.inView)
    }
  })
  return { subject, sticky, index, visible, setTops, setSize }
}

const styles = StyleSheet.create({
  story: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  reverse: { flexDirection: 'row-reverse' },
  sections: { flex: 1 },
  media: { width: '45%', aspectRatio: 1.6, overflow: 'hidden' },
  hidden: { opacity: 0 },
  choices: { flexDirection: 'row', gap: 12, flexWrap: 'wrap' },
})

function Story({ track, parts, videos, active }: Readonly<{
  track: StoryTrack; parts: KuiParts; videos?: PlaybackControlInputs['storyVideos']; active: boolean
}>) {
  const keys = keyedParts(parts, track.sections)
  const { subject, sticky, index, visible, setTops, setSize } = useStoryPosition(track.top, keys)
  const held = !active || !visible
  return <View ref={subject} collapsable={false} style={[styles.story, track.side === 'end' && styles.reverse]}
    onLayout={e => { const { height } = e.nativeEvent.layout; setSize(last => ({ ...last, height })) }}>
    <Animated.View style={[styles.media, sticky]} onLayout={e => {
      const { height: media } = e.nativeEvent.layout
      setSize(last => ({ ...last, media }))
    }}>
      {keys.map((key, i) => {
        const current = i === index
        const clip = videos?.[key]
        return <View key={key} style={[StyleSheet.absoluteFill, !current && styles.hidden]}
          pointerEvents={current ? 'auto' : 'none'} accessibilityElementsHidden={!current} importantForAccessibility={current ? 'auto' : 'no-hide-descendants'}>
          {clip && <VideoSurface clip={clip} track={contentVideo} active={storyVideoAction(i, index, held) === 'play-if-autoplay'} />}
          {parts[`media:${key}`]}
        </View>
      })}
    </Animated.View>
    <View style={styles.sections}>
      {keys.map(key => <View key={key} onLayout={e => {
        const { y } = e.nativeEvent.layout
        setTops(last => ({ ...last, [key]: y }))
      }}>{parts[`${track.sections}:${key}`]}</View>)}
    </View>
  </View>
}

function replayStage(stage: ReactNode) {
  if (!isValidElement<KuiDeclarationProps>(stage)) return false
  const { motion, 'data-kui': dataKui, fx } = stage.props
  if (motion) {
    if (!motion.declaration?.parsed.specs.length) return false
    motion.restart()
    return false
  }
  const authored = dataKui ?? fx
  const source = authored === undefined ? null : fxToSource(authored as Parameters<typeof fxToSource>[0])
  return switcherReplayDeclaration(source, false) !== null
}

function Switcher({ track, parts, onValue, children }: Readonly<{
  track: SwitchTrack; parts: KuiParts; onValue?: PlaybackControlInputs['onSwitchValue']; children: ReactNode
}>) {
  const keys = keyedParts(parts, 'choice')
  const [selection, setSelection] = useState<{ key: string; replay: number }>()
  const key = selection && keys.includes(selection.key) ? selection.key : keys[0]!
  const pressed = switcherPressed(keys, key)
  const stageFor = (choice: string) => parts[track.attribute ? track.stage : `${track.stage}:${choice}`]
  const caption = switcherCaption(track.attribute || 'data-kui', key)

  const choose = (next: string) => {
    if (track.attribute) {
      if (!switcherAttributeChanges(key, next)) return
      onValue?.(next)
    } else {
      const replay = replayStage(stageFor(next))
      if (next === key) {
        if (replay) setSelection(last => ({ key: next, replay: (last?.replay ?? 0) + 1 }))
        return
      }
    }
    setSelection({ key: next, replay: 0 })
  }
  return <>
    {children}
    <View style={styles.choices}>{keys.map((choice, i) =>
      <Pressable key={choice} accessibilityRole="button" accessibilityState={{ selected: pressed[i] }} onPress={() => choose(choice)}>
        {parts[`choice:${choice}`]}
      </Pressable>)}</View>
    {Boolean(track.print) && <Text nativeID={track.print}>{caption}</Text>}
    <KuiStageReplay.Provider key={track.attribute ? track.stage : key} value={selection?.replay ?? 0}>
      {stageFor(key)}
    </KuiStageReplay.Provider>
  </>
}

type Runtime = { parts?: KuiParts; inputs?: PlaybackControlInputs; active: boolean }

function withShowcasePlayback(children: ReactNode, track: PlaybackControlTrack | undefined, { parts = {}, inputs, active }: Runtime) {
  if (track?.kind === 'story') return { children: <>{children}<Story track={track} parts={parts} videos={inputs?.storyVideos} active={active} /></> }
  if (track?.kind === 'switch') return { children: <Switcher track={track} parts={parts} onValue={inputs?.onSwitchValue}>{children}</Switcher> }
  return { children }
}

export function playbackControlContent(children: ReactNode, bound: CompiledDeclaration | undefined, runtime: Runtime) {
  const steps = bound?.steps ?? []
  for (const { style } of steps) children = withShowcasePlayback(children, style.playbackControl, runtime).children
  for (const { style: { playbackControl: track } } of steps) {
    if (track?.kind === 'pause' || track?.kind === 'slow') children = <PlaybackScope key={track.kind} track={track}>{children}</PlaybackScope>
  }
  return { children }
}
