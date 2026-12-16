import { useId, useMemo } from 'react'
import type { ReactNode } from 'react'
import Animated, { interpolateColor, processColor, useAnimatedProps, useDerivedValue } from 'react-native-reanimated'
import Svg, { ClipPath, Defs, G, Path, Rect, RNSVGGroup } from 'react-native-svg'
import type { PathProps } from 'react-native-svg'
import { dashAt } from '../../shared/svg/draw.js'
import type { ViewBox } from '../../shared/svg/draw.js'
import { clamp01 } from '../../shared/scroll/progress.js'
import type { CompiledDeclaration } from '../compile/types.js'
import { useDevice } from '../device.js'
import type { KuiController } from '../playhead/index.js'
import type { KuiParts } from '../renderers.js'
import type { FillPaint, PathPaint, SvgMark, SvgTrack } from './draw.js'
import { CurvedText, MorphPath, ToggleIcon } from './morph.js'
import type { MorphMark } from './morph.js'
import { paintAt } from './sample.js'
import type { Layer, Paint } from './sample.js'
import { MeterArtwork } from './meters.js'
import type { MeterInputs, MeterTrack } from './meters.js'

const AnimatedPath = Animated.createAnimatedComponent(Path)
const AnimatedRect = Animated.createAnimatedComponent(Rect)
const AnimatedGroup = Animated.createAnimatedComponent(RNSVGGroup)

type PathMark = Extract<SvgMark, { kind: 'path' }>
type BarMark = Extract<SvgMark, { kind: 'bar' }>
type LogoMark = Extract<SvgMark, { kind: 'logo' }>

function adaptStroke(props: Record<string, unknown>) {
  'worklet'
  if (typeof props.stroke === 'string') props.stroke = { type: 0, payload: processColor(props.stroke) }
}

function StrokePath({ props, paints, samples, settle }: Layer<PathPaint> & { props: PathProps }) {
  const gradient = paints.find(({ mark }) => mark.kind === 'color')?.mark as Extract<PathPaint, { kind: 'color' }> | undefined
  const dash = paints.find(({ mark }) => mark.kind === 'dash')?.mark as Extract<PathPaint, { kind: 'dash' }> | undefined
  const animatedProps = useAnimatedProps<PathProps>(() => {
    const { mark, progress } = paintAt(paints, samples.value, settle)
    if (mark.kind === 'color') {
      const stroke = interpolateColor(clamp01(progress), [0, 0.5, 1], mark.colors, 'RGB', { gamma: 1 })
      return { stroke, ...(dash && { strokeDasharray: [dash.length, dash.length], strokeDashoffset: 0 }) }
    }
    const { dasharray, dashoffset } = dashAt(mark.length, progress)
    return { strokeDasharray: dasharray > 0 ? [dasharray, dasharray] : undefined, strokeDashoffset: dashoffset,
      ...(gradient && { stroke: gradient.base }) }
  }, [paints, samples, settle, gradient, dash], adaptStroke)
  return <AnimatedPath fill="none" stroke="#176181" {...props} animatedProps={animatedProps} />
}

function FillClip({ box, id, paints, samples, settle }: Layer<FillPaint> & { box: ViewBox; id: string }) {
  const animatedProps = useAnimatedProps(() => {
    const { mark, progress } = paintAt(paints, samples.value, settle)
    const fraction = clamp01(progress)
    const { horizontal } = mark
    return {
      x: box.left, y: box.top + (horizontal ? 0 : box.height * (1 - fraction)),
      width: box.width * (horizontal ? fraction : 1), height: box.height * (horizontal ? 1 : fraction),
    }
  }, [box, paints, samples, settle])
  return <Defs><ClipPath id={id}><AnimatedRect animatedProps={animatedProps} /></ClipPath></Defs>
}

function PaintedPath({ box, paints, samples, settle }: Layer<PathMark> & { box: ViewBox }) {
  const id = useId()
  const { strokes, fills } = useMemo(() => {
    const strokes: Paint<PathPaint>[] = []
    const fills: Paint<FillPaint>[] = []
    for (const { mark: { paint }, step } of paints) {
      if (paint.kind === 'fill') fills.push({ mark: paint, step })
      else strokes.push({ mark: paint, step })
    }
    return { strokes, fills }
  }, [paints])
  const { props } = paints[0]!.mark
  const outline = fills.some(({ mark }) => mark.outline)
  const strokeKinds = strokes[0]?.mark.kind
  const path = strokeKinds ? <StrokePath key={strokeKinds} props={props} paints={strokes} samples={samples} settle={settle} /> : <Path {...props} />
  if (fills.length === 0) return path
  return (
    <>
      <FillClip box={box} id={id} paints={fills} samples={samples} settle={settle} />
      {outline && <Path {...props} fill="none" stroke={props.stroke ?? '#176181'} />}
      <G clipPath={`url(#${id})`}>{path}</G>
    </>
  )
}

function PaintedBar({ paints, samples, settle }: Readonly<Layer<BarMark>>) {
  const animatedProps = useAnimatedProps(() => {
    const { mark: { bar, from }, progress } = paintAt(paints, samples.value, settle)
    const height = Math.max(0, bar.height * (from + (1 - from) * progress))
    return { x: bar.x, y: bar.y + bar.height - height, width: bar.width, height }
  }, [paints, samples, settle])
  return <AnimatedRect fill="#176181" rx={1} animatedProps={animatedProps} />
}

function PaintedLogo({ box, paints, samples, settle, children }: Readonly<Layer<LogoMark> & { box: ViewBox; children: ReactNode }>) {
  const animatedProps = useAnimatedProps(() => {
    const { mark: { poses }, progress } = paintAt(paints, samples.value, settle)
    const [opacity, scale, rotate] = poses[0]!.map((from, i) => from + (poses[1]![i]! - from) * progress)
    const angle = rotate! * Math.PI / 180
    const a = scale! * Math.cos(angle)
    const b = scale! * Math.sin(angle)
    const x = box.left + box.width / 2
    const y = box.top + box.height / 2
    return { opacity: clamp01(opacity!), matrix: [a, b, -b, a, x - a * x + b * y, y - b * x - a * y] }
  }, [box, paints, samples, settle])
  return <AnimatedGroup animatedProps={animatedProps}>{children}</AnimatedGroup>
}

function collectArtwork(bound: CompiledDeclaration) {
  const layers = new Map<string, Paint<SvgMark>[]>()
  // Keep the compiled index when ordering each layer's paints by their scheduled handoff.
  const scheduled = bound.steps.map(({ style: { svg }, startMs }, step) => ({ svg, startMs, step }))
    .sort((a, b) => a.startMs - b.startMs)
  for (const { svg, step } of scheduled) {
    if (!svg) continue
    for (const mark of svg.marks) {
      const key = `${mark.kind}:${mark.key}`
      if (!layers.has(key)) layers.set(key, [])
      layers.get(key)!.push({ mark, step })
    }
  }
  return layers
}

function SvgArtwork({ bound, viewport, parts, playhead, iconOn }: Readonly<{
  bound: CompiledDeclaration; viewport: SvgTrack; parts: KuiParts | undefined; playhead: KuiController; iconOn: boolean
}>) {
  const layers = useMemo(() => collectArtwork(bound), [bound])
  const { reducedMotion } = useDevice()
  const settle = reducedMotion === true && bound.reducedMotion !== 'shorten'
  const { samples } = playhead
  const { box, viewBox } = viewport
  return (
    <Svg width="100%" height="100%" viewBox={viewBox}>
      {[...layers].map(([key, paints]) => {
        const { mark } = paints[0]!
        if (mark.kind === 'path') return <PaintedPath key={key} box={box} paints={paints as Paint<PathMark>[]} samples={samples} settle={settle} />
        if (mark.kind === 'bar') return <PaintedBar key={key} paints={paints as Paint<BarMark>[]} samples={samples} settle={settle} />
        if (mark.kind === 'logo') return <PaintedLogo key={key} box={box} paints={paints as Paint<LogoMark>[]} samples={samples} settle={settle}>{parts![mark.key]}</PaintedLogo>
        if (mark.kind === 'morph') return <MorphPath key={key} paints={paints as Paint<Extract<MorphMark, { kind: 'morph' }>>[]} {...{ samples, settle }} />
        if (mark.kind === 'text-path') return <CurvedText key={key} paints={paints as Paint<Extract<MorphMark, { kind: 'text-path' }>>[]} {...{ box, samples, settle }} />
        const end = mark.click ? Number(iconOn) : 1
        return <ToggleIcon key={key} mark={mark} box={box} samples={samples} step={paints[0]!.step} rest={settle ? end : undefined} />
      })}
    </Svg>
  )
}

function MeterLayer({ paints, samples, settle, state, input }: Readonly<Layer<MeterTrack> & {
  state: KuiController['state']; input?: MeterInputs
}>) {
  const value = clamp01(input?.value ?? 1)
  const fraction = useDerivedValue(() => {
    const { mark, progress } = paintAt(paints, samples.value, settle)
    const from = mark.kind === 'stroke' ? 0 : mark.from
    return value * (from + (1 - from) * clamp01(progress))
  })
  return <MeterArtwork shape={paints[0]!.mark} {...{ fraction, state, input }} committed={input?.value === undefined ? undefined : value} />
}

function SvgMeters({ bound, playhead, input }: Readonly<{
  bound: CompiledDeclaration; playhead: KuiController; input?: MeterInputs
}>) {
  const paints = useMemo(() => collectMeters(bound), [bound])
  const { reducedMotion } = useDevice()
  const settle = reducedMotion === true && bound.reducedMotion !== 'shorten'
  return [...paints].map(([name, group]) =>
    <MeterLayer key={name} paints={group} samples={playhead.samples} state={playhead.state} settle={settle} input={input} />)
}

function collectMeters(bound: CompiledDeclaration) {
  const meters = new Map<string, Paint<MeterTrack>[]>()
  bound.steps.forEach(({ effect, style: { meter } }, step) => {
    if (!meter) return
    if (!meters.has(effect)) meters.set(effect, [])
    meters.get(effect)!.push({ mark: meter, step })
  })
  return meters
}

/** SVG artwork paints inside its existing Kui host and uses that host's playhead. */
export function svgContent(children: ReactNode, bound: CompiledDeclaration | undefined, { parts, playhead, iconOn, meter }: {
  parts: KuiParts | undefined; playhead: KuiController; iconOn: boolean; meter?: MeterInputs
}) {
  const viewport = bound?.steps.find((step) => step.style.svg)?.style.svg
  const hasMeters = bound?.steps.some((step) => step.style.meter)
  if (!viewport && !hasMeters) return { children }
  return { children: <>
    {children}
    {viewport && <SvgArtwork bound={bound!} viewport={viewport} parts={parts} playhead={playhead} iconOn={iconOn} />}
    {hasMeters && <SvgMeters bound={bound!} playhead={playhead} input={meter} />}
  </> }
}
