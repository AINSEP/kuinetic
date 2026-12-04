import { clampTo, measureRange, nearestStop, parseDetents, parsePeriods, project, unboundedRange } from '../../shared/gesture/drag.js'
import type { DragAxis, DragPoint, DragRange } from '../../shared/gesture/drag.js'
import { applyAxis, dominantAxis, resist } from '../../shared/gesture/math.js'
import type { Axis, GestureVector } from '../../shared/gesture/math.js'
import { springConfigFrom } from '../../shared/spring.js'
import type { SpringConfig } from '../../shared/spring.js'
import type { LayoutRectangle } from 'react-native'

export interface PanOptions {
  axis: Axis
  dominant: boolean
  bounded: boolean
  bounds: number
  resistance: number
  periods: DragPoint
  detents: number[]
  release: { returns: boolean; inertia: boolean; momentum: number; spring: SpringConfig } | undefined
}

function releaseOptions(params: Record<string, string>): PanOptions['release'] {
  const returns = params.return === 'true'
  const inertia = params.inertia === 'true' && params.return !== 'edge'
  if (!returns && !inertia && params.return !== 'edge') return
  return {
    returns, inertia, momentum: Number(params.momentum),
    spring: springConfigFrom((name) => Number(params[name])),
  }
}

export function preparePan(params: Record<string, string>) {
  const { stops, valid: validStops } = parseDetents(params.detents!)
  const { periods, valid: validPeriods } = parsePeriods(params.wrap!)
  const problems: string[] = []
  if (!validStops) problems.push('detents needs space-separated pixel numbers')
  if (!validPeriods) problems.push('wrap needs one or two positive pixel periods')
  if (params.limits && params.limits !== 'parent') problems.push('limits only supports "parent" on native')
  // Use the positive limit at zero tension so the shared projection stays finite on the edge.
  const resistance = Math.max(Number.EPSILON, Number(params.resistance))
  if (params.return === 'edge' && params.limits !== 'parent') problems.push('return:edge needs limits:parent')
  const pan: PanOptions = {
    axis: params.axis as Axis, dominant: params.lock === 'dominant', bounded: params.limits === 'parent',
    bounds: Number(params.bounds), resistance, periods, detents: validStops ? stops : [],
    release: releaseOptions(params),
  }
  return { pan, problems }
}

/** Both layout rectangles are in the parent's space, before the animated layer's transform. */
export function panRange(node: LayoutRectangle, parent: LayoutRectangle, axis: Axis): DragRange {
  return measureRange({
    outer: { left: parent.x, top: parent.y, width: parent.width, height: parent.height },
    host: { left: node.x, top: node.y, right: node.x + node.width, bottom: node.y + node.height },
    box: { offsetWidth: parent.width, offsetHeight: parent.height, clientLeft: 0, clientTop: 0,
      clientWidth: parent.width, clientHeight: parent.height },
    displayed: { x: 0, y: 0 },
  }, unboundedRange(), axis)
}

export interface PanState {
  offset: DragPoint
  pickup?: DragPoint
  axis: Axis
  target?: DragPoint
}

export const REST_PAN: PanState = { offset: { x: 0, y: 0 }, axis: 'both' }

export function movePan(state: PanState, vector: GestureVector, options: PanOptions, range: DragRange | undefined): PanState {
  'worklet'
  if (!state.pickup) return state
  const lock = options.dominant && state.axis === 'both'
  if (lock && Math.hypot(vector.dx, vector.dy) === 0) return state
  const axis = lock ? dominantAxis(vector) : state.axis
  const { dx, dy } = applyAxis(vector, axis)
  const bounds = range ? 0 : options.bounds
  const { x, y } = state.pickup
  return { ...state, axis, offset: {
    x: axis === 'y' ? x : resist(x + dx, bounds, options.resistance),
    y: axis === 'x' ? y : resist(y + dy, bounds, options.resistance),
  } }
}

export function settlePan(state: PanState, stops: number[], range?: DragRange): PanState {
  'worklet'
  const { axis, offset } = state
  const x = axis === 'y' ? offset.x : nearestStop(stops, offset.x)
  const y = axis === 'x' ? offset.y : nearestStop(stops, offset.y)
  return { axis, offset: range ? { x: clampTo(x, range.x), y: clampTo(y, range.y) } : { x, y } }
}

function displayOffset(value: number, key: DragAxis, options: PanOptions, range: DragRange | undefined) {
  'worklet'
  const limits = range && { range: range[key], reach: options.bounds || 80, resistance: options.resistance }
  return project(value, { period: options.periods[key], limits })
}

export function panTransform(state: PanState, options: PanOptions, range: DragRange | undefined) {
  'worklet'
  const { axis } = options
  const { x, y } = state.offset
  const transform: object[] = []
  if (axis !== 'y') transform.push({ translateX: displayOffset(x, 'x', options, range) })
  if (axis !== 'x') transform.push({ translateY: displayOffset(y, 'y', options, range) })
  return transform
}
