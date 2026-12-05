import { Children, Fragment, isValidElement, useLayoutEffect, useRef, useState } from 'react'
import type { ReactElement, ReactNode } from 'react'
import type { ViewProps } from 'react-native'
import { useSharedValue } from 'react-native-reanimated'
import { deltaFor } from '../../shared/layout/flip.js'
import type { Box } from '../../shared/layout/flip.js'
import { clamp01 } from '../../shared/scroll/progress.js'
import { isCascadeChild, useCascade } from '../cascade.js'
import type { DecorateChild } from '../cascade.js'
import type { KuiDeclaration } from '../context.js'
import type { CompiledDeclaration, CompiledStep } from '../compile/types.js'
import type { KuiController } from '../playhead/index.js'
import type { KuiParts } from '../renderers.js'
import { displayedBox, LayoutCell, nextMove } from './flip.js'
import type { LayoutBatch, Move } from './flip.js'
import { useLayoutFrame } from './measure.js'
import { isMeasuredLayout, renderMeasuredLayout } from './size.js'
import type { LayoutInputs, Report } from './size.js'

type Item = ReactElement<Pick<ViewProps, 'style' | 'onLayout'>>

type Boxes = Map<string, Box>
type Entry = { id: string; tabKey?: string; item: Item; decorate: (paint: ReactElement) => ReactNode }
type Departure = Entry & { box: Box }

function measurable(node: ReactNode): node is Item {
  return isValidElement<Item['props']>(node) && node.type !== Fragment && typeof node.props.style !== 'function'
}

/** Infer row-major grids, including RTL and a short final row. Irregular layouts use linear ranks. */
function columnsOf(keys: string[], boxes: Boxes): number | undefined {
  const row = keys.map((key) => boxes.get(key))
  const first = row[0]
  if (!first || row.some((box) => !box || box.width <= 0 || box.height <= 0)) return undefined
  const wrap = row.findIndex((box) => Math.abs(box!.y - first.y) >= 0.5)
  const cols = wrap < 0 ? row.length : wrap
  const direction = Math.sign(row[cols - 1]!.x - first.x)
  const regular = row.every((box, i) => {
    const col = i % cols
    const start = i - col
    if (Math.abs(box!.y - row[start]!.y) >= 0.5 || Math.abs(box!.x - row[col]!.x) >= 0.5) return false
    if (col > 0) return (box!.x - row[i - 1]!.x) * direction >= 0.5
    return start === 0 || box!.y - row[start - cols]!.y >= 0.5
  })
  return regular ? cols : undefined
}

interface LayoutGroupProps {
  nodes: ReactNode
  decorate: DecorateChild
  measure: ((columns: number | null) => void) | undefined
  flip: CompiledStep | undefined
  step: number
  playhead: KuiController
  autoplay: boolean
  reportAnchor?: Report
}

type Snapshot = {
  entries: Map<string, Entry>
  leaves: Map<string, Departure>
  boxes: Boxes
  previous: Boxes
  moves: Record<string, Move>
}

function departures(state: Snapshot, entries: Map<string, Entry>, fade: boolean): Map<string, Departure> {
  const leaves = new Map<string, Departure>()
  if (!fade) return leaves
  for (const [id, entry] of [...state.leaves, ...state.entries]) {
    const box = state.previous.get(id) ?? state.leaves.get(id)?.box
    if (box && !entries.has(id)) leaves.set(id, { ...entry, box })
  }
  return leaves
}

function moveBatch(state: Snapshot, scale: boolean, progress: number): Record<string, Move> {
  const moves: Record<string, Move> = {}
  for (const [id, to] of state.boxes) {
    const prior = state.moves[id]
    const before = state.previous.get(id) ?? prior?.to
    if (before) moves[id] = nextMove(displayedBox(prior, before, progress), to, scale, undefined)
  }
  for (const [id, { box }] of state.leaves) {
    const prior = state.moves[id]
    const opacity = prior?.opacity === undefined ? 1 : clamp01(prior.opacity * (1 - progress))
    moves[id] = nextMove(displayedBox(prior, box, progress), box, true, opacity)
  }
  return moves
}

function hasMoved(state: Snapshot, scale: boolean): boolean {
  for (const [id, box] of state.boxes) {
    const before = state.previous.get(id) ?? state.moves[id]?.to
    if (before && (state.moves[id]?.opacity !== undefined || deltaFor(before, box, scale))) return true
  }
  return [...state.leaves.keys()].some((id) => state.moves[id]?.opacity === undefined)
}

function useLayoutBatch({ flip, step, playhead, autoplay, measure }: LayoutGroupProps, ranked: string[]) {
  const state = useRef<Snapshot>({ entries: new Map(), leaves: new Map(), boxes: new Map(), previous: new Map(), moves: {} }).current
  const batch = useSharedValue<LayoutBatch>({ moves: state.moves, boxes: {} })
  const [, refresh] = useState(0)
  const { samples } = playhead
  const scale = flip?.params.scale === 'true'
  const schedule = useLayoutFrame(() => {
    measure?.(columnsOf(ranked, state.boxes) ?? null)
    if (flip && hasMoved(state, scale)) {
      state.moves = moveBatch(state, scale, samples.value[step]!.progress)
      if (autoplay) playhead.restart()
      else playhead.cancel()
    }
    state.previous = new Map(state.boxes)
    batch.value = { moves: state.moves, boxes: Object.fromEntries(state.boxes) }
  })
  useLayoutEffect(() => playhead.onComplete(() => {
    if (Object.keys(state.moves).length === 0) return
    const count = state.leaves.size
    for (const id of state.leaves.keys()) {
      if (state.moves[id]?.opacity !== undefined) state.leaves.delete(id)
    }
    state.moves = {}
    batch.modify((last) => {
      'worklet'
      return { ...last, moves: {} }
    })
    if (state.leaves.size !== count) refresh((version) => version + 1)
  }), [batch, playhead, state])
  return { state, batch, schedule }
}

function tabKeysOf(nodes: ReactNode, reportAnchor: Report | undefined) {
  const keys: (string | undefined)[] = []
  if (reportAnchor) Children.forEach(nodes, (item) => {
    if (item !== null) keys.push(measurable(item) && item.key !== null ? item.key : undefined)
  })
  return keys
}

function commitEntries(state: Snapshot, entries: Map<string, Entry>, leaves: Map<string, Departure>, reportAnchor?: Report) {
  for (const [id, entry] of state.entries) {
    if (!entries.has(id) && entry.tabKey !== undefined) reportAnchor?.(entry.tabKey, undefined)
  }
  state.entries = entries
  state.leaves = leaves
  for (const id of state.boxes.keys()) if (!entries.has(id)) state.boxes.delete(id)
}

/** Keyed children share one measured layout batch and the host's existing playhead. */
function LayoutGroup(props: Readonly<LayoutGroupProps>) {
  const { nodes, decorate, measure, flip, step, playhead, reportAnchor } = props
  const rankKeys: string[] = []
  const { state, batch, schedule } = useLayoutBatch(props, rankKeys)
  const entries = new Map<string, Entry>()
  const report = (id: string, box: Box) => {
    const entry = state.entries.get(id)
    if (!entry) return
    if (entry.tabKey !== undefined) reportAnchor?.(entry.tabKey, box)
    state.boxes.set(id, box)
    schedule()
  }
  const cell = ({ id, item, decorate: paint }: Entry, pinned?: Box) => (
    <LayoutCell key={id} id={id} item={item} decorate={paint} pinned={pinned}
      report={report} batch={batch} samples={playhead.samples} step={step} scale={flip?.params.scale === 'true'} />
  )
  const children: ReactNode[] = []
  // toArray gives stable layout/cascade keys. Keep the author's key for inputs.activeKey.
  const tabKeys = tabKeysOf(nodes, reportAnchor)
  for (const [index, item] of Children.toArray(nodes).entries()) {
    const tabKey = tabKeys[index]
    const member = measure && isCascadeChild(item)
    if (member) rankKeys.push(String((item as Item).key))
    if ((!flip && !member && tabKey === undefined) || !measurable(item)) {
      children.push(decorate(item, item) ?? item)
      continue
    }
    const id = String(item.key)
    const entry: Entry = { id, tabKey, item, decorate: (paint) => decorate(item, paint) ?? paint }
    entries.set(id, entry)
    children.push(cell(entry))
  }
  const leaves = departures(state, entries, flip?.params.leave === 'fade')
  useLayoutEffect(() => {
    commitEntries(state, entries, leaves, reportAnchor)
    // Re-rank on committed key changes even when surviving frames did not move.
    if (leaves.size > 0 || (measure && (state.boxes.size > 0 || entries.size === 0))) schedule()
  })
  return <>{[...children, ...[...leaves.values()].map((entry) => cell(entry, entry.box))]}</>
}

export function useLayoutCascade(declaration: KuiDeclaration | undefined, nodes: ReactNode, data: {
  parts: KuiParts | undefined; inputs: LayoutInputs | undefined
}) {
  const [columns, setColumns] = useState<number | null>()
  const { delay, children, autoColumns, decorate } = useCascade(declaration, nodes, columns)
  const render = (bound: CompiledDeclaration | undefined, playhead: KuiController, controlled: boolean, immediate: boolean) => {
    const steps = bound?.steps ?? []
    const step = steps.findIndex((candidate) => candidate.renderer === 'flip')
    const autoplay = !controlled && immediate
    const group = autoColumns || step >= 0 ? (reportAnchor?: Report) => (
      <LayoutGroup nodes={nodes} decorate={decorate} measure={autoColumns ? setColumns : undefined}
        step={step} flip={steps[step]} playhead={playhead} autoplay={autoplay} reportAnchor={reportAnchor} />
    ) : undefined
    const effect = steps.find(isMeasuredLayout)
    if (!effect) return { children: group ? group() : children }
    return { children: renderMeasuredLayout({ effect, step: steps.indexOf(effect), playhead, autoplay },
      { ...data, children: group && effect.renderer !== 'indicator' ? group() : children, group }) }
  }
  return { delay, render }
}
