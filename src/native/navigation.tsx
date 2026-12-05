import { useContext, useLayoutEffect, useMemo, useState } from 'react'
import type { StyleProp, TextStyle } from 'react-native'
import { StyleSheet } from 'react-native'
import { Easing, useAnimatedReaction, useDerivedValue, useSharedValue, withTiming } from 'react-native-reanimated'
import type { SharedValue } from 'react-native-reanimated'
import { scheduleOnRN } from 'react-native-worklets'
import {
  DISCRETE_PRESET_DESCRIPTORS, DISCRETE_VISIBLE_PROPERTIES, discreteClipFor,
} from '../shared/motion/discrete.js'
import type { TrackDeclaration, TrackDescriptor, TrackValue } from '../shared/motion/descriptors.js'
import {
  NAV_CSS_PRESET_DESCRIPTORS, NAV_JS_PRESET_DESCRIPTORS, NAV_TRACK_SETS,
  backToTopVisible, headerHideAt, headerShrinkAt,
} from '../shared/motion/navigation.js'
import type { ResolvedEffect } from './compile/resolve.js'
import { styleTrackOf } from './compile/styles.js'
import type { CompiledDeclaration } from './compile/types.js'
import { useDevice } from './device.js'
import { ScrollSourceContext } from './scroll/bindings.js'
import { scrollPosition } from './scroll/timeline.js'

const discretePresets = new Set(DISCRETE_PRESET_DESCRIPTORS.map(({ name }) => name))
const scrollPresets = new Set(NAV_JS_PRESET_DESCRIPTORS.map(({ name }) => name))
const navTracks = NAV_TRACK_SETS.flatMap(({ tracks }) => tracks)
const openTracks = new Map(NAV_CSS_PRESET_DESCRIPTORS.map(({ name, track }) => [name, navTracks.find(({ id }) => id === track)!]))
const GATED_DISTANCE = /^(?:calc\()?var\(--kui-gate-distance, var\(--kui-distance, (\d+px)\)\)( \* -1\))?$/

function nativeTrack(track: TrackDescriptor): TrackDescriptor {
  return {
    ...track,
    stops: track.stops.map(({ at, declarations }) => ({
      at,
      // Native fullscreen panels fade in place. A CSS circle cannot clip a live RN subtree.
      declarations: declarations.filter(({ property }) => property !== 'clip-path').map(({ property, values }) => ({
        property,
        values: (values as Extract<TrackValue, { literal: string }>[]).map(({ literal }) => ({
          literal: literal.replace(GATED_DISTANCE, (_, distance: string, negative: string | undefined) => negative ? '-' + distance : distance),
        })),
      })),
    })),
  }
}

function discreteTrack(id: string): TrackDescriptor {
  const from: Record<string, TrackDeclaration['values']> = {
    opacity: [{ literal: '0' }],
    scale: [{ param: 'scale' }],
    translate: [{ literal: '0' }, { param: 'distance', negate: id !== 'slide-open-up' }],
  }
  const to: Record<string, TrackDeclaration['values']> = {
    opacity: [{ literal: '1' }], scale: [{ literal: '1' }], translate: [{ literal: '0' }, { literal: '0' }],
  }
  const declarations = (values: typeof from): TrackDeclaration[] => DISCRETE_VISIBLE_PROPERTIES[id]!.map((property) => ({
    property, values: values[property]!,
  }))
  return { id, stops: [{ at: 'from', declarations: declarations(from) }, { at: 'to', declarations: declarations(to) }] }
}

function discreteProblems({ spec, params }: ResolvedEffect): string[] {
  const unsupported = ['backdrop', 'backdrop-blur', 'enter-delay', 'radius', 'angle', 'step']
    .filter((key) => Object.hasOwn(spec.params, key))
  if (discreteClipFor(params.shape)) unsupported.push('shape')
  return unsupported.map((key) => `"${spec.name}": native controlled presence does not support parameter "${key}"`)
}

export function prepareNavigationRenderer(effect: ResolvedEffect) {
  const { spec: { name }, primitive } = effect
  if (scrollPresets.has(name)) {
    return { renderer: 'navigation-scroll' as const, style: { channels: [] }, channels: [...primitive.channels], problems: [] }
  }
  const discrete = discretePresets.has(name)
  const track = discrete ? discreteTrack(primitive.id) : openTracks.get(name)
  if (!track) return
  const { track: style, problems } = styleTrackOf({ ...effect, tracks: [discrete ? track : nativeTrack(track)] })
  return problems.length > 0
    ? { renderer: null, style: { channels: [] }, channels: [], problems }
    : { renderer: 'style' as const, style: { ...style, navigationOpen: true as const },
      channels: primitive.channels.filter((channel) => channel !== 'clip'), problems: discrete ? discreteProblems(effect) : [] }
}

interface Offsets { shrink?: number; hide?: number; back?: number }

function offsetsOf(compiled: CompiledDeclaration | undefined): Offsets {
  const offsets: Offsets = {}
  for (const { effect, renderer, params } of compiled?.steps ?? []) {
    if (renderer !== 'navigation-scroll') continue
    if (effect === 'header-shrink') offsets.shrink = Number(params.offset)
    else if (effect === 'header-hide-on-scroll') offsets.hide = Number(params.offset)
    else offsets.back = Number(params.offset)
  }
  return offsets
}

const SHOW_HEADER = { hidden: false, last: 0 }
const EASE_OUT = Easing.bezier(0, 0, 0.58, 1)

function useScrollVisibility(
  top: SharedValue<number>, source: object | undefined, { hide, back }: Offsets,
) {
  const enabled = source !== undefined
  const header = useSharedValue(SHOW_HEADER)
  const showBack = useDerivedValue(() => enabled && back !== undefined && backToTopVisible(top.value, back))
  const [hidden, setHidden] = useState<boolean>()
  useLayoutEffect(() => { header.value = SHOW_HEADER }, [source, hide, header])
  useAnimatedReaction(() => top.value, (position) => {
    if (enabled && hide !== undefined) {
      const decision = headerHideAt(position, header.value.last, hide)
      if (decision) header.value = decision
    }
  })
  const hideHeader = useDerivedValue(() => enabled && hide !== undefined && header.value.hidden)
  const slide = useDerivedValue(() => hide === undefined ? 0 : withTiming(Number(hideHeader.value), { duration: 220, easing: EASE_OUT }))
  const fade = useDerivedValue(() => back === undefined ? 1 : withTiming(Number(showBack.value), { duration: 200, easing: EASE_OUT }))
  const interactive = enabled && (hide !== undefined || back !== undefined)
  useAnimatedReaction(
    () => interactive ? hideHeader.value || (back !== undefined && !showBack.value) : null,
    (value, previous) => {
      if (value !== null && value !== previous) scheduleOnRN(setHidden, value)
    },
  )
  return { slide, fade, hidden: hidden ?? back !== undefined }
}

export function useScrollNavigation(compiled: CompiledDeclaration | undefined, text: boolean) {
  const offsets = useMemo(() => offsetsOf(compiled), [compiled])
  const { shrink, hide, back } = offsets
  const source = useContext(ScrollSourceContext)
  const configured = Object.keys(offsets).length > 0
  const metrics = configured ? source?.metrics : undefined
  const { reducedMotion } = useDevice()
  const enabled = Boolean(metrics) && !(reducedMotion && compiled?.reducedMotion === 'disable')
  const activeMetrics = enabled ? metrics : undefined
  const top = useDerivedValue(() => activeMetrics ? Math.max(0, scrollPosition(activeMetrics.value.y, false).position) : 0)
  const { slide, fade, hidden } = useScrollVisibility(top, activeMetrics, offsets)
  return {
    paint: useMemo(() => configured ? { enabled, shrink, hide, back, text, top, slide, fade } : undefined,
      [configured, enabled, shrink, hide, back, text, top, slide, fade]),
    hidden: enabled && hidden,
    warning: !metrics && configured ? ['scroll effects require a Kui.ScrollView or Kui.FlatList ancestor'] : undefined,
  }
}

export type NavigationPaint = NonNullable<ReturnType<typeof useScrollNavigation>['paint']>

function shrinkStyle(progress: number, fontSize: number | undefined): TextStyle {
  'worklet'
  return {
    paddingVertical: 22.4 - 11.2 * progress,
    boxShadow: progress >= 1 ? '0px 2px 10px rgba(0, 0, 0, 0.12)' : 'none',
    ...(fontSize !== undefined && { fontSize: fontSize * (1 - 0.15 * progress) }),
  }
}

export function navigationBase(style: StyleProp<object>): Pick<TextStyle, 'fontSize' | 'paddingVertical' | 'boxShadow'> {
  const { fontSize, paddingVertical, boxShadow } = (StyleSheet.flatten(style) as TextStyle | undefined) ?? {}
  return { fontSize, paddingVertical, boxShadow }
}

function paintShrink(
  { shrink, enabled, top, text }: NavigationPaint, { fontSize, paddingVertical, boxShadow }: ReturnType<typeof navigationBase>,
): TextStyle {
  'worklet'
  if (shrink === undefined) return {}
  if (!enabled) return { paddingVertical, boxShadow: boxShadow ?? 'none', ...(text && { fontSize }) }
  const progress = headerShrinkAt(top.value, shrink).progress
  return shrinkStyle(progress, text ? fontSize ?? 16 : undefined)
}

export function paintNavigation(
  navigation: NavigationPaint, painted: Record<string, unknown>,
  base: ReturnType<typeof navigationBase> & { opacity: number },
): Record<string, unknown> {
  'worklet'
  const { back, hide, enabled, fade, slide } = navigation
  const shrunk = { ...painted, ...paintShrink(navigation, base) }
  if (back === undefined && hide === undefined) return shrunk
  const transforms = (painted.transform as object[] | undefined) ?? []
  const offset = back === undefined ? `${-100 * slide.value}%` : 12 * (1 - fade.value)
  return {
    ...shrunk,
    ...(back !== undefined && { opacity: base.opacity * (enabled ? fade.value : 1) }),
    transform: enabled ? [{ translateY: offset }, ...transforms] : transforms,
  }
}

export function navigationAccessibility(hidden: boolean) {
  return hidden ? {
    pointerEvents: 'none', accessibilityElementsHidden: true, importantForAccessibility: 'no-hide-descendants',
  } as const : undefined
}
