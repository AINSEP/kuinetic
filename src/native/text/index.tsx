import { Fragment, forwardRef, useContext, useLayoutEffect, useMemo, useState } from 'react'
import type { ComponentProps, ComponentRef, ForwardedRef, ForwardRefExoticComponent, RefAttributes } from 'react'
import { StyleSheet, useWindowDimensions } from 'react-native'
import type { LayoutChangeEvent, TextLayoutEvent, TextProps as NativeTextProps, TextStyle } from 'react-native'
import Animated from 'react-native-reanimated'
import { staggerOffsetsMs } from '../../shared/stagger.js'
import { bucketByLine } from '../../shared/text/segments.js'
import type { ReducedMotionPolicy } from '../../shared/types.js'
import type { CompiledStep } from '../compile/types.js'
import { KuiCompiledContext, KuiContext, KuiPlayheadContext } from '../context.js'
import { useDevice } from '../device.js'
import { playbackRunId } from '../playhead/index.js'
import { curveOf } from '../playhead/sample.js'
import { PlaybackText } from './playback.js'
import type { TextCycle } from './playback.js'
import { SplitRun, splitRuns } from './split.js'
import type { Run, SplitPolicy } from './split.js'

type TextProps = ComponentProps<typeof Animated.Text>
type TextRef = ComponentRef<typeof Animated.Text>

export interface LineLayout {
  text: string
  count: number
}

// Text styles cross a View attachment, but box styles belong to the host.
const METRICS = [
  'fontFamily', 'fontSize', 'fontStyle', 'fontWeight', 'fontVariant', 'includeFontPadding',
  'letterSpacing', 'lineHeight', 'textAlign', 'textTransform', 'writingDirection',
] as const
const PAINT = [
  'color', 'textDecorationColor', 'textDecorationLine', 'textDecorationStyle',
  'textShadowColor', 'textShadowOffset', 'textShadowRadius',
] as const

function lineRuns(event: TextLayoutEvent): Run[] {
  const { lines } = event.nativeEvent
  return bucketByLine(lines, lines.map(({ y }) => y)).map((row) => ({
    text: row.map((line) => line.text).join('').replace(/\r?\n$/, ''),
    animated: true,
  }))
}

/** Native events from an old paragraph cannot publish line geometry for its replacement. */
function useLines(props: NativeTextProps, text: string, key: string, measuring: boolean) {
  const [width, setWidth] = useState<number>()
  const revision = JSON.stringify([text, width, key])
  const token = useMemo(() => ({ active: false, measured: false }), [revision, measuring])
  const [layout, setLayout] = useState<{ token: typeof token; runs: Run[] }>()
  const lines = layout?.token === token ? layout.runs : undefined
  useLayoutEffect(() => {
    token.active = true
    return () => { token.active = false }
  }, [token])
  const onLayout = (event: LayoutChangeEvent) => {
    if (!token.active) return
    setWidth(event.nativeEvent.layout.width)
    props.onLayout?.(event)
  }
  const onTextLayout = (event: TextLayoutEvent) => {
    if (!token.active || token.measured) return
    token.measured = true
    setLayout({ token, runs: lineRuns(event) })
    props.onTextLayout?.(event)
  }
  return { revision, lines, onLayout, onTextLayout: lines ? undefined : onTextLayout }
}

function typography(props: NativeTextProps, fontScale: number) {
  const { allowFontScaling, maxFontSizeMultiplier, dynamicTypeRamp, numberOfLines, ellipsizeMode,
    textBreakStrategy, lineBreakStrategyIOS, adjustsFontSizeToFit, minimumFontScale } = props
  const scaling = { allowFontScaling, maxFontSizeMultiplier, dynamicTypeRamp }
  const scale = allowFontScaling === false ? 1 : Math.min(fontScale, maxFontSizeMultiplier || Infinity)
  const flat = StyleSheet.flatten(props.style)
  const font = Object.fromEntries([...METRICS, ...PAINT].flatMap((key) => {
    const value = flat?.[key]
    return value === undefined ? [] : [[key, value]]
  })) as TextStyle
  const key = JSON.stringify([scale, scaling, METRICS.map((key) => font[key]), numberOfLines, ellipsizeMode,
    textBreakStrategy, lineBreakStrategyIOS, adjustsFontSizeToFit, minimumFontScale])
  return { key, scaling, font, em: (font.fontSize ?? 14) * scale }
}

type TextHostProps = TextProps & { onLines: (layout: LineLayout | undefined) => void; cycle?: TextCycle }

export const TextHost: ForwardRefExoticComponent<TextHostProps & RefAttributes<TextRef>> = forwardRef<TextRef, TextHostProps>(({ onLines, cycle, ...props }, ref) => {
  const compiled = useContext(KuiCompiledContext)
  const clock = useContext(KuiPlayheadContext)!
  const { focused } = useContext(KuiContext)
  const playback = compiled?.steps.find((candidate) => candidate.renderer === 'text-playback')
  if (playback) return <PlaybackText {...props} hostRef={ref} step={playback} cycle={cycle}
    clock={clock} runId={playbackRunId(clock)} focused={focused} />
  const step = compiled?.steps.find((candidate) => candidate.renderer === 'split')
  if (!step) return <Animated.Text {...props} ref={ref} />
  return <SplitText {...props} hostRef={ref} step={step} onLines={onLines} policy={compiled!.reducedMotion} />
})

function SplitText({ hostRef, step, onLines, policy, ...props }: Readonly<TextProps & {
  hostRef: ForwardedRef<TextRef>
  step: CompiledStep
  onLines: (layout: LineLayout | undefined) => void
  policy: ReducedMotionPolicy
}>) {
  const split = step.style.split!
  const { reducedMotion } = useDevice()
  const { fontScale } = useWindowDimensions()
  const text = props.children as string
  const type = typography(props as NativeTextProps, fontScale)
  const measuring = split.unit === 'lines'
  const { revision, lines, ...events } = useLines(props as NativeTextProps, text, type.key, measuring)
  useLayoutEffect(() => {
    if (lines) onLines({ text, count: lines.length })
  }, [lines, onLines, text])
  const runs = useMemo(() => split.unit === 'lines' ? lines : splitRuns(text, split.unit), [lines, text, split.unit])
  const reduced: SplitPolicy = reducedMotion && policy !== 'shorten' ? policy : undefined
  return (
    <Animated.Text {...props} key={measuring ? revision : undefined} ref={hostRef}
      accessible={props.accessible ?? true} accessibilityLabel={props.accessibilityLabel ?? text}
      {...(measuring && events)}>
      {runs ? <Runs runs={runs} step={step} type={type} policy={reduced} /> : text}
    </Animated.Text>
  )
}

function Runs({ runs, step, type, policy }: Readonly<{
  runs: Run[]
  step: CompiledStep
  type: ReturnType<typeof typography>
  policy: SplitPolicy
}>) {
  const split = step.style.split!
  const clock = useContext(KuiPlayheadContext)!
  const count = runs.filter(({ animated }) => animated).length
  const offsets = useMemo(() => staggerOffsetsMs(
    Array.from({ length: count }, (_, index) => index), { cascade: split.staggerMs },
  ), [count, split.staggerMs])
  const plan = useMemo(() => ({
    live: true, startMs: step.startMs, endMs: step.endMs,
    // The wave's midpoint is a turnaround, with the web easing applied on each half.
    shape: { durationMs: split.variant === 'wave' ? split.durationMs / 2 : split.durationMs,
      count: step.endMs === null ? Infinity : 1, yoyo: step.endMs === null },
    curve: curveOf(step.ease, () => undefined), path: false,
  }), [split, step.startMs, step.endMs, step.ease])
  const { em, font, scaling } = type
  let index = 0
  return runs.map((run, key) => (
    <Fragment key={key}>
      {split.unit === 'lines' && key > 0 && '\n'}
      {run.animated ? <SplitRun clock={clock} count={count} em={em} font={font}
        index={index} offset={offsets[index++]!} policy={policy}
        scaling={scaling} split={split} step={plan} text={run.text} /> : run.text}
    </Fragment>
  ))
}
