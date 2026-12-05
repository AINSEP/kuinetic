import { useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { ComponentProps, ComponentRef, ForwardedRef } from 'react'
import { StyleSheet, Text, View, useWindowDimensions } from 'react-native'
import type { TextProps as NativeTextProps } from 'react-native'
import Animated, { useAnimatedReaction, useAnimatedStyle } from 'react-native-reanimated'
import { scheduleOnRN } from 'react-native-worklets'
import { COUNT_DESCRIPTOR, NUMBER_TOKENS_DESCRIPTOR, ODOMETER_DESCRIPTOR } from '../../shared/numbers/descriptors.js'
import { formatCount, groupDigits, odometerTokens, paddedDigits } from '../../shared/numbers/format.js'
import type { CountFormatOptions, NumberFormatterFactory } from '../../shared/numbers/format.js'
import { reconcileTokens, tweenValue } from '../../shared/numbers/playback.js'
import type { ResolvedEffect } from '../compile/resolve.js'
import { KuiContext, KuiPlayheadContext } from '../context.js'
import { cadenceState } from '../playhead/index.js'
import type { KuiController } from '../playhead/index.js'
import { hiddenRun } from './split.js'
import { typography } from './typography.js'

interface Range {
  from: number
  to: number
  defaultEase: boolean
}

type Counter = Range & ({ kind: 'count'; options: CountFormatOptions } | { kind: 'roll' })
export type NumberTrack = Counter | { kind: 'tokens'; defaultEase?: never }

function numberTrack({ primitive, params, spec }: ResolvedEffect): NumberTrack | undefined {
  if (primitive.id === NUMBER_TOKENS_DESCRIPTOR.id) return { kind: 'tokens' }
  if (primitive.id !== ODOMETER_DESCRIPTOR.id && primitive.id !== COUNT_DESCRIPTOR.id) return
  const from = Number(params.from)
  const to = Number(params.to)
  const range = { from, to, defaultEase: spec.easing === undefined }
  if (primitive.id === ODOMETER_DESCRIPTOR.id) return { kind: 'roll', ...range }
  return { kind: 'count', ...range, options: {
    format: params.format as CountFormatOptions['format'], decimals: Number(params.decimals), currency: params.currency!,
  } }
}

export function prepareNumbers(effect: ResolvedEffect) {
  const numbers = numberTrack(effect)
  if (!numbers) return
  const problem = effect.spec.params.attribute && 'parameter "attribute" is browser-only'
  if (problem) return { renderer: null, style: { channels: [] }, channels: [], problems: [`"${effect.spec.name}": ${problem}`] }
  return { renderer: 'numbers' as const, style: { channels: [], numbers }, channels: [...effect.primitive.channels], problems: [] }
}

export function numbersProblem(track: NumberTrack | undefined, text: string | undefined): string | undefined {
  if (track?.kind === 'tokens' && text === undefined) return 'number-formatting requires string children'
  if (track?.kind === 'roll' && ![track.from, track.to].every((value) => Number.isSafeInteger(Math.round(value)))) {
    return 'odometer endpoints need safe rounded integers'
  }
}

type TextProps = ComponentProps<typeof Animated.Text>
type NumberProps = TextProps & { hostRef: ForwardedRef<ComponentRef<typeof Animated.Text>>; index: number }
type ClockProps = NumberProps & { clock: KuiController }

function labelProps(props: TextProps, text: string) {
  return { accessible: props.accessible ?? true, accessibilityLabel: props.accessibilityLabel ?? text }
}

export function NumberText({ track, autoTokens, ...props }: Readonly<NumberProps & { track: NumberTrack; autoTokens: boolean }>) {
  const clock = useContext(KuiPlayheadContext)!
  if (track.kind === 'tokens') return <FormattedText {...props} clock={clock} autoTokens={autoTokens} />
  return <CounterText {...props} clock={clock} track={track} />
}

function CounterText({ track, index, clock, ...props }: Readonly<ClockProps & { track: Counter }>) {
  const value = useNumberValue(track, clock, index)
  if (track.kind === 'roll') return <Odometer {...props} value={value} target={track.to} />
  return <CountLabel {...props} value={value} target={track.to} options={track.options} />
}

function numberAt(progress: number, { from, to }: Range) {
  if (progress === 0) return from
  if (progress === 1) return to
  return tweenValue(progress, from, to)
}

/** A replacement starts at the last committed pose of an interrupted run. The playhead owns completion. */
function useNumberValue(track: Counter, clock: KuiController, index: number) {
  const committed = useRef<{ clock: KuiController; value: number }>(undefined)
  const run = useMemo(() => {
    const previous = committed.current
    const state = previous && cadenceState(previous.clock)
    const from = state === 'running' || state === 'paused' ? previous!.value : track.from
    return { ...track, from, active: false }
  }, [track])
  const [pose, setPose] = useState<{ run: typeof run; value: number }>()
  const value = pose?.run === run ? pose.value : run.from
  useLayoutEffect(() => {
    run.active = true
    return () => { run.active = false }
  }, [run])
  useLayoutEffect(() => { committed.current = { clock, value } }, [clock, value])

  const show = useCallback((progress: number) => {
    if (!run.active) return
    const phase = run.kind === 'roll' ? Math.min(1, Math.max(0, progress)) : progress
    setPose({ run, value: numberAt(phase, run) })
  }, [run])
  const { samples } = clock
  useAnimatedReaction(
    () => samples.value[index]?.progress ?? null,
    (progress, previous) => {
      if (progress !== null && progress !== previous) scheduleOnRN(show, progress)
    },
  )
  return value
}

function countFormatter(options: CountFormatOptions, locale: string | undefined) {
  let formatter: ReturnType<NumberFormatterFactory> | undefined
  const factory: NumberFormatterFactory = (spec) => formatter ??= new globalThis.Intl.NumberFormat(locale, spec)
  const format = (value: number) => formatCount(value, options, factory)
  try {
    format(0)
    return format
  } catch {
    return undefined
  }
}

type LabelProps = Omit<NumberProps, 'index'> & { value: number; target: number }

function CountLabel({ hostRef, value, target, options, ...props }: Readonly<LabelProps & { options: CountFormatOptions }>) {
  const { locale, reporter } = useContext(KuiContext)
  const format = useMemo(() => countFormatter(options, locale), [options, locale])
  useEffect(() => {
    if (__DEV__ && !format) reporter.warn('Kui.Text could not format the count with the supplied locale and currency')
  }, [format, reporter])
  if (!format) return <Animated.Text {...props} ref={hostRef} />
  return <Animated.Text {...props} {...labelProps(props, format(target))} ref={hostRef}>{format(value)}</Animated.Text>
}

function grouped(value: number) {
  return groupDigits(paddedDigits(value, 1))
}

function signedGrouped(value: number) {
  const magnitude = Math.round(Math.abs(value))
  return `${value < 0 && magnitude > 0 ? '-' : ''}${grouped(magnitude)}`
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', direction: 'ltr' },
  window: { overflow: 'hidden' },
  digit: { fontVariant: ['tabular-nums'], textAlign: 'center' },
})

function Odometer({ hostRef, value, target, ...props }: Readonly<LabelProps>) {
  const { fontScale } = useWindowDimensions()
  const { font, scaling, scale } = typography(props as NativeTextProps, fontScale)
  const height = Math.max(1, Math.ceil((font.lineHeight ?? (font.fontSize ?? 14) * 1.25) * scale))
  const magnitude = Math.abs(value)
  const lower = Math.floor(magnitude)
  const digits = String(lower)
  const next = String(lower + 1)
  const fraction = magnitude - lower
  const tokens = odometerTokens(grouped(fraction > 0 ? lower + 1 : lower))
  tokens.reverse()
  let place = 0
  const columns = tokens.map(({ char, digit }) => {
    if (!digit) return <Text {...scaling} key={`separator:${place}`} style={font}>{char}</Text>
    const above = next.at(-++place)!
    const below = digits.at(-place) ?? '\u00a0'
    const offset = below === above ? 0 : -fraction * height
    return (
      <View key={place} style={[styles.window, { height }]}>
        <View style={{ transform: [{ translateY: offset }] }}>
          <Text {...scaling} style={[font, styles.digit, { minHeight: height }]}>{below}</Text>
          <Text {...scaling} style={[font, styles.digit, { minHeight: height }]}>{above}</Text>
        </View>
      </View>
    )
  })
  columns.reverse()
  return (
    <Animated.Text {...props} {...labelProps(props, signedGrouped(target))} ref={hostRef}>
      <View {...hiddenRun} style={styles.row}>
        {value < 0 && <Text {...scaling} style={font}>-</Text>}
        {columns}
      </View>
    </Animated.Text>
  )
}

interface Token {
  char: string
  key: number
  entering: boolean
}

function nextTokens(value: string, previous: Token[], nextKey: number, entering: boolean) {
  const tokens = reconcileTokens(value, previous, (token) => token.char).map(({ char, survivor }) =>
    survivor ? { ...survivor, entering: false } : { char, key: nextKey++, entering })
  return { value, tokens, nextKey }
}

function FormattedText({ hostRef, clock, index, autoTokens, ...props }: Readonly<ClockProps & { autoTokens: boolean }>) {
  const value = props.children as string
  const [model, setModel] = useState(() => nextTokens(value, [], 0, false))
  if (model.value !== value) setModel(nextTokens(value, model.tokens, model.nextKey, true))
  const last = useRef(value)
  useEffect(() => {
    if (last.current === value) return
    last.current = value
    if (autoTokens) clock.restart()
  }, [autoTokens, clock, value])
  return (
    <Animated.Text {...props} {...labelProps(props, value)} ref={hostRef}>
      {model.tokens.map(({ char, key, entering }) => (
        <NumberToken char={char} key={key} entering={entering} index={index} samples={clock.samples} />
      ))}
    </Animated.Text>
  )
}

function NumberToken({ char, entering, index, samples }: Readonly<Omit<Token, 'key'> & {
  index: number; samples: KuiController['samples']
}>) {
  const ink = useAnimatedStyle(() => ({ opacity: entering ? samples.value[index]?.progress ?? 0 : 1 }))
  return <Animated.Text {...hiddenRun} style={ink}>{char}</Animated.Text>
}
