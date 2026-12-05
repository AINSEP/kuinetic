import { Fragment, forwardRef, useContext, useLayoutEffect, useMemo, useState } from 'react'
import type { ComponentProps, ComponentRef, ContextType, ForwardedRef, ForwardRefExoticComponent, ReactElement, RefAttributes } from 'react'
import { StyleSheet, View, useWindowDimensions } from 'react-native'
import type { LayoutChangeEvent, TextLayoutEvent, TextProps as NativeTextProps, TextStyle, ViewStyle } from 'react-native'
import Animated from 'react-native-reanimated'
import { staggerOffsetsMs } from '../../shared/stagger.js'
import { bucketByLine } from '../../shared/text/segments.js'
import type { ReducedMotionPolicy } from '../../shared/types.js'
import type { CompiledDeclaration, CompiledStep } from '../compile/types.js'
import { KuiCompiledContext, KuiContext, KuiPlaybackScope, KuiPlayheadContext } from '../context.js'
import { useDevice } from '../device.js'
import { playbackRunId } from '../playhead/index.js'
import type { KuiController } from '../playhead/index.js'
import { curveOf } from '../playhead/sample.js'
import { PlaybackText } from './playback.js'
import type { TextCycle } from './playback.js'
import { useKuiStyle } from '../style.js'
import { CLEAR_INK, Glyphs, Rectangles, paintLayers } from './paint.js'
import type { PaintLine } from './paint.js'
import { NumberText } from './numbers.js'
import { SplitRun, splitRuns } from './split.js'
import type { Run, SplitPolicy } from './split.js'
import { TEXT_STYLE_KEYS, typography } from './typography.js'
import { depthCopies, Marquee, useFontAxes } from './moving.js'
import type { BoundAxis } from './moving.js'

type TextProps = ComponentProps<typeof Animated.Text>
type TextRef = ComponentRef<typeof Animated.Text>

export interface LineLayout {
  text: string
  count: number
}

function lineRuns(lines: PaintLine[]): Run[] {
  return bucketByLine(lines, lines.map(({ y }) => y)).map((row) => ({
    text: row.map((line) => line.text).join('').replace(/\r?\n$/, ''),
    animated: true,
  }))
}

/** Native events from an old paragraph cannot publish line geometry for its replacement. */
function useLines(props: NativeTextProps, text: string, key: string, mode: 'paint' | 'split' | undefined) {
  const [width, setWidth] = useState<number>()
  const revision = JSON.stringify([text, width, key])
  const token = useMemo(() => ({ active: false, measured: false }), [revision, mode])
  const continuous = mode === 'paint'
  const [layout, setLayout] = useState<{ token: typeof token; lines: PaintLine[] }>()
  const lines = layout?.token === token ? layout.lines : undefined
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
    if (!token.active || (token.measured && !continuous)) return
    token.measured = true
    setLayout({ token, lines: event.nativeEvent.lines })
    props.onTextLayout?.(event)
  }
  return { revision, lines, onLayout, onTextLayout: lines && !continuous ? undefined : onTextLayout }
}

type TextHostProps = TextProps & { onLines: (layout: LineLayout | undefined) => void; cycle?: TextCycle }
type TextBindingProps = TextHostProps & { samples: KuiController['samples']; visible: boolean; autoTokens: boolean }

export const TextHost: ForwardRefExoticComponent<TextBindingProps & RefAttributes<TextRef>> = forwardRef<TextRef, TextBindingProps>(({ onLines, cycle, samples, visible, autoTokens, ...props }, ref) => {
  const compiled = useContext(KuiCompiledContext)
  const clock = useContext(KuiPlayheadContext)!
  const { focused } = useContext(KuiContext)
  const { paused: scopePaused } = useContext(KuiPlaybackScope)
  const { reducedMotion } = useDevice()
  const reduced = reducedMotion && compiled?.reducedMotion !== 'shorten'
  const axes = useMemo(() => compiled?.steps.flatMap(({ style: { moving } }, index) =>
    moving?.kind === 'axis' ? [{ index, ...moving }] : []) ?? [], [compiled])
  const render = (animatedProps: TextProps['animatedProps']) => {
    const raw = { ...props, animatedProps }
    const playback = compiled?.steps.find((candidate) => candidate.renderer === 'text-playback')
    if (playback) return <PlaybackText {...raw} hostRef={ref} step={playback} cycle={cycle}
      clock={clock} runId={playbackRunId(clock)} focused={focused} visible={visible} scopePaused={scopePaused} />
    const numberIndex = compiled?.steps.findIndex((candidate) => candidate.renderer === 'numbers') ?? -1
    if (numberIndex >= 0) return <NumberText {...raw} hostRef={ref} index={numberIndex} autoTokens={autoTokens}
      track={compiled!.steps[numberIndex]!.style.numbers!} />
    return textLayout(raw, { compiled, clock, samples, reduced, onLines, hostRef: ref })
  }
  // Removing the binding remounts the native text, clearing Reanimated's last raw axis value.
  return axes.length ? <AxisText axes={axes} samples={samples} props={props} reduced={reduced} render={render} /> : render(props.animatedProps)
})

function AxisText({ axes, samples, props, reduced, render }: Readonly<{
  axes: BoundAxis[]; samples: KuiController['samples']; props: TextProps; reduced: boolean
  render: (animatedProps: TextProps['animatedProps']) => ReactElement
}>) {
  const animated = useFontAxes(axes, samples, props.style, reduced)
  return render([props.animatedProps ?? [], animated as NonNullable<TextProps['animatedProps']>])
}

function textLayout(props: TextProps, { compiled, clock, samples, reduced, onLines, hostRef }: {
  compiled: CompiledDeclaration | undefined; clock: KuiController; samples: KuiController['samples']; reduced: boolean;
  onLines: TextHostProps['onLines']; hostRef: ForwardedRef<TextRef>
}) {
  const step = compiled?.steps.find((candidate) => candidate.renderer === 'split')
  const moving = compiled?.steps.findIndex(({ style }) => style.moving && style.moving.kind !== 'axis') ?? -1
  if (moving >= 0 && !reduced) {
    return <MovingText {...props} hostRef={hostRef} compiled={compiled!} clock={{ ...clock, samples }} index={moving} />
  }
  if (compiled?.steps.some(({ style }) => style.paint)) {
    return <PaintText {...props} hostRef={hostRef} compiled={compiled} split={step} onLines={onLines} />
  }
  if (!step) return <Animated.Text {...props} ref={hostRef} />
  return <SplitText {...props} hostRef={hostRef} step={step} onLines={onLines} policy={compiled!.reducedMotion} />
}

function MovingText({ hostRef, compiled, clock, index, ...props }: Readonly<TextProps & {
  hostRef: ForwardedRef<TextRef>; compiled: CompiledDeclaration; clock: KuiController; index: number
}>) {
  const { fontScale } = useWindowDimensions()
  const type = typography(props as NativeTextProps, fontScale)
  const ink = useKuiStyle(compiled, type.font, clock, { paths: undefined, pan: undefined, surface: 'ink' })
  const text = props.children as string
  const track = compiled.steps[index]!.style.moving!
  const box = paintBox(props.style)
  if (track.kind === 'marquee') {
    return <Marquee key={JSON.stringify([text, type.key])} {...props} {...label(props, text)} hostRef={hostRef}
      box={box} ink={[type.font, ink]} samples={clock.samples} index={index} fraction={track.fraction} />
  }
  return (
    <Animated.View style={box}>
      {depthCopies(text, type.font, props as NativeTextProps)}
      <Animated.Text {...props} {...label(props, text)} ref={hostRef} style={[type.font, ink]} />
    </Animated.View>
  )
}

function PaintText({ hostRef, compiled, split, onLines, ...props }: Readonly<TextHostProps & {
  hostRef: ForwardedRef<TextRef>; compiled: CompiledDeclaration; split: CompiledStep | undefined
}>) {
  const clock = useContext(KuiPlayheadContext)!
  const { reducedMotion } = useDevice()
  const { fontScale } = useWindowDimensions()
  const reduce = reducedMotion && compiled.reducedMotion !== 'shorten' ? compiled.reducedMotion : undefined
  const text = props.children as string
  const type = typography(props as NativeTextProps, fontScale)
  const { backdrop, cover, glyphs } = useMemo(() => paintLayers(compiled.steps.flatMap(({ style }, index) =>
    style.paint ? [{ track: style.paint, index }] : [])), [compiled])
  const { revision, lines, ...events } = useLines(props as NativeTextProps, text, type.key, split ? 'split' : 'paint')
  const runs = useSplitRuns(split, text, lines, onLines)
  const draw = paintGeometry(lines, clock, reduce, type.font.color)
  const redacted = concealRedaction(draw, reduce, cover.length)
  const replaceInk = draw ? glyphs.length > 0 : redacted
  const visibleRuns = redacted ? undefined : runs
  const liveInk = useKuiStyle(replaceInk ? undefined : compiled, type.font, clock, { paths: undefined, pan: undefined, surface: 'ink' })
  const layers = paintViews(draw, { backdrop, cover, glyphs }, type)
  return (
    <Animated.View style={paintBox(props.style)}>
      <View style={paintStyles.paragraph}>
        {layers.backdrop}
        <Animated.Text {...props} key={revision} ref={hostRef} {...events}
          style={[paintStyles.paragraph, type.font, liveInk, replaceInk && CLEAR_INK]} {...label(props, text)}>
          {split && visibleRuns ? <Runs runs={visibleRuns} step={split} type={type} policy={reduce} /> : text}
        </Animated.Text>
        {layers.foreground}
      </View>
    </Animated.View>
  )
}

const paintStyles = StyleSheet.create({ paragraph: { flexGrow: 1, flexShrink: 1 } })

// Conceal ink without hiding the accessible native paragraph.
function concealRedaction(draw: ReturnType<typeof paintGeometry>, reduce: SplitPolicy, covers: number) {
  return !reduce && !draw && covers > 0
}

function paintViews(draw: ReturnType<typeof paintGeometry>, layers: ReturnType<typeof paintLayers>, type: ReturnType<typeof typography>) {
  return {
    backdrop: draw && <Rectangles steps={layers.backdrop} {...draw} />,
    foreground: draw && <>
      <Glyphs steps={layers.glyphs} font={type.font} em={type.em} {...draw} />
      <Rectangles steps={layers.cover} {...draw} />
    </>,
  }
}

function label(props: TextProps, text: string) {
  return { accessible: props.accessible ?? true, accessibilityLabel: props.accessibilityLabel ?? text }
}

function paintGeometry(lines: PaintLine[] | undefined, clock: NonNullable<ContextType<typeof KuiPlayheadContext>>,
  reduce: SplitPolicy, ink: TextStyle['color']) {
  if (reduce || !lines?.length) return
  return { lines, clock, ink: ink ?? '#000' }
}

function paintBox(style: TextProps['style']) {
  const [authored, animated] = style as [ViewStyle | undefined, ViewStyle]
  const box = { ...StyleSheet.flatten(authored) }
  for (const key of TEXT_STYLE_KEYS) delete (box as TextStyle)[key]
  return [box, animated]
}

function useSplitRuns(step: CompiledStep | undefined,
  text: string, lines: PaintLine[] | undefined, onLines: TextHostProps['onLines']) {
  const unit = step?.style.split?.unit
  const runs = useMemo(() => {
    if (!unit) return
    return unit === 'lines' ? lines && lineRuns(lines) : splitRuns(text, unit)
  }, [lines, text, unit])
  useLayoutEffect(() => {
    if (unit === 'lines' && runs) onLines({ text, count: runs.length })
  }, [onLines, runs, text, unit])
  return runs
}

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
  const { revision, lines, ...events } = useLines(props as NativeTextProps, text, type.key, measuring ? 'split' : undefined)
  const runs = useSplitRuns(step, text, lines, onLines)
  const reduced: SplitPolicy = reducedMotion && policy !== 'shorten' ? policy : undefined
  return (
    <Animated.Text {...props} key={measuring ? revision : undefined} ref={hostRef}
      {...label(props, text)}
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
