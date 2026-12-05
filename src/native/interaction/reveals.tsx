import { useCallback, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { BackHandler, Keyboard, Text, View, useWindowDimensions } from 'react-native'
import type { LayoutRectangle, PressableProps } from 'react-native'
import Animated, { useAnimatedReaction, useAnimatedStyle } from 'react-native-reanimated'
import { scheduleOnRN } from 'react-native-worklets'
import {
  ANCHORED_PREVIEW_DESCRIPTOR, ANCHORED_PREVIEW_PARAMETERS, HOVER_INTENT_DESCRIPTOR, HOVER_INTENT_PARAMETERS,
  LABEL_SWAP_DESCRIPTOR, LABEL_SWAP_PARAMETERS, REVEAL_PRESET_DESCRIPTORS, SEARCH_EXPAND_DESCRIPTOR, SEARCH_EXPAND_PARAMETERS,
} from '../../shared/pointer/descriptors.js'
import { chooseSide, HIDDEN, isShown, isSide, nextLabelTap, nextShown, previewSide, shiftWithin } from '../../shared/pointer/reveal.js'
import type { ShownEvent, Side } from '../../shared/pointer/reveal.js'
import { clamp01 } from '../../shared/scroll/progress.js'
import type { Director, Edge } from '../activation.js'
import type { ResolvedEffect } from '../compile/resolve.js'
import { quantity } from '../compile/styles.js'
import type { CompiledDeclaration, CompiledStep } from '../compile/types.js'
import { usesPlayhead } from '../compile/types.js'
import { KuiContext } from '../context.js'
import { useDevice } from '../device.js'
import type { KuiController, StepSample } from '../playhead/index.js'
import type { KuiParts } from '../renderers.js'
import { inlineDirection } from '../style.js'

const LABEL = LABEL_SWAP_DESCRIPTOR.id
const SEARCH = SEARCH_EXPAND_DESCRIPTOR.id
const INTENT = HOVER_INTENT_DESCRIPTOR.id
const VIEWPORT_MARGIN = 8
const presets = new Set(REVEAL_PRESET_DESCRIPTORS.map(({ name }) => name))

export function prepareReveal(effect: ResolvedEffect) {
  if (!presets.has(effect.spec.name)) return undefined
  const unsupported = ['stagger', 'tease'].filter((key) => Number.parseFloat(effect.params[key] ?? '0') > 0)
  return {
    renderer: 'reveal' as const, style: { channels: [] }, channels: [...effect.primitive.channels],
    problems: unsupported.map((key) => `"${effect.spec.name}": native reveal does not support ${key}:`),
  }
}

const PARTS: Readonly<Record<string, readonly string[]>> = {
  [LABEL]: ['from', 'to'], [INTENT]: ['hint'], [ANCHORED_PREVIEW_DESCRIPTOR.id]: ['preview'], [SEARCH]: ['field'],
}

export const revealParts = (step: CompiledStep) => PARTS[step.primitive]!
export const hasReveal = (bound: CompiledDeclaration | undefined) => bound?.steps.some(({ renderer }) => renderer === 'reveal')

const LENGTH_DEFAULTS: Readonly<Record<string, Record<string, string>>> = {
  [LABEL]: { distance: LABEL_SWAP_PARAMETERS.distance.default },
  [INTENT]: { distance: HOVER_INTENT_PARAMETERS.distance.default, radius: HOVER_INTENT_PARAMETERS.radius.default },
  [ANCHORED_PREVIEW_DESCRIPTOR.id]: {
    distance: ANCHORED_PREVIEW_PARAMETERS.distance.default, gap: ANCHORED_PREVIEW_PARAMETERS.gap.default,
    radius: ANCHORED_PREVIEW_PARAMETERS.radius.default,
  },
  [SEARCH]: { collapsed: SEARCH_EXPAND_PARAMETERS.collapsed.default, width: SEARCH_EXPAND_PARAMETERS.width.default },
}

function nativeRevealLength(raw: string) {
  const em = raw.endsWith('em')
  const parsed = quantity(em ? raw.slice(0, -2) : raw, 'length')
  if ('value' in parsed && Number.isFinite(parsed.value.value)) return `${parsed.value.value}${em ? 'em' : parsed.value.unit}`
}

export function bindReveal(step: CompiledStep, diagnostics: string[]): CompiledStep {
  const params = { ...step.params }
  const unsupported: string[] = []
  for (const [key, fallback] of Object.entries(LENGTH_DEFAULTS[step.primitive]!)) {
    const native = nativeRevealLength(params[key]!)
    params[key] = native ?? fallback
    if (native === undefined) unsupported.push(`"${key}"`)
  }
  if (unsupported.length) diagnostics.push(`"${step.effect}": parameter ${unsupported.join(', ')} needs a native length; using defaults`)
  return { ...step, params, target: { kind: 'host' } }
}

/** Controlled open state uses the same inputs.open as measured layout. */
export interface RevealInputs {
  /** A tap, accessibility escape or Android Back explicitly dismissed an open reveal. */
  onDismiss?: () => void
}

const edges: Partial<Record<Edge, ShownEvent>> = {
  hoverIn: { type: 'enter' }, hoverOut: { type: 'leave' },
  focus: { type: 'focusin' }, blur: { type: 'focusout', within: false },
}

function pendingIntentExit(bound: CompiledDeclaration | undefined, playhead: KuiController) {
  const steps = bound?.steps
  const intent = steps?.find(({ primitive, renderer }) => primitive === INTENT && renderer === 'reveal')
  if (!intent) return
  const elapsed = playhead.elapsed.value
  if (elapsed > intent.startMs) return
  // A sibling that already moved still gets an exit, but the next intent starts fresh.
  return steps!.some(step => step !== intent && step.support === 'supported' && usesPlayhead(step.renderer) && elapsed > step.startMs)
    ? 'rewind' : 'reset'
}

function useRevealBackHandler(enabled: boolean, automatic: boolean, dismiss: () => boolean) {
  useEffect(() => {
    if (!enabled || !automatic) return
    const sub = BackHandler.addEventListener('hardwareBackPress', dismiss)
    return () => sub.remove()
  }, [automatic, dismiss, enabled])
}

function useRevealState({ enabled, automatic, open, director, onDismiss, playhead, bound }: {
  enabled: boolean; automatic: boolean; open?: boolean; director: Director; onDismiss?: () => void
  playhead: KuiController; bound: CompiledDeclaration | undefined
}) {
  const held = useRef(HIDDEN)
  const requested = useRef(false)
  const dismissed = useRef(false)
  const freshIntent = useRef(false)
  const drive = useCallback((shown: boolean) => {
    if (shown === requested.current) return
    requested.current = shown
    dismissed.current = false
    if (shown) {
      if (freshIntent.current) director.restart()
      else director.forward()
      freshIntent.current = false
      return
    }
    const pending = pendingIntentExit(bound, playhead)
    if (pending === 'reset') return playhead.cancel()
    freshIntent.current = pending === 'rewind'
    director.backward()
  }, [bound, director, playhead])
  useLayoutEffect(() => {
    if (!enabled) held.current = HIDDEN
    if (automatic) drive(enabled && (open ?? isShown(held.current)))
  }, [automatic, drive, enabled, open])
  const dismiss = useCallback(() => {
    if (!requested.current || dismissed.current || (open !== undefined && !onDismiss)) return false
    held.current = HIDDEN
    // A controlled parent may wait to close. Consume the dismissal once and let it own the pose.
    if (open === undefined) drive(false)
    else dismissed.current = true
    onDismiss?.()
    return true
  }, [drive, onDismiss, open])
  const edge = useCallback((event: Edge | 'longPress') => {
    if (!enabled || !automatic) return
    if (event === 'press' && nextLabelTap(requested.current ? 'shown' : null) === 'hidden') {
      dismiss()
      return
    }
    if (open !== undefined) return
    const change = event === 'press' || event === 'longPress' ? { type: 'tease-start' } as const : edges[event]
    if (!change) return
    held.current = nextShown(held.current, change)
    drive(isShown(held.current))
  }, [automatic, dismiss, drive, enabled, open])
  useRevealBackHandler(enabled, automatic, dismiss)
  return { edge, dismiss }
}

export function useReveals(bound: CompiledDeclaration | undefined, state: {
  active: boolean; automatic: boolean; director: Director; playhead: KuiController; inputs?: RevealInputs & { open?: boolean }
}) {
  const [anchor, setAnchor] = useState<LayoutRectangle>()
  const { focused } = useContext(KuiContext)
  const { active } = useDevice()
  const boundReveal = hasReveal(bound)
  const control = useRevealState({ ...state, bound, enabled: Boolean(boundReveal && state.active && focused && active),
    open: state.inputs?.open, onDismiss: state.inputs?.onDismiss })
  const measure = bound?.steps.some(({ renderer, primitive }) => renderer === 'reveal' && primitive !== LABEL)
  return { ...control, anchor, onBounds: measure ? setAnchor : undefined, enabled: boundReveal }
}

export function revealEvents(reveal: ReturnType<typeof useReveals>, host: PressableProps, pressable: boolean): Partial<PressableProps> {
  if (!reveal.enabled) return {}
  return {
    ...(pressable && { onLongPress: (event: Parameters<NonNullable<PressableProps['onLongPress']>>[0]) => {
      reveal.edge('longPress')
      host.onLongPress?.(event)
    } }),
    onAccessibilityEscape: () => {
      reveal.dismiss()
      host.onAccessibilityEscape?.()
    },
  }
}

type Size = Pick<LayoutRectangle, 'width' | 'height'>
type Paint = Readonly<{ part: ReactNode; index: number; samples: KuiController['samples']; step: CompiledStep }>

const hidden = { accessibilityElementsHidden: true, importantForAccessibility: 'no-hide-descendants' } as const
const clip = { overflow: 'hidden' } as const

function progressAt(samples: StepSample[], index: number) {
  'worklet'
  return samples[index]?.progress ?? 0
}

function content(part: ReactNode, color?: string) {
  return <>{typeof part === 'string' || typeof part === 'number' ? <Text style={{ color }}>{part}</Text> : part}</>
}

function length(value: string, basis: number, em: number) {
  const amount = Number.parseFloat(value)
  if (value.endsWith('%')) return amount * basis / 100
  return value.endsWith('em') ? amount * em : amount
}

function Label({ part, incoming, index, samples, step }: Paint & Readonly<{ incoming: ReactNode }>) {
  const [size, setSize] = useState<Size>({ width: 0, height: 0 })
  const [fromHeight, setFromHeight] = useState(0)
  const em = 16 * useWindowDimensions().fontScale
  const x = step.effect !== 'masked-label-swap' ? -length(step.params.distance!, size.width, em) * inlineDirection() : 0
  const y = step.effect !== 'masked-label-swap-x' ? length(step.params.distance!, size.height, em) : 0
  const from = useAnimatedStyle(() => {
    const p = progressAt(samples.value, index)
    return { transform: [{ translateX: -x * p }, { translateY: -y * p }] }
  })
  const to = useAnimatedStyle(() => {
    const p = 1 - progressAt(samples.value, index)
    return { opacity: fromHeight > 0 ? 1 : 0, transform: [{ translateX: x * p }, { translateY: y * p }] }
  })
  return (
    <View style={[clip, { minHeight: fromHeight }]} onLayout={({ nativeEvent }) => setSize(nativeEvent.layout)}>
      {/* Both copies contribute intrinsic width. Overlap them after measuring the from label's height. */}
      <Animated.View style={from} onLayout={({ nativeEvent }) => setFromHeight(nativeEvent.layout.height)}>{content(part)}</Animated.View>
      <Animated.View {...hidden} pointerEvents="none" style={[{ marginTop: -fromHeight }, to]}>{content(incoming)}</Animated.View>
    </View>
  )
}

function preferredSide({ params: { place }, effect }: CompiledStep): Side {
  return isSide(place!) ? place : previewSide(effect)
}

function axisStart(side: Side, start: Side, end: Side, { host, part, gap }: { host: number; part: number; gap: number }) {
  if (side === start) return -part - gap
  if (side === end) return host + gap
  return (host - part) / 2
}

function position({ preferred, gap }: { preferred: Side; gap: number }, anchor: LayoutRectangle, size: Size, window: Size) {
  const { x, y, width, height } = anchor
  const room = { top: y - VIEWPORT_MARGIN, left: x - VIEWPORT_MARGIN,
    bottom: window.height - y - height - VIEWPORT_MARGIN, right: window.width - x - width - VIEWPORT_MARGIN }
  const vertical = preferred === 'top' || preferred === 'bottom'
  const side = chooseSide(preferred, room, (vertical ? size.height : size.width) + gap)
  const rawX = axisStart(side, 'left', 'right', { host: width, part: size.width, gap })
  const rawY = axisStart(side, 'top', 'bottom', { host: height, part: size.height, gap })
  return { side, left: rawX + shiftWithin(x + rawX, size.width, window.width, VIEWPORT_MARGIN),
    top: rawY + shiftWithin(y + rawY, size.height, window.height, VIEWPORT_MARGIN) }
}

const OFFSETS = { top: [0, 1], bottom: [0, -1], left: [1, 0], right: [-1, 0] } as const

const previewColor = (color: string) => color === 'currentcolor' ? undefined : color

function usePreview({ index, samples, step, anchor }: Omit<Paint, 'part'> & Readonly<{ anchor?: LayoutRectangle }>) {
  const [size, setSize] = useState<Size>()
  const window = useWindowDimensions()
  const [shown, setShown] = useState(false)
  const hint = step.primitive === INTENT
  const em = 16 * window.fontScale
  const gap = length(hint ? step.params.distance! : step.params.gap!, 0, em)
  const place = anchor && size && position({ preferred: preferredSide(step), gap }, anchor, size, window)
  const [x, y] = OFFSETS[place?.side ?? 'top']
  const distance = length(step.params.distance!, 0, em)
  const scale = hint ? 1 : Number(step.params.scale)
  useAnimatedReaction(() => progressAt(samples.value, index) > 0, (open, previous) => {
    'worklet'
    if (open !== previous) scheduleOnRN(setShown, open)
  })
  const style = useAnimatedStyle(() => {
    const p = clamp01(progressAt(samples.value, index))
    return { opacity: place ? p : 0,
      transform: [{ translateX: distance * x * (1 - p) }, { translateY: distance * y * (1 - p) },
        { scale: scale + (1 - scale) * p }] }
  })
  return { setSize, window, place, style, visible: Boolean(place && shown) }
}

function Preview({ part, ...paint }: Paint & Readonly<{ anchor?: LayoutRectangle }>) {
  const { setSize, window, place, style, visible } = usePreview(paint)
  const { step } = paint
  const color = previewColor(step.params.color!)
  return (
    <View pointerEvents={visible ? 'box-none' : 'none'} {...(!visible && hidden)} onLayout={({ nativeEvent }) => setSize(nativeEvent.layout)}
      style={{ position: 'absolute', left: place?.left ?? 0, top: place?.top ?? 0, zIndex: 1,
        maxWidth: Math.max(0, window.width - 2 * VIEWPORT_MARGIN), maxHeight: Math.max(0, window.height - 2 * VIEWPORT_MARGIN) }}>
      <Animated.View style={[clip, { backgroundColor: step.params['bg-color'],
        borderRadius: Math.max(0, length(step.params.radius!, 0, 16 * window.fontScale)) }, style]}>{content(part, color)}</Animated.View>
    </View>
  )
}

function useKeyboardBottom() {
  const [bottom, setBottom] = useState<number>()
  useEffect(() => {
    const read = ({ endCoordinates }: { endCoordinates: { screenY: number } }) => setBottom(endCoordinates.screenY)
    const show = Keyboard.addListener('keyboardDidShow', read)
    const resize = Keyboard.addListener('keyboardDidChangeFrame', read)
    const hide = Keyboard.addListener('keyboardDidHide', () => setBottom(undefined))
    return () => { show.remove(); resize.remove(); hide.remove() }
  }, [])
  return bottom
}

function Search({ part, index, samples, step, anchor }: Paint & Readonly<{ anchor?: LayoutRectangle }>) {
  const { width, height, fontScale } = useWindowDimensions()
  const bottom = useKeyboardBottom()
  const available = Math.max(0, width - (anchor?.x ?? 0))
  const em = fontScale * 16
  const from = Math.max(0, Math.min(available, length(step.params.collapsed!, available, em)))
  const to = Math.max(0, Math.min(available, length(step.params.width!, available, em)))
  const shift = anchor ? Math.min(0, Math.min(height, bottom ?? height) - anchor.y - anchor.height) : 0
  const style = useAnimatedStyle(() => {
    const p = clamp01(progressAt(samples.value, index))
    return { width: from + (to - from) * p, transform: [{ translateY: shift * p }] }
  })
  return <Animated.View style={[clip, style]}>{part}</Animated.View>
}

export function revealLayers(bound: CompiledDeclaration | undefined, inputs: {
  parts?: KuiParts; playhead: KuiController; anchor?: LayoutRectangle
}) {
  const { parts, playhead: { samples }, anchor } = inputs
  const content: ReactNode[] = []
  const overlay: ReactNode[] = []
  bound?.steps.forEach((step, index) => {
    if (step.renderer !== 'reveal') return
    const [key] = revealParts(step)
    const paint = { step, samples, index, part: parts![key!] }
    if (step.primitive === LABEL) content.push(<Label key={step.index} {...paint} incoming={parts!.to} />)
    else if (step.primitive === SEARCH) content.push(<Search key={step.index} {...paint} anchor={anchor} />)
    else overlay.push(<Preview key={step.index} {...paint} anchor={anchor} />)
  })
  return { content, overlay }
}
