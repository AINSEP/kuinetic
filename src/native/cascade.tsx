import { Children, createContext, isValidElement, useContext, useEffect, useMemo, useRef } from 'react'
import type { ReactElement, ReactNode } from 'react'
import { resolveStaggerConfigFrom } from '../shared/stagger-config.js'
import type { StaggerConfig, StaggerGroupKeys } from '../shared/stagger-config.js'
import { staggerOffsetsMs, staggerRanks } from '../shared/stagger.js'
import { timeMs } from '../shared/timing/sequence.js'
import type { ParsedValue } from '../shared/types.js'
import { KuiContext } from './context.js'
import type { KuiDeclaration } from './context.js'

/**
 * Parent cascade. A `Kui` whose declaration hoists `cascade:`, `spread:`, `order:`, `cols:` or
 * `along:` is a stagger group, like a web element carrying those keys. Its direct children that are
 * Kui hosts with a declaration of their own take a rank in the group, in render order, so keys
 * moving, appearing or leaving re-rank them. Ranks and offsets are shared's (`staggerRanks`,
 * `staggerOffsetsMs`); this file only decides who is in the group and hands each child its delay.
 */

/** A group's resolved timing: `cascade` is the gap per unit of rank, `spread` the whole budget. */
export interface Cascade {
  config: StaggerConfig
  cascade?: number
  spread?: number
}

/** Wrap a ranked host in its delay: null while measuring, undefined outside a group. */
export type DecorateChild = (item: ReactNode, paint: ReactNode) => ReactElement | undefined

export const KuiDelayContext = createContext<number | null | undefined>(undefined)

/** What a group needs from the declaration: the five hoisted keys. */
const keysOf = ({ cascade, spread, order, cols, along }: ParsedValue): StaggerGroupKeys | undefined =>
  [cascade, spread, order, cols, along].some((key) => key !== undefined) ? { cascade, spread, order, cols, along } : undefined

/**
 * The group a declaration makes, or `undefined` when it hoists no group key. Messages (grammar
 * problems from shared or a time native cannot read) go to `warn`.
 */
export function resolveCascade(parsed: ParsedValue | undefined, warn: (message: string) => void): Cascade | undefined {
  const warnings: string[] = []
  const config = parsed ? resolveStaggerConfigFrom(keysOf(parsed), warnings) : undefined
  if (!config) return undefined
  const read = (label: string, value: string | undefined) => {
    const ms = value === undefined ? undefined : timeMs(value)
    if (value !== undefined && ms === undefined) warnings.push(`${label} "${value}" is not a plain time (like 65ms): native cannot read CSS expressions, so it is ignored`)
    return ms
  }
  const out: Cascade = { config: { ...config } }
  const cascade = read('cascade', config.step)
  const spread = read('spread', config.spread)
  if (cascade !== undefined) out.cascade = cascade
  if (spread !== undefined) out.spread = spread
  warnings.forEach(warn)
  return out
}

/** Each of `count` children's start offset in ms, through shared's ranks and offsets. */
export function cascadeDelays(
  cascade: Cascade, count: number, warn: (message: string) => void, measured?: number | null,
): number[] {
  const { config } = cascade
  const warnings: string[] = []
  const cols = config.cols === 'auto' ? measured : config.cols
  const layout = cols == null ? undefined : { cols, along: config.along }
  if (config.cols === 'auto' && measured === null) warnings.push('"cols:auto" could not infer columns: ranking over child order (give a column count)')
  const ranks = staggerRanks(count, config.from, warnings, layout)
  if (config.along && !layout && (config.cols !== 'auto' || measured === null)) warnings.push(`"along:${config.along}" needs a column count (cols:n): ranking over child order`)
  warnings.forEach(warn)
  return staggerOffsetsMs(ranks, { cascade: cascade.cascade, spread: cascade.spread })
}

/** The Kui host components (`Kui`, `Kui.Text`, `Kui.Pressable`), so a group can tell its Kui children from other nodes. */
const HOST = Symbol('kuiHost')

/** Marks a host component as a Kui host. */
export function markHost<C extends object>(component: C): C {
  return Object.assign(component, { [HOST]: true })
}

type HostProps = { fx?: unknown; 'data-kui'?: unknown; motion?: unknown }

/** A Kui host with its own declaration (a `motion` controller plays itself, so it is not ranked). */
export const isCascadeChild = (node: ReactNode): node is ReactElement<HostProps> =>
  isValidElement<HostProps>(node) && typeof node.type === 'object' && HOST in node.type &&
  (node.props.fx !== undefined || node.props['data-kui'] !== undefined) && node.props.motion === undefined

/**
 * A host's place in cascades. `delay` is the offset its own parent group gave it (`undefined`
 * outside a group). `children` has each animated one wrapped in its delay: that `delay` (so a
 * nested group starts inside its parent's beat, like web) plus its offset; without a group of its
 * own they come back untouched. Rank order is the order of `children`.
 */
export function useCascade(
  declaration: KuiDeclaration | undefined, nodes: ReactNode, measured: number | null | undefined,
): { delay: number | null | undefined; children: ReactNode; autoColumns: boolean; decorate: DecorateChild } {
  const parsed = declaration?.parsed
  const delay = useContext(KuiDelayContext)
  const base = delay ?? 0
  const { reporter } = useContext(KuiContext)
  const reported = useRef(new Set<string>())
  const cascade = useMemo(() => {
    const messages: string[] = []
    return { value: resolveCascade(parsed, (message) => messages.push(message)), messages }
  }, [parsed])
  const items = cascade.value ? Children.toArray(nodes) : []
  const keys = items.filter(isCascadeChild).map((item) => item.key)
  const count = keys.length
  const delays = useMemo(() => {
    const messages: string[] = []
    return { values: cascade.value ? cascadeDelays(cascade.value, count, (m) => messages.push(m), measured) : [], messages }
  }, [cascade, count, measured])
  useEffect(() => {
    if (!__DEV__) return
    for (const message of [...cascade.messages, ...delays.messages]) {
      if (reported.current.has(message)) continue
      reported.current.add(message)
      reporter.warn(message)
    }
  }, [cascade, delays, reporter])
  const autoColumns = cascade.value?.config.cols === 'auto'
  const pending = delay === null || (autoColumns && measured === undefined)
  const offsets = new Map(keys.map((key, rank) => [key, pending ? null : base + delays.values[rank]!]))
  const decorate: DecorateChild = (item, paint) => {
    const offset = isCascadeChild(item) ? offsets.get(item.key) : undefined
    return offset === undefined ? undefined : (
      <KuiDelayContext.Provider key={(item as ReactElement).key} value={offset}>{paint}</KuiDelayContext.Provider>
    )
  }
  return { delay, children: cascade.value && !autoColumns ? items.map((item) => decorate(item, item) ?? item) : nodes, autoColumns, decorate }
}
