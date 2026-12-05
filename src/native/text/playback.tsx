import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { ComponentProps, ComponentRef, ForwardedRef, RefObject } from 'react'
import { StyleSheet } from 'react-native'
import type { StyleProp, TextStyle } from 'react-native'
import Animated, { useAnimatedReaction } from 'react-native-reanimated'
import type { SharedValue } from 'react-native-reanimated'
import { scheduleOnRN } from 'react-native-worklets'
import { seededRandom, staggerRanks } from '../../shared/stagger.js'
import {
  PLAYBACK_PRESET_DESCRIPTORS, SCATTER_MS, SCRAMBLE_CHARSETS, WORD_SWAP_MS,
  naturalTypeDelay, nextWordIndex, scrambleCycleTick, scrambledFrame, scrambleTick, typewriterTick,
} from '../../shared/text/playback.js'
import { segmentGraphemes } from '../../shared/text/segments.js'
import { timeMs } from '../../shared/timing/sequence.js'
import type { ResolvedEffect } from '../compile/resolve.js'
import type { CompiledStep } from '../compile/types.js'
import { deviceAllowsMotion, deviceSnapshot, useDevice } from '../device.js'
import type { KuiController, PlayheadState } from '../playhead/index.js'

const PRIMITIVES = new Set(PLAYBACK_PRESET_DESCRIPTORS.map(({ primitive }) => primitive))
const wordList = (params: Record<string, string>) => params.words!.split('|').map((word) => word.trim()).filter(Boolean)
const segment = (text: string) => segmentGraphemes(text, (granularity) => new globalThis.Intl.Segmenter(undefined, { granularity }))
const milliseconds = (value: string) => Math.max(1, timeMs(value)!)
const SYMBOLS = SCRAMBLE_CHARSETS.symbols!

export function textPlaybackLoops(primitive: string, params: Record<string, string>): boolean {
  return primitive === 'word-cycler'
    ? wordList(params).length > 0
    : primitive === 'typewriter' && (params.loop === 'true' || wordList(params).length > 0)
}

export function prepareTextPlayback(effect: ResolvedEffect) {
  if (!PRIMITIVES.has(effect.primitive.id)) return
  const textPlayback: TextPlaybackTrack = {
    authoredStep: effect.spec.params.step !== undefined,
    authoredDuration: effect.spec.duration !== undefined,
  }
  return { renderer: 'text-playback' as const, style: { channels: [], textPlayback },
    channels: [...effect.primitive.channels], problems: [] }
}

interface Ink { text: string; opacity?: number }
interface Cue { word: number; count: number; scatter?: boolean }

type Program =
  | { kind: 'type'; words: string[][]; times: number[]; cues: Cue[]; duration: number; loop: boolean }
  | { kind: 'scramble'; glyphs: string[]; charset: string; step: number; every: number; duration: number }
  | { kind: 'words'; words: string[]; glyphs: string[][]; ranks: number[][]; counts: number[];
      offsets: number[]; step: number; interval: number; fade: boolean; duration: number }

type InkProgram = Program & { source: string; key: string }

export interface TextPlaybackTrack {
  authoredStep: boolean
  authoredDuration: boolean
  program?: InkProgram
}

function typeProgram(step: CompiledStep, source: string, timing: TextPlaybackTrack): Program {
  const { params } = step
  const list = wordList(params)
  const hasWords = list.length > 0
  const words = (hasWords ? list : [source]).map(segment)
  const totals = words.map(({ length }) => length)
  const loop = step.repeat === 'infinite'
  const stepMs = authoredTypeStep(step, timing, totals[0]!)
  const intervalMs = milliseconds(params.interval!)
  const times = [0]
  const cues: Cue[] = [{ word: 0, count: 0 }]
  let state = { index: 0, deleting: false, wordIndex: 0, rest: 0 }
  let time = 0
  while (totals[0]! > 0) {
    const previous = state
    const oldWord = previous.wordIndex
    const pace = typePace(params.rhythm!, previous, words[oldWord]!, stepMs)
    const tick = typewriterTick({ ...state, rest: 0 }, { totals, hasWords, loop, stepMs, intervalMs })
    state = tick.state
    time += pace + Math.ceil(previous.rest / stepMs) * stepMs
    const erase = previous.deleting && previous.index === totals[oldWord]
    if (erase && params.erase === 'scatter') {
      times.push(time)
      cues.push({ word: oldWord, count: previous.index, scatter: true })
      time += SCATTER_MS
      state = { index: 0, deleting: false, wordIndex: nextWordIndex(oldWord, words.length), rest: 0 }
    }
    times.push(time)
    cues.push({ word: state.wordIndex, count: state.index })
    if (tick.done || (state.index === 0 && state.wordIndex === 0)) break
  }
  return { kind: 'type', words, times, cues, duration: time, loop }
}

function authoredTypeStep(step: CompiledStep, timing: TextPlaybackTrack, count: number) {
  return timing.authoredDuration ? Math.max(1, step.durationMs / Math.max(1, count)) : milliseconds(step.params.step!)
}

function typePace(rhythm: string, state: { index: number; deleting: boolean }, word: string[], step: number) {
  return rhythm === 'natural' && !state.deleting ? naturalTypeDelay(word, state.index, step) : step
}

function scrambleProgram(step: CompiledStep, source: string, timing: TextPlaybackTrack): Program {
  const { params } = step
  const glyphs = segment(source)
  const every = Number(params.revealEvery)
  const ticks = glyphs.length * every
  const span = timing.authoredDuration ? step.durationMs : 700
  const tickMs = timing.authoredStep && !timing.authoredDuration ? timeMs(params.step!)! : span / Math.max(1, ticks)
  const pace = Math.max(1, tickMs)
  return { kind: 'scramble', glyphs, charset: SCRAMBLE_CHARSETS[params.charset!]!, step: pace, every, duration: ticks * pace }
}

function wordProgram(params: Record<string, string>): Program {
  const words = wordList(params)
  const glyphs = words.map(segment)
  const ranks = glyphs.map(({ length }) => staggerRanks(length, params.from as 'start' | 'end' | 'edges' | 'center'))
  const counts = ranks.map((row) => row.reduce((max, rank) => Math.max(max, rank + 1), 0))
  const step = milliseconds(params.step!)
  const interval = milliseconds(params.interval!)
  const fade = params.swap === 'fade'
  const offsets = [0]
  for (const [index, count] of counts.entries()) {
    const swap = wordSwapMs(fade, count, counts[nextWordIndex(index, words.length)]!, step)
    offsets.push(offsets[index]! + (fade ? Math.max(interval, swap) : interval + swap))
  }
  return { kind: 'words', words, glyphs, ranks, counts, step, interval, fade, offsets, duration: offsets.at(-1)! }
}

export function bindTextPlayback(
  step: CompiledStep, text: string | undefined, problems: string[],
): TextPlaybackTrack | undefined {
  if (text === undefined) problems.push('text playback requires string children')
  else if (typeof globalThis.Intl.Segmenter !== 'function') problems.push('text playback requires Intl.Segmenter')
  else if (step.primitive === 'word-cycler' && wordList(step.params).length === 0) problems.push('word-cycler requires words:')
  else {
    const timing = step.style.textPlayback!
    const program = playbackProgram(step, text, timing)
    return { ...timing, program: { ...program, source: text,
      key: JSON.stringify([text, step.effect, step.params, timing, step.durationMs]) } }
  }
}

function playbackProgram(step: CompiledStep, text: string, timing: TextPlaybackTrack): Program {
  if (step.primitive === 'typewriter') return typeProgram(step, text, timing)
  if (step.primitive === 'word-cycler') return wordProgram(step.params)
  return scrambleProgram(step, text, timing)
}

/** Find the last cue at or before the current time, even after a seek or dropped frame. */
function cueAt(times: number[], time: number) {
  let low = 0
  let high = times.length
  while (low + 1 < high) {
    const mid = (low + high) >>> 1
    if (times[mid]! <= time) low = mid
    else high = mid
  }
  return low
}

function wordSwapMs(fade: boolean, outgoing: number, incoming: number, step: number) {
  return fade ? 2 * WORD_SWAP_MS : (outgoing + 1 + incoming) * step
}

type Cycle = { index: number; at: number }
// Before the first cadence tick the first word is fully visible.
const INITIAL_CYCLE: Cycle = { index: -1, at: Infinity }

function wordSwap(program: Extract<Program, { kind: 'words' }>, index: number, age: number): Ink {
  const { words, step, fade, counts, glyphs, ranks } = program
  const next = nextWordIndex(index, words.length)
  if (age <= 0) return { text: words[index]! }
  if (fade) {
    const p = age / WORD_SWAP_MS
    return { text: words[p < 1 ? index : next]!, opacity: Math.min(1, Math.abs(1 - p)) }
  }
  const tick = Math.floor(age / step)
  const outgoing = tick <= counts[index]! + 1
  const previous = outgoing
    ? { index, resolved: counts[index]! + 1 - tick, outgoing, rest: 0 }
    : { index: next, resolved: tick - counts[index]! - 2, outgoing, rest: 0 }
  const state = scrambleCycleTick(previous, counts, step, 0).state
  const order = ranks[state.index]!
  const frameRanks = outgoing && state.index === index ? order.map((rank) => counts[index]! - 1 - rank) : order
  return { text: scrambledFrame(glyphs[state.index]!, state.resolved, SYMBOLS, seededRandom(tick), frameRanks) }
}

function sample(track: InkProgram, time: number, cycle: Cycle | undefined): Ink {
  if (time < 0 || track.duration === 0) return { text: track.source }
  if (track.kind === 'type') {
    const { count, word, scatter } = track.cues[cueAt(track.times, track.loop ? time % track.duration : time)]!
    const glyphs = track.words[word]!
    return { text: scatter ? scrambledFrame(glyphs, 0, SYMBOLS, seededRandom(0)) : glyphs.slice(0, count).join('') }
  }
  if (track.kind === 'scramble') {
    if (time >= track.duration) return { text: track.source }
    const ticks = Math.floor(time / track.step) - 1
    const { resolved } = scrambleTick({ ticks, resolved: Math.floor(ticks / track.every) }, track.every, track.glyphs.length)
    return { text: scrambledFrame(track.glyphs, resolved, track.charset, seededRandom(ticks + 1)) }
  }
  return sampleWords(track, time, cycle)
}

function sampleWords(track: Extract<Program, { kind: 'words' }>, time: number, cycle: Cycle | undefined): Ink {
  if (cycle) {
    const next = nextWordIndex(cycle.index, track.words.length)
    if (cycle.at === Infinity) return { text: track.words[next]! }
    return wordSwap(track, cycle.index, time - cycle.at)
  }
  const hold = track.fade ? 0 : track.interval
  const local = Math.max(0, time - (track.interval - hold)) % track.duration
  const index = cueAt(track.offsets, local)
  return wordSwap(track, index, local - track.offsets[index]! - hold)
}

type TextProps = ComponentProps<typeof Animated.Text>
export type TextCycle = RefObject<(() => void) | undefined>

interface PlaybackInput {
  step: CompiledStep
  cycle?: TextCycle
  clock: KuiController
  runId: SharedValue<number>
  focused: boolean
  visible: boolean
  scopePaused: boolean
}

function useWordCadence(
  track: InkProgram, cycle: TextCycle | undefined, cadence: RefObject<Cycle | undefined>,
  { elapsed, start }: { elapsed: SharedValue<number>; start: number },
) {
  useLayoutEffect(() => {
    if (!cycle || track.kind !== 'words') return
    cadence.current = INITIAL_CYCLE
    cycle.current = () => {
      const current = cadence.current!
      const at = elapsed.value - start
      const index = nextWordIndex(current.index, track.words.length)
      const swapping = current.at !== Infinity &&
        at - current.at < wordSwapMs(track.fade, track.counts[current.index]!, track.counts[index]!, track.step)
      if (!swapping) cadence.current = { index, at }
    }
    return () => { cycle.current = undefined; cadence.current = undefined }
  }, [cycle, elapsed, start, track.key])
}

function usePlaybackInk({ step, cycle, clock, runId, focused, visible, scopePaused }: PlaybackInput): Ink | undefined {
  const track = step.style.textPlayback!.program!
  const { elapsed, state } = clock
  const device = useDevice()
  const enabled = deviceAllowsMotion(device, focused && visible, scopePaused) && !device.reducedMotion
  const start = step.startMs
  const source = track.source
  const current = useRef({ source, held: false, run: 0 })
  const cadence = useRef<Cycle | undefined>(undefined)
  const [ink, setInk] = useState<Ink & { key: string }>()
  // Invalidate queued UI deliveries on a hold, declaration change or unmount.
  const delivery = useMemo(() => ({ live: false }), [enabled, clock, track.key, start, cycle])
  useLayoutEffect(() => {
    if (current.current.source !== source) {
      current.current = { source, held: state.value !== 'idle', run: runId.value }
    }
  }, [source, state, runId])
  const paint = useCallback((time: number, status: PlayheadState, run: number) => {
    const os = deviceSnapshot()
    if (!delivery.live || os.reducedMotion || !deviceAllowsMotion(os, true)) return
    const revision = current.current
    if (status === 'idle' || (time <= 0 && run !== revision.run)) {
      revision.held = false
      if (cadence.current) cadence.current = INITIAL_CYCLE
    }
    revision.run = run
    const frame = revision.held || status === 'idle' ? { text: source } : sample(track, time - start, cadence.current)
    setInk((old) => old?.key === track.key && old.text === frame.text && old.opacity === frame.opacity
      ? old : { ...frame, key: track.key })
  }, [delivery, source, start, track.key])
  useLayoutEffect(() => {
    delivery.live = enabled
    return () => { delivery.live = false }
  }, [delivery, enabled])
  useLayoutEffect(() => {
    if (device.reducedMotion) setInk(undefined)
  }, [device.reducedMotion])
  useWordCadence(track, cycle, cadence, { elapsed, start })
  useAnimatedReaction(
    () => ({ time: elapsed.value, status: state.value, run: runId.value, enabled }),
    (now, before) => {
      if (now.enabled && (!before?.enabled || now.run !== before.run || now.status !== before.status || (now.status === 'running'
        ? Math.floor(now.time / 32) !== Math.floor(before.time / 32)
        : now.time !== before.time))) scheduleOnRN(paint, now.time, now.status, now.run)
    },
  )
  return !device.reducedMotion && ink?.key === track.key ? ink : undefined
}

export function PlaybackText({ hostRef, step, cycle, clock, runId, focused, visible, scopePaused, ...props }: Readonly<TextProps & PlaybackInput & {
  hostRef: ForwardedRef<ComponentRef<typeof Animated.Text>>
}>) {
  const frame = usePlaybackInk({ step, cycle, clock, runId, focused, visible, scopePaused })
  const source = step.style.textPlayback!.program!.source
  const opacity = frame?.opacity ?? 1
  return <Animated.Text {...props} ref={hostRef}
    style={opacity === 1 ? props.style : [props.style, { opacity: opacity * baseOpacity(props.style) }]}
    accessible={props.accessible ?? true} accessibilityLabel={props.accessibilityLabel ?? source}>
    {frame?.text ?? source}
  </Animated.Text>
}

function baseOpacity(style: TextProps['style']): number {
  const authored = StyleSheet.flatten(style as StyleProp<TextStyle>)?.opacity
  return typeof authored === 'number' ? authored : 1
}
