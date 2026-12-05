import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { StyleSheet, View } from 'react-native'
import type { PressableProps, ViewProps } from 'react-native'
import Animated, { useAnimatedProps, useSharedValue } from 'react-native-reanimated'
import type { SharedValue } from 'react-native-reanimated'
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg'
import type { RectProps } from 'react-native-svg'
import { clamp01 } from '../../shared/scroll/progress.js'
import { dashAt } from '../../shared/svg/draw.js'
import { activationOf, pointerActivation } from '../activation.js'
import type { ActivationSpec } from '../../shared/activation.js'
import type { Edge } from '../activation.js'
import type { KuiDeclaration } from '../context.js'
import type { CompiledDeclaration } from '../compile/types.js'
import { useDevice } from '../device.js'
import type { KuiController } from '../playhead/index.js'
import { inlineDirection } from '../style.js'
import { hasReveal } from './reveals.js'
import { passiveTouch, touchPointer } from './touch.js'
import type { Decoration } from './tracks.js'

import { PRESS, HOVER, FOCUS } from './tracks.js'
const EDGES: Partial<Record<Edge, number>> = { pressIn: PRESS, pressOut: -PRESS, hoverIn: HOVER, hoverOut: -HOVER, focus: FOCUS, blur: -FOCUS }

export function interactionActivation(bound: CompiledDeclaration | undefined) {
  if (hasReveal(bound)) return 'manual'
  const tracks = bound?.steps.filter(({ renderer, effect }) => renderer === 'interaction' && effect !== 'beam-border-auto') ?? []
  if (tracks.some(({ style }) => !style.interaction!.depth)) return 'hover/unhover'
  if (tracks.length > 0) return 'press/release'
}

/** Focus and a fine pointer can hold the same pose. On touch, a press can hold the default hover pose too. */
export function useInteractionEdges(deliver: (edge: Edge) => void, mask: number, enabled: boolean) {
  const held = useRef(0)
  const input = useSharedValue(0)
  const edge = useCallback((event: Edge) => {
    const flag = EDGES[event]
    if (!flag) return deliver(event)
    if (!enabled && flag > 0) return
    const before = held.current
    const after = flag > 0 ? before | flag : before & ~-flag
    held.current = after
    input.value = after
    if ((Math.abs(flag) & mask) === 0) return deliver(event)
    if (Boolean(after & mask) !== Boolean(before & mask)) deliver(after & mask ? 'hoverIn' : 'hoverOut')
  }, [deliver, enabled, input, mask])
  useEffect(() => {
    if (enabled) return
    if (held.current & PRESS) edge('pressOut')
    if (held.current & HOVER) edge('hoverOut')
    if (held.current & FOCUS) edge('blur')
  }, [enabled, edge])
  return { edge, input }
}

export function useInputActivation(declaration: KuiDeclaration | undefined, bound: CompiledDeclaration | undefined, toggle: boolean, fallbackActivation?: string) {
  const fallback = fallbackActivation ?? interactionActivation(bound)
  const spec = useMemo(() => activationOf(declaration, toggle, fallback), [declaration, toggle, fallback])
  const implicit = declaration?.parsed.activation === undefined
  const hoverPair = spec?.names.join('/') === 'hover/unhover'
  const continuous = implicit ? FOCUS | HOVER | PRESS : FOCUS | HOVER
  return { spec, mask: hoverPair ? continuous : 0, mixed: implicit && hoverPair }
}

type PointerProps = Pick<ViewProps, 'onPointerEnter' | 'onPointerLeave' | 'onPointerMove' | 'onPointerCancel'>
export function pointerEvents(props: PointerProps, edge: (edge: Edge) => void, { spec, touch, revealHover }: {
  spec: ActivationSpec | undefined; touch: Parameters<typeof touchPointer>[0] | undefined; revealHover: boolean
}): PointerProps | undefined {
  const hover = revealHover || pointerActivation(spec)
  if (!hover && !touch) return
  return {
    ...(touch && passiveTouch(props, touch)),
    onPointerEnter(event) {
      if (hover && ['mouse', 'pen'].includes(event.nativeEvent.pointerType)) edge('hoverIn')
      props.onPointerEnter?.(event)
    },
    onPointerLeave(event) {
      if (['mouse', 'pen'].includes(event.nativeEvent.pointerType)) {
        if (hover) edge('hoverOut')
        if (touch) touchPointer(touch, undefined)
      }
      props.onPointerLeave?.(event)
    },
  }
}

const AnimatedRect = Animated.createAnimatedComponent(Rect)
const absolute = StyleSheet.absoluteFill

interface DecorationInput {
  playhead: KuiController
  mask: number
  input: SharedValue<number>
}

interface DecorationProps extends DecorationInput {
  paint: Decoration
  radius: number
  step: number
}

function ringOf(width: number, height: number, radius: number, inset: number) {
  const w = Math.max(0, width - inset * 2)
  const h = Math.max(0, height - inset * 2)
  const r = Math.max(0, Math.min(w / 2, h / 2, radius - inset))
  return { w, h, r, length: 2 * (w + h - 4 * r) + 2 * Math.PI * r }
}

function accentsAt(paint: Decoration, progress: number, width: number, dir: number): Partial<RectProps> {
  'worklet'
  if (paint.kind === 'shine') return {
    x: width * (paint.from + (paint.to - paint.from) * progress), opacity: Number(progress > 0 && progress < 1),
  }
  const anchor = 'center' in paint && paint.center ? 0.5 : Number(dir < 0)
  return { width: width * progress, x: width * (1 - progress) * anchor }
}

function rectAt(paint: Decoration, ring: ReturnType<typeof ringOf>, p: number, shown: boolean): Partial<RectProps> {
  'worklet'
  const { length } = ring
  if (paint.kind === 'draw') {
    const { dasharray, dashoffset } = dashAt(length, p)
    return { strokeDasharray: [dasharray, dasharray], strokeDashoffset: dashoffset, opacity: Number(p > 0) }
  }
  const beam = paint as Extract<Decoration, { kind: 'beam' | 'draw' }>
  return { strokeDasharray: [length * beam.arc, length * (1 - beam.arc)], strokeDashoffset: -length * p,
    opacity: Number(shown) * (1 - beam.softness / 2) }
}

function ShineGradient({ id, paint }: Readonly<{ id: string; paint: Extract<Decoration, { kind: 'shine' }> }>) {
  const radians = paint.angle * Math.PI / 180
  const dx = 50 * Math.sin(radians)
  const dy = -50 * Math.cos(radians)
  return <Defs><LinearGradient id={id} x1={`${50 - dx}%`} y1={`${50 - dy}%`} x2={`${50 + dx}%`} y2={`${50 + dy}%`}>
    <Stop offset={(1 - paint.width) / 2} stopColor={paint.color} stopOpacity={0} />
    <Stop offset={0.5} stopColor={paint.color} />
    <Stop offset={(1 + paint.width) / 2} stopColor={paint.color} stopOpacity={0} />
  </LinearGradient></Defs>
}

function borderPaint(paint: Decoration) {
  return paint.kind === 'beam' || paint.kind === 'draw' ? paint : undefined
}

function useDecoration({ paint, step, playhead: { samples, state }, input, mask }: DecorationProps,
  ring: ReturnType<typeof ringOf>, isBorder: boolean) {
  const dir = inlineDirection()
  return useAnimatedProps<RectProps>(() => {
    const sample = samples.value[step]
    if (!sample) return { opacity: 0 }
    const p = clamp01(sample.progress)
    if (!isBorder) return accentsAt(paint, p, ring.w, dir)
    const active = state.value === 'running' || state.value === 'paused'
    const shown = active && sample.state !== 'before' && (mask === 0 || (input.value & mask) !== 0)
    return rectAt(paint, ring, p, shown)
  }, [paint, ring, step, samples, state, dir, mask, input, isBorder])
}

function DecorationSvg({ paint, width, height, ring, animated }: Readonly<{
  paint: Decoration; width: number; height: number; ring: ReturnType<typeof ringOf>; animated: Partial<RectProps>
}>) {
  const id = useId()
  const border = borderPaint(paint)
  const inset = (border?.width ?? 0) / 2
  const line = paint.kind === 'underline'
  const fill = paint.kind === 'shine' ? `url(#${id})` : paint.color
  const { w, h, r } = ring
  return (
    <Svg width={width} height={height}>
      {paint.kind === 'shine' && <ShineGradient id={id} paint={paint} />}
      <AnimatedRect animatedProps={animated} x={inset} y={line ? Math.max(0, h - 2) : inset} width={w} height={line ? 2 : h} rx={r}
        fill={border ? 'none' : fill} stroke={border?.color} strokeWidth={border?.width} />
    </Svg>
  )
}

function DecorationLayer(props: Readonly<DecorationProps>) {
  const { paint, radius } = props
  const [{ width, height }, setSize] = useState({ width: 0, height: 0 })
  const border = borderPaint(paint)
  const ring = ringOf(width, height, radius, (border?.width ?? 0) / 2)
  const animated = useDecoration(props, ring, Boolean(border))
  const outset = -(border?.outset ?? 0)
  return (
    <View pointerEvents="none" accessible={false} style={[absolute, { top: outset, right: outset, bottom: outset, left: outset }]}
      onLayout={({ nativeEvent: { layout } }) => setSize(layout)}>
      {ring.w > 0 && ring.h > 0 && <DecorationSvg paint={paint} width={width} height={height} ring={ring} animated={animated} />}
    </View>
  )
}

function Decorations({ bound, ...input }: Readonly<DecorationInput & { bound: CompiledDeclaration }>) {
  const { reducedMotion } = useDevice()
  if (reducedMotion && bound.reducedMotion !== 'shorten') return null
  return bound.steps.map(({ effect, index, style }, step) => {
    const paint = style.interaction?.decoration
    return paint && <DecorationLayer {...input} key={`${effect}:${index}`} paint={paint} radius={style.interaction!.radius!}
      step={step} mask={effect === 'beam-border' ? input.mask : 0} />
  })
}

export function interactionContent(children: PressableProps['children'], bound: CompiledDeclaration | undefined,
  input: DecorationInput & { reveal: ReactNode[] }): { children: PressableProps['children'] } {
  const hasDecorations = bound?.steps.some(({ style }) => style.interaction?.decoration)
  if (!hasDecorations && input.reveal.length === 0) return { children }
  const layer = <>{input.reveal}{hasDecorations && <Decorations bound={bound!} {...input} />}</>
  if (typeof children === 'function') return { children: (state) => <>{children(state)}{layer}</> }
  return { children: <>{children}{layer}</> }
}
