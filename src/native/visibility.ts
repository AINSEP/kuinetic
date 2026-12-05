import { useCallback, useContext, useLayoutEffect, useMemo, useRef } from 'react'
import type { Ref, RefObject } from 'react'
import { Dimensions, StyleSheet } from 'react-native'
import type { LayoutRectangle, StyleProp, ViewStyle } from 'react-native'
import type { NativeGesture } from 'react-native-gesture-handler'
import { isOneShot, toThresholdRatio } from '../shared/activation.js'
import type { ActivationSpec } from '../shared/activation.js'
import type { Director } from './activation.js'
import { KuiContext, KuiScrollContext } from './context.js'

export type Measurable = { measureInWindow(callback: (x: number, y: number, width: number, height: number) => void): void }

export interface ScrollViewport {
  node: RefObject<Measurable | null>
  parent: ScrollViewport | null
  horizontal?: boolean
  gesture?: NativeGesture
}

/** Keep the measured node current and forward each native ref attachment. */
export function useMeasureRef<T>(ref: Ref<T>) {
  const node = useRef<T>(null)
  const attach = useCallback((value: T | null) => {
    node.current = value
    if (typeof ref !== 'function') {
      if (ref) ref.current = value
      return
    }
    const cleanup = ref(value)
    if (typeof cleanup === 'function') return () => {
      node.current = null
      cleanup()
    }
  }, [ref])
  return { node, attach }
}

function intersection(a: LayoutRectangle, b: LayoutRectangle): LayoutRectangle {
  const x = Math.max(a.x, b.x)
  const y = Math.max(a.y, b.y)
  return {
    x, y,
    width: Math.max(0, Math.min(a.x + a.width, b.x + b.width) - x),
    height: Math.max(0, Math.min(a.y + a.height, b.y + b.height) - y),
  }
}

function measure(node: Measurable, read: (box: LayoutRectangle) => void): void {
  node.measureInWindow((x, y, width, height) => read({ x, y, width, height }))
}

interface Observation {
  node: RefObject<Measurable | null>
  viewport: ScrollViewport | null
  read: (box: LayoutRectangle, clip: LayoutRectangle) => void
  version: number
}

const observations = new Set<Observation>()
const dirty = new Set<Observation>()
let pendingFrame: { id: number } | undefined
let windowSubscription: ReturnType<typeof Dimensions.addEventListener> | undefined

function invalidate(observation: Observation): void {
  dirty.add(observation)
  if (pendingFrame) return
  const frame = {
    id: globalThis.requestAnimationFrame(() => {
      if (pendingFrame !== frame) return
      pendingFrame = undefined
      flush()
    }),
  }
  pendingFrame = frame
}

function invalidateWindow(): void {
  for (const observation of observations) invalidate(observation)
}

/** Library scroll ancestors invalidate window-space touch and preview anchors. A plain RN scroller
 * doesn't publish offsets here. Nested Kui scroll viewports also move, but only the nearest one clips. */
export function invalidateViewport(viewport: ScrollViewport): void {
  for (const observation of observations) {
    for (let ancestor = observation.viewport; ancestor; ancestor = ancestor.parent) {
      if (ancestor !== viewport) continue
      invalidate(observation)
      break
    }
  }
}

function watch(observation: Observation): () => void {
  observations.add(observation)
  windowSubscription ??= Dimensions.addEventListener('change', invalidateWindow)
  invalidate(observation)
  return () => {
    if (!observations.delete(observation)) return
    dirty.delete(observation)
    if (dirty.size === 0 && pendingFrame) {
      const { id } = pendingFrame
      pendingFrame = undefined
      globalThis.cancelAnimationFrame(id)
    }
    if (observations.size > 0) return
    windowSubscription!.remove()
    windowSubscription = undefined
  }
}

function measureHost(observation: Observation): (clip: LayoutRectangle) => void {
  const version = ++observation.version
  const node = observation.node.current
  const current = () => observations.has(observation) && observation.version === version && observation.node.current === node
  return (clip) => {
    if (!node || !current()) return
    measure(node, (box) => {
      if (current()) observation.read(box, clip)
    })
  }
}

/** Read each dirty host and each of its scroll viewports at most once per frame. */
function flush(): void {
  const groups = new Map<ScrollViewport | null, ReturnType<typeof measureHost>[]>()
  for (const observation of dirty) {
    const key = observation.viewport
    const group = groups.get(key) ?? []
    group.push(measureHost(observation))
    groups.set(key, group)
  }
  dirty.clear()
  const { width, height } = Dimensions.get('window')
  const screen = { x: 0, y: 0, width, height }
  for (const [viewport, group] of groups) {
    if (!viewport) {
      group.forEach((read) => read(screen))
      continue
    }
    const node = viewport.node.current
    if (node) measure(node, (box) => {
      if (viewport.node.current !== node) return
      const clip = intersection(screen, box)
      group.forEach((read) => read(clip))
    })
  }
}

export interface VisibilityOptions {
  active: boolean
  spec: ActivationSpec | undefined
  threshold: string | undefined
  edge?: Director['edge']
  onBounds?: (box: LayoutRectangle) => void
  onVisibility?: (inside: boolean | undefined) => void
}

/** Keep the last edge while unfocused, and remeasure on refocus before delivering anything. */
export function useVisibility(node: RefObject<Measurable | null>, { active, spec, threshold, edge, onVisibility, onBounds }: VisibilityOptions) {
  const { focused } = useContext(KuiContext)
  const viewport = useContext(KuiScrollContext)
  const watching = useRef<Observation>(undefined)
  const continuous = onVisibility || onBounds
  const delivery = useMemo(() => {
    if (!spec && !onVisibility && !onBounds) return undefined
    return { inside: false, spent: false, once: spec && isOneShot(spec) ? spec.names[0] : undefined, ratio: toThresholdRatio(threshold ?? '0%') }
  }, [spec, threshold, edge, onVisibility, onBounds])

  useLayoutEffect(() => {
    if (!delivery || !active || !focused || (delivery.spent && !continuous)) return
    const observation: Observation = { node, viewport, version: 0, read }
    const release = watch(observation)
    watching.current = observation
    function read(box: LayoutRectangle, clip: LayoutRectangle) {
      onBounds?.(box)
      const state = delivery!
      const overlap = intersection(box, clip)
      const area = overlap.width * overlap.height
      const inside = area > 0 && area >= box.width * box.height * state.ratio
      onVisibility?.(inside)
      if (!spec || state.spent || inside === state.inside) return
      state.inside = inside
      const crossed = inside ? 'enter' : 'leave'
      if (state.once === crossed) {
        state.spent = true
        if (!continuous) {
          watching.current = undefined
          release()
        }
      }
      edge!(crossed)
    }
    return () => {
      watching.current = undefined
      release()
      onVisibility?.(undefined)
    }
  }, [active, delivery, edge, focused, node, viewport, spec, onVisibility, onBounds, continuous])

  return useCallback(() => {
    if (watching.current) invalidate(watching.current)
  }, [])
}

// Parent-facing layout belongs on the stable box. Content layout and paint stay on the host.
const OUTER_STYLE = new Set([
  'alignSelf', 'aspectRatio', 'display', 'position', 'width', 'height', 'minWidth', 'maxWidth', 'minHeight', 'maxHeight',
  'top', 'right', 'bottom', 'left', 'start', 'end', 'flex', 'flexBasis', 'flexGrow', 'flexShrink', 'zIndex',
])

export function visibilityStyles(authored: StyleProp<object>) {
  const outer: Record<string, unknown> = {}
  const inner: Record<string, unknown> = { flexGrow: 1, flexShrink: 1 }
  for (const [key, value] of Object.entries(StyleSheet.flatten(authored) ?? {})) {
    const layer = OUTER_STYLE.has(key) || key.startsWith('margin') || key.startsWith('inset') ? outer : inner
    layer[key] = value
  }
  return { outer: outer as ViewStyle, inner: inner as ViewStyle }
}
