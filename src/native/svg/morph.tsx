import { useId, useState } from 'react'
import { processColor as nativeColor } from 'react-native'
import type { ViewProps } from 'react-native'
import Animated, { interpolateColor, processColor, useAnimatedProps } from 'react-native-reanimated'
import { Defs, G, Line, Path, Text, TextPath } from 'react-native-svg'
import type { PathProps, TextPathProps } from 'react-native-svg'
import { normaliseSubpaths, parsePath, sampleMorph } from '../../shared/path/morph.js'
import { clamp01 } from '../../shared/scroll/progress.js'
import { ICON_TOGGLE_PRESET_DESCRIPTORS, iconPose, iconSemantics } from '../../shared/svg/icons.js'
import type { IconKind } from '../../shared/svg/icons.js'
import { loopColorFrames, loopPosition, PATH_MORPH_PRESET_DESCRIPTORS } from '../../shared/svg/morph.js'
import { MAX_CURVED_TEXT, parseOffsetRange, startOffsetAt, TEXT_PATH_PRESET_DESCRIPTORS } from '../../shared/svg/text-path.js'
import type { OffsetRange } from '../../shared/svg/text-path.js'
import type { ViewBox } from '../../shared/svg/draw.js'
import type { ActivationSpec } from '../../shared/activation.js'
import type { Edge } from '../activation.js'
import type { CompiledDeclaration, CompiledStep } from '../compile/types.js'
import type { KuiDeclaration } from '../context.js'
import type { KuiController, StepSample } from '../playhead/index.js'
import { preparePathGeometry } from '../path/geometry.js'
import { applyCurve, curveOf } from '../playhead/sample.js'
import type { Curve } from '../playhead/sample.js'
import type { SvgInputs } from './draw.js'
import { paintAt } from './sample.js'
import type { Layer } from './sample.js'

const AnimatedPath = Animated.createAnimatedComponent(Path)
const AnimatedTextPath = Animated.createAnimatedComponent(TextPath)
const AnimatedLine = Animated.createAnimatedComponent(Line)
const icons = new Map(Object.entries(ICON_TOGGLE_PRESET_DESCRIPTORS).map(([kind, preset]) => [preset.name, kind as IconKind]))
export const morphPresets = new Set([
  ...PATH_MORPH_PRESET_DESCRIPTORS.map(({ name }) => name), ...TEXT_PATH_PRESET_DESCRIPTORS.map(({ name }) => name), ...icons.keys(),
])

const MAX_SHAPES = 8
const MAX_SEGMENTS = 256

export function svgLoopLegs(primitive: string, params: Record<string, string>): number {
  if (params.loop !== 'true') return 0
  if (primitive === 'path-morph') return Math.min(MAX_SHAPES, params.to!.split('|').length + 1)
  return 1
}

type MorphPair = ReturnType<typeof normaliseSubpaths>
type MorphPlan = { pairs: MorphPair[]; colors: string[]; curve?: Curve }
type IconPoint = readonly [number, number]
type IconBar = readonly [number, number, number, number, number]
export type IconMark = { kind: 'icon'; key: string; icon: IconKind; click: boolean; dots: boolean }
export type MorphMark =
  | { kind: 'morph'; key: string; props: PathProps; plan?: MorphPlan }
  | { kind: 'text-path'; key: string; d: string; value: string; range: OffsetRange }
  | IconMark

function readShapes(shapes: string[]) {
  if (shapes.length > MAX_SHAPES || shapes.some((d) => d.length > MAX_CURVED_TEXT)) return undefined
  const parsed = shapes.map(parsePath)
  const first = parsed[0]!.subpaths
  const compatible = parsed.every(({ reason, subpaths, segments }) => !reason && segments.length <= MAX_SEGMENTS
    && subpaths.length === first.length && subpaths.every(({ closed }, i) => closed === first[i]!.closed))
  return compatible ? parsed.map(({ subpaths }) => subpaths) : undefined
}

function morphPlan(step: CompiledStep, source: string, problems: string[]): MorphPlan | undefined {
  const { from, to, loop, colors } = step.params
  const shapes = [from || source, ...to!.split('|').map((d) => d.trim())]
  const contours = readShapes(shapes)
  if (!contours || (loop !== 'true' && contours.length !== 2)) {
    problems.push('cannot morph invalid, incompatible or oversized SVG contours')
    return undefined
  }
  if (loop !== 'true') return { pairs: [normaliseSubpaths(contours[0]!, contours[1]!)], colors: [] }
  const frames = loopColorFrames(colors!, contours.length)
  if (frames.reason || frames.frames.some((color) => nativeColor(color) == null)) {
    problems.push(frames.reason ?? 'morph colors must be valid native colors')
    return undefined
  }
  return {
    pairs: contours.map((shape, i) => normaliseSubpaths(shape, contours[(i + 1) % contours.length]!)),
    colors: frames.frames, curve: curveOf(step.params.ease!, (message) => problems.push(message)),
  }
}

function curveData(curve: string, paths: SvgInputs['paths']) {
  return curve.replace(/^"|"$/g, '') || Object.values(paths ?? {})[0]?.d
}

function textMarks(step: CompiledStep, svg: SvgInputs, problems: string[]): MorphMark[] {
  const d = curveData(step.params.curve!, svg.paths)
  if (!d || !preparePathGeometry(d, { warn() {} }) || !svg.text?.trim() || svg.text.length > MAX_CURVED_TEXT) {
    problems.push('text-path requires a valid SVG curve and bounded inputs.svg.text')
    return []
  }
  const range = parseOffsetRange(step.params.from!, step.params.to!)
  if (!range || !['%', 'px', ''].includes(range.unit)) {
    problems.push('text-path from: and to: require matching SVG offset units')
    return []
  }
  return [{ kind: 'text-path', key: 'text', d, value: svg.text, range }]
}

export function morphMarks(step: CompiledStep, svg: SvgInputs, problems: string[]): MorphMark[] {
  const icon = icons.get(step.effect)
  if (icon) return [{ kind: 'icon', key: 'icon', icon, click: step.params.toggle === 'click', dots: icon === 'hamburger' && step.params.parts === 'dots' }]
  if (step.primitive === 'text-path') return textMarks(step, svg, problems)
  return Object.entries(svg.paths ?? {}).flatMap(([key, props]) => {
    const plan = morphPlan(step, props.d, problems)
    if (!plan && !preparePathGeometry(props.d, { warn() {} })) return []
    return [{ kind: 'morph', key, props, plan }]
  })
}

interface IconActivation {
  active: boolean
  disabled: boolean | null | undefined
  spec: ActivationSpec | undefined
}

type EdgeHandler = (edge: Edge) => void

function iconEdge(edge: EdgeHandler, toggle: (() => void) | undefined, { active, disabled, spec }: IconActivation): EdgeHandler {
  if (!toggle || !active || disabled || spec?.start.kind !== 'events' || !spec.start.types.includes('click')) return edge
  return (event) => {
    if (event === 'press') toggle()
    edge(event)
  }
}

export function useSvgIcon(bound: CompiledDeclaration | undefined, declaration: KuiDeclaration | undefined, authored: ViewProps) {
  const mark = bound?.steps.flatMap((step) => step.style.svg?.marks ?? [])
    .find((mark): mark is IconMark => mark.kind === 'icon' && mark.click)
  const [pressed, setPressed] = useState<{ declaration: KuiDeclaration | undefined; on: boolean }>()
  const on = pressed?.declaration === declaration && pressed?.on === true
  const toggle = mark && (() => setPressed((previous) => ({ declaration, on: !(previous?.declaration === declaration && previous?.on) })))
  const props = mark && iconAccessibility(mark.icon, on, authored)
  return { on, click: mark !== undefined, props, wrapEdge: (edge: EdgeHandler, activation: IconActivation) => iconEdge(edge, toggle, activation) }
}

function iconAccessibility(icon: IconKind, on: boolean, authored: ViewProps): ViewProps {
  const { label } = iconPose(icon, on)
  const state = iconSemantics(icon).state === 'aria-pressed' ? { selected: on } : { expanded: on }
  return {
    accessibilityRole: authored.accessibilityRole ?? 'button',
    accessibilityState: { ...authored.accessibilityState, ...state },
    ...(label && { accessibilityLabel: label }),
  }
}

function adaptFill(props: Record<string, unknown>) {
  'worklet'
  if (typeof props.fill === 'string') props.fill = { type: 0, payload: processColor(props.fill) }
}

type Progress = { samples: KuiController['samples']; step: number; rest: number | undefined }

function progressAt(rest: number | undefined, sample: StepSample | undefined): number {
  'worklet'
  return rest ?? sample?.progress ?? 0
}
export function MorphPath({ paints, samples, settle }: Readonly<Layer<Extract<MorphMark, { kind: 'morph' }>>>) {
  const animatedProps = useAnimatedProps<PathProps>(() => {
    const { mark: { props, plan }, progress: t } = paintAt(paints, samples.value, settle)
    if (!plan) return { d: props.d }
    const { pairs, colors, curve } = plan
    if (!curve) return { d: sampleMorph(pairs[0]!, t) }
    const { index, progress } = loopPosition(clamp01(t) * pairs.length, 1, pairs.length, (position) => applyCurve(curve, position))
    return { d: sampleMorph(pairs[index]!, progress), ...(colors.length > 0 && {
      fill: interpolateColor(progress, [0, 1], [colors[index]!, colors[index + 1]!], 'RGB', { gamma: 1 }),
    }) }
  }, [paints, samples, settle], adaptFill)
  return <AnimatedPath {...paints[0]!.mark.props} animatedProps={animatedProps} />
}

export function CurvedText({ paints, box, samples, settle }: Readonly<Layer<Extract<MorphMark, { kind: 'text-path' }>> & { box: ViewBox }>) {
  const id = `kui-curve-${useId()}`
  const { d, value } = paints[0]!.mark
  const animatedProps = useAnimatedProps<TextPathProps>(() => {
    const { mark: { range }, progress } = paintAt(paints, samples.value, settle)
    return { startOffset: startOffsetAt(range, progress) }
  }, [paints, samples, settle])
  const curve = useAnimatedProps(() => ({ d: paintAt(paints, samples.value, settle).mark.d }), [paints, samples, settle])
  return <>
    <Defs><AnimatedPath id={id} d={d} animatedProps={curve} /></Defs>
    <Text fill="#176181" fontSize={box.height / 6}>
      <AnimatedTextPath href={`#${id}`} animatedProps={animatedProps}>{value}</AnimatedTextPath>
    </Text>
  </>
}

// The SVG viewBox controls scale. The bar angles, spacing and disappearing limbs mirror svg.css.
const hamburger: IconBar[] = [[12, 6, 0, 9, 1], [12, 12, 0, 9, 1], [12, 18, 0, 9, 1]]
const menuDots: IconBar[] = [[6, 6, 45, 0.001, 1], [18, 6, -45, 0.001, 1], [6, 18, -45, 0.001, 1], [18, 18, 45, 0.001, 1]]
const dotsCross: IconBar[] = menuDots.map(([, , angle]) => [12, 12, angle, 9, 1])
const cross: IconBar[] = [[12, 12, 45, 9, 1], [12, 12, 0, 9, 0], [12, 12, -45, 9, 1]]
const plus: IconBar[] = [[12, 12, 0, 8, 1], [12, 12, 90, 8, 1]]
const minus: IconBar[] = [[12, 12, 90, 0, 1], [12, 12, 180, 8, 1]]
const triangle: IconPoint[][] = [[[8, 4], [14, 8], [14, 16], [8, 20]], [[14, 8], [20, 12], [20, 12], [14, 16]]]
const pause: IconPoint[][] = [[[5, 4], [9, 4], [9, 20], [5, 20]], [[15, 4], [19, 4], [19, 20], [15, 20]]]

function PlayPart({ index, samples, step, rest }: Readonly<Progress & { index: number }>) {
  const from = triangle[index]!
  const to = pause[index]!
  const animatedProps = useAnimatedProps<PathProps>(() => {
    const t = clamp01(progressAt(rest, samples.value[step]))
    const points = from.map(([x, y], i) => `${x + (to[i]![0] - x) * t},${y + (to[i]![1] - y) * t}`)
    return { d: `M${points.join(' L')} Z` }
  }, [from, to, samples, step, rest])
  return <AnimatedPath fill="#176181" animatedProps={animatedProps} />
}

function IconBarPart({ from, to, dots, samples, step, rest }: Readonly<Progress & { from: IconBar; to: IconBar; dots: boolean }>) {
  const animatedProps = useAnimatedProps(() => {
    const t = clamp01(progressAt(rest, samples.value[step]))
    const [cx, cy, angle, half, opacity] = from.map((value, i) => value + (to[i]! - value) * t) as unknown as IconBar
    const theta = angle * Math.PI / 180
    const x = Math.cos(theta) * half
    const y = Math.sin(theta) * half
    return { x1: cx - x, y1: cy - y, x2: cx + x, y2: cy + y, opacity, strokeWidth: dots ? 6 - 3 * t : 2 }
  }, [from, to, dots, samples, step, rest])
  return <AnimatedLine stroke="#176181" strokeWidth={2} strokeLinecap="round" animatedProps={animatedProps} />
}

export function ToggleIcon({ mark, box, samples, step, rest }: Readonly<Progress & { mark: IconMark; box: ViewBox }>) {
  const { icon, dots } = mark
  const scale = Math.min(box.width, box.height)
  const menu = dots ? [menuDots, dotsCross] as const : [hamburger, cross] as const
  const [from, to] = icon === 'hamburger' ? menu : [plus, minus] as const
  const x = box.left + (box.width - scale) / 2
  const y = box.top + (box.height - scale) / 2
  return <G transform={`translate(${x} ${y}) scale(${scale / 24})`}>
      {icon === 'play' ? [0, 1].map((index) => <PlayPart key={index} index={index} samples={samples} step={step} rest={rest} />)
        : from.map((bar, i) => <IconBarPart key={i} from={bar} to={to[i]!} dots={dots} samples={samples} step={step} rest={rest} />)}
  </G>
}
