import { useMemo, useRef, useState } from 'react'
import { StyleSheet, View } from 'react-native'
import type { LayoutRectangle, ViewProps, ViewStyle } from 'react-native'
import Svg, { G, Path } from 'react-native-svg'
import { samplePathTravel } from '../../shared/path/arc-length.js'
import type { ArcLengthTable, PathTravel } from '../../shared/path/arc-length.js'
import { ANCHORS, fitPath, parseViewBox } from '../../shared/path/fit.js'
import type { Bounds } from '../../shared/path/fit.js'
import { quantity } from '../compile/styles.js'
import type { Quantity } from '../compile/styles.js'
import type { CompiledDeclaration } from '../compile/types.js'
import type { StepSample } from '../playhead/sample.js'
import { preparePathGeometry } from './geometry.js'

export interface PathTrack {
  path: string
  box: Bounds | undefined
  guide: boolean
  travel: PathTravel
}

/** These values have already been validated by the shared motion-path schema. */
export function prepareTravel(params: Record<string, string>): PathTrack | undefined {
  const box = parseViewBox(params.viewbox!)
  if (params.viewbox && !box) return undefined
  const rotate = params.rotate!
  return {
    path: params.path!.replace(/^"|"$/g, ''), box, guide: params.guide === 'true',
    travel: {
      anchor: ANCHORS[params.anchor!]!,
      from: parseFloat(params.from!) / 100, to: parseFloat(params.to!) / 100,
      rotate: rotate === 'auto' || rotate === 'reverse' ? rotate : (quantity(rotate, 'angle') as { value: Quantity }).value.value,
    },
  }
}

interface Geometry {
  table: ArcLengthTable | undefined
  warnings: string[]
}

export interface PaintedPath {
  table: ArcLengthTable
  travel: PathTravel
  width: number
  height: number
}

function fittedPath(track: PathTrack, node: LayoutRectangle, parent: LayoutRectangle | undefined) {
  if (!track.box) return track.path
  if (!parent) return undefined
  return fitPath(track.path, track.box, {
    parentWidth: parent.width, parentHeight: parent.height,
    nodeWidth: node.width, nodeHeight: node.height,
    offsetX: node.x - parent.x, offsetY: node.y - parent.y, anchor: track.travel.anchor,
  })
}

/** The absolute sibling measures the containing box without participating in its layout. */
export function usePathTravel(compiled: CompiledDeclaration | undefined, onLayout: ViewProps['onLayout'], measureParent: boolean) {
  const [node, setNode] = useState<LayoutRectangle>()
  const [parent, setParent] = useState<LayoutRectangle>()
  const cache = useRef(new Map<string, Geometry>())
  const tracks = useMemo(() => compiled?.steps.map((step) => step.style.path) ?? [], [compiled])
  const routes = useMemo(() => {
    const current = new Map<string, Geometry>()
    const warnings: string[] = []
    const guides: { step: number; d: string }[] = []
    const paths = tracks.map((track, step): PaintedPath | undefined => {
      if (!track || !node) return undefined
      const d = fittedPath(track, node, parent)
      if (d === undefined) return undefined
      let geometry = current.get(d) ?? cache.current.get(d)
      if (!geometry) {
        const messages: string[] = []
        const table = preparePathGeometry(d, { warn: (message) => messages.push(message) })
        geometry = { table, warnings: messages }
      }
      current.set(d, geometry)
      warnings.push(...geometry.warnings)
      if (!geometry.table) return undefined
      if (track.guide) guides.push({ step, d })
      return { table: geometry.table, travel: track.travel, width: node.width, height: node.height }
    })
    cache.current = current
    return { paths, warnings, guides }
  }, [tracks, node, parent])

  const overlay = measureParent || tracks.some((track) => track && (track.box || track.guide)) ? (
    <View style={StyleSheet.absoluteFill} onLayout={(event) => setParent(event.nativeEvent.layout)}
      pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {node && parent && routes.guides.length > 0 && (
        <Svg width={parent.width} height={parent.height}>
          <G transform={`translate(${node.x - parent.x} ${node.y - parent.y})`}>
            {routes.guides.map(({ step, d }) => <Path key={step} d={d} fill="none" stroke="#8793a1" />)}
          </G>
        </Svg>
      )}
    </View>
  ) : null
  return {
    paths: routes.paths, warnings: routes.warnings, overlay, node, parent,
    onLayout: measureParent || tracks.some(Boolean) ? ((event) => {
      setNode(event.nativeEvent.layout)
      onLayout?.(event)
    }) satisfies ViewProps['onLayout'] : onLayout,
  }
}

const ORIGIN = { left: 0, top: 0, center: 0.5, right: 1, bottom: 1 }

function pivotOffset(value: string | number, size: number): number {
  'worklet'
  if (typeof value === 'number') return value
  if (Object.hasOwn(ORIGIN, value)) return ORIGIN[value as keyof typeof ORIGIN] * size
  const amount = parseFloat(value)
  return value.endsWith('%') ? amount * size / 100 : amount
}

/** Keep the path pivot independent of the transform origin used by ordinary RN transforms. */
export function pathTransform(path: PaintedPath, sample: StepSample, origin: ViewStyle['transformOrigin']) {
  'worklet'
  const [first = 'center', second = 'center'] = typeof origin === 'string' ? origin.toLowerCase().trim().split(/\s+/) : origin ?? []
  const verticalFirst = first === 'top' || first === 'bottom'
  const { width, height } = path
  const pivotX = pivotOffset(verticalFirst ? second : first, width)
  const pivotY = pivotOffset(verticalFirst ? first : second, height)
  const { x, y, angle } = samplePathTravel(path.table, path.travel, { width, height, pivotX, pivotY }, {
    progress: sample.progress, direction: sample.direction!,
  })
  return [{ translateX: x }, { translateY: y }, { rotate: `${angle}deg` }]
}
