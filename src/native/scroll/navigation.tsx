import { useEffect, useMemo, useRef, useState } from 'react'
import type { RefObject } from 'react'
import { I18nManager, Platform, View } from 'react-native'
import type { LayoutRectangle, NativeScrollEvent } from 'react-native'
import { SCROLL_SNAP_DESCRIPTOR, SCROLL_SPY_DESCRIPTOR, SMOOTH_SCROLL_DESCRIPTOR } from '../../shared/scroll/mechanics.js'
import { highestReachedIndex, nearestSnapIndex, offsetTopPixels, snapOffset } from '../../shared/scroll/navigation.js'
import type { SnapAlign } from '../../shared/scroll/navigation.js'
import type { ResolvedEffect } from '../compile/resolve.js'
import type { CompiledDeclaration } from '../compile/types.js'
import type { KuiParts } from '../renderers.js'
import type { ScrollRef } from './ScrollView.js'

export interface NavigationTrack {
  snap?: { axis: 'x' | 'y'; align: SnapAlign }
  spy?: string
  scrollTo?: 'smooth' | 'auto'
}

export interface ScrollNavigationInputs {
  /** A new request jumps once. Mark mirrored onActiveSectionChange values as echoes. */
  scrollToSection?: Readonly<{ key: string; echo?: true }>
  /** Reports the current section key, or null before the first section is reached. */
  onActiveSectionChange?: (key: string | null) => void
}

export function prepareNavigation({ primitive, params, spec }: ResolvedEffect) {
  const navigation: NavigationTrack = {}
  const unsupported: string[] = []
  switch (primitive.id) {
    case SCROLL_SNAP_DESCRIPTOR.id:
      if (params.strictness === 'mandatory') navigation.snap = { axis: params.axis as 'x' | 'y', align: params.align as SnapAlign }
      else unsupported.push('strictness:proximity')
      unsupported.push(...['autoplay', 'pause', 'hover', 'scope'].filter((key) => Object.hasOwn(spec.params, key)))
      break
    case SCROLL_SPY_DESCRIPTOR.id:
      navigation.spy = params['offset-top']!
      unsupported.push(...['distance', 'sections', 'scope'].filter((key) => Object.hasOwn(spec.params, key)))
      break
    case SMOOTH_SCROLL_DESCRIPTOR.id:
      navigation.scrollTo = params.behavior as 'smooth' | 'auto'
      break
    default:
      return undefined
  }
  return { renderer: 'scroll-navigation' as const, style: { channels: [], navigation },
    channels: [...primitive.channels], problems: unsupported.map((key) => `"${spec.name}": ${key} is unavailable for native scroll navigation`) }
}

export function navigationProblem(track: NavigationTrack, axis: 'x' | 'y' | undefined) {
  if (!axis) return 'requires Kui.ScrollView'
  if (track.snap && track.snap.axis !== axis) return 'snap axis must match the Kui.ScrollView direction'
}

const EMPTY_SIZE = { width: 0, height: 0 }
type Size = { width: number; height: number }
type Point = { x: number; y: number }
type Section = { key: string; start: number; target: number }
type Axis = 'x' | 'y'

function useSize() {
  const [size, setSize] = useState(EMPTY_SIZE)
  return [size, (next: Size) => {
    setSize((last) => last.width === next.width && last.height === next.height ? last : next)
  }] as const
}

function sameBox(a: LayoutRectangle | undefined, b: LayoutRectangle) {
  return a?.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height
}

function useSections(parts: KuiParts | undefined) {
  const [boxes, setBoxes] = useState<ReadonlyMap<string, LayoutRectangle>>(() => new Map())
  const entries = Object.entries(parts ?? {})
  useEffect(() => {
    setBoxes((last) => {
      const kept = [...last].filter(([key]) => parts && Object.hasOwn(parts, key))
      return kept.length === last.size ? last : new Map(kept)
    })
  }, [parts])
  const children = entries.map(([key, child]) => (
    <View key={key} collapsable={false} onLayout={({ nativeEvent: { layout } }) => {
      setBoxes((last) => sameBox(last.get(key), layout) ? last : new Map(last).set(key, layout))
    }}>{child}</View>
  ))
  return { entries, boxes, children }
}

function sectionOffsets({ entries, boxes }: ReturnType<typeof useSections>, { axis, rtl, client, scrollSize, align }: {
  axis: Axis; rtl: boolean; client: number; scrollSize: number; align: SnapAlign | undefined;
}): Section[] {
  if (!client || !scrollSize) return []
  return entries.flatMap(([key]) => {
    const box = boxes.get(key)
    if (!box) return []
    const size = axis === 'x' ? box.width : box.height
    const start = rtl ? scrollSize - box.x - size : box[axis]
    return [{ key, start, target: snapOffset({ start, size, client, scrollSize }, align ?? 'start') }]
  })
}

function sectionAt(sections: Section[], position: number, line: number | undefined) {
  const index = line === undefined
    ? nearestSnapIndex(sections.map(({ target }) => target), position)
    : highestReachedIndex(sections.map(({ start }) => start), position, line)
  return sections[index]?.key ?? null
}

function useActiveSection(sections: Section[], onActive: ScrollNavigationInputs['onActiveSectionChange'], {
  initial, axis, physical, extent, line,
}: { initial: Point | undefined; axis: Axis; physical: boolean; extent: number; line: number | undefined }) {
  const offset = useRef(initial)
  const active = useRef<string | null>(undefined)
  function report() {
    if (!onActive || (sections.length === 0 && active.current === undefined)) return
    const raw = offset.current?.[axis]
    const position = physical ? extent - (raw ?? extent) : raw ?? 0
    const key = sectionAt(sections, position, line)
    if (key === active.current) return
    active.current = key
    onActive(key)
  }
  useEffect(() => { report() }, [report])
  return { observe: onActive && ((event: NativeScrollEvent) => {
    offset.current = event.contentOffset
    report()
  }) }
}

function useSectionJump(node: RefObject<ScrollRef | null>, sections: Section[], {
  request, axis, animated, physical, extent,
}: { request: ScrollNavigationInputs['scrollToSection']; axis: Axis; animated: boolean; physical: boolean; extent: number }) {
  const target = sections.find(({ key }) => key === request?.key)?.target
  const destination = physical && target !== undefined ? extent - target : target
  const handled = useRef<ScrollNavigationInputs['scrollToSection']>(undefined)
  useEffect(() => {
    if (!request || destination === undefined || handled.current === request || !node.current) return
    handled.current = request
    // Mirroring a spy result into the request should leave the scroller where it is.
    if (!request.echo) node.current.scrollTo({ [axis]: destination, animated })
  }, [animated, axis, destination, node, request])
}

function navigationGeometry(horizontal: boolean, viewport: Size, content: Size) {
  if (!horizontal) return { axis: 'y' as const, client: viewport.height, scrollSize: content.height, rtl: false, physical: false }
  const rtl = I18nManager.getConstants().isRTL
  return { axis: 'x' as const, client: viewport.width, scrollSize: content.width, rtl, physical: rtl && Platform.OS === 'android' }
}

function snapOffsets(sections: Section[], align: SnapAlign | undefined, rtl: boolean, extent: number) {
  if (!align || sections.length === 0) return undefined
  // UIKit snaps before Fabric converts events and commands to logical coordinates.
  const physical = rtl && Platform.OS === 'ios'
  return [...new Set(sections.map(({ target }) => physical ? extent - target : target))].sort((a, b) => a - b)
}

interface NavigationProps {
  parts: KuiParts | undefined
  inputs: ScrollNavigationInputs | undefined
  horizontal: boolean
  reduced: boolean
  contentOffset: Point | undefined
}

export function useScrollNavigation(node: RefObject<ScrollRef | null>, compiled: CompiledDeclaration | undefined, {
  parts, inputs, horizontal, reduced, contentOffset,
}: NavigationProps) {
  const { snap, spy, scrollTo } = useMemo(() => {
    const navigation: NavigationTrack = {}
    compiled?.steps.forEach((step) => Object.assign(navigation, step.style.navigation))
    return navigation
  }, [compiled])
  const align = reduced ? undefined : snap?.align
  const [viewport, layout] = useSize()
  const [content, contentSize] = useSize()
  const enabled = [snap, spy, scrollTo].some((value) => value !== undefined)
  const keyed = useSections(enabled ? parts : undefined)
  const geometry = navigationGeometry(horizontal, viewport, content)
  const { axis, physical } = geometry
  const extent = Math.max(0, geometry.scrollSize - geometry.client)
  const sections = sectionOffsets(keyed, { ...geometry, align })
  const line = spy === undefined ? undefined : offsetTopPixels(spy, viewport.width, viewport.height)
  const { onActiveSectionChange, scrollToSection } = inputs ?? {}
  const reports = [line, align].some((value) => value !== undefined)
  const { observe } = useActiveSection(sections, reports ? onActiveSectionChange : undefined, {
    initial: contentOffset, axis, physical, extent, line,
  })
  useSectionJump(node, sections, { request: scrollTo && scrollToSection, axis, physical, extent, animated: scrollTo === 'smooth' && !reduced })
  return { snapToOffsets: snapOffsets(sections, align, geometry.rtl, extent), viewport, layout, contentSize, observe, sections: keyed.children }
}
