import { createContext, createElement, forwardRef, isValidElement, useCallback, useContext, useEffect, useInsertionEffect, useMemo, useRef, useState } from 'react'
import type { ComponentType, ReactNode } from 'react'
import { FlatList } from 'react-native'
import type { FlatListProps, ListRenderItemInfo } from 'react-native'
import Animated from 'react-native-reanimated'
import { isOneShot, toThresholdRatio } from '../../shared/activation.js'
import { KuiContext, KuiScrollContext } from '../context.js'
import { restorePlayhead } from '../playhead/index.js'
import type { KuiController } from '../playhead/index.js'
import { useMeasureRef, useVisibility } from '../visibility.js'
import type { ScrollViewport, VisibilityOptions } from '../visibility.js'
import { ScrollSourceContext, useScrollSource } from './bindings.js'
import type { ScrollRef } from './ScrollView.js'

// Animated.FlatList substitutes its own cell renderer. Keep the native CellRendererComponent prop.
// eslint-disable-next-line sonarjs/deprecation
const AnimatedList = Animated.createAnimatedComponent(FlatList<unknown>)

export interface ViewableFlatListProps<Item> extends FlatListProps<Item> {
  /** Return the same unique key for an item even when its index changes. */
  keyExtractor: (item: Item, index: number) => string
  /** Fixed for the list's lifetime. Defaults to an item visibility threshold of 0%. */
  viewabilityConfig?: FlatListProps<Item>['viewabilityConfig']
}

type Config = NonNullable<FlatListProps<unknown>['viewabilityConfig']>

interface ListVisibility {
  live: Set<string>
  onscreen: boolean | undefined
  visible: Set<string>
  fired: Set<string>
  listeners: Set<() => void>
}

interface Row {
  key: string
  list: ListVisibility
  config: Config
  viewport: ScrollViewport | null
}

const RowContext = createContext<Row | null>(null)

function keysOf<T>(data: FlatListProps<T>['data'], keyExtractor: (item: T, index: number) => string): Set<string> {
  return new Set(Array.from(data ?? [], keyExtractor))
}

function initialConfig(config: Config | undefined): Config {
  if (config?.viewAreaCoveragePercentThreshold !== undefined) return { ...config }
  return { ...config, itemVisiblePercentThreshold: config?.itemVisiblePercentThreshold ?? 0 }
}

function useListViewability(
  list: ListVisibility, live: Set<string>, config: Config,
  { onViewableItemsChanged, viewabilityConfigCallbackPairs }: Pick<FlatListProps<unknown>, 'onViewableItemsChanged' | 'viewabilityConfigCallbackPairs'>,
) {
  const appCallback = useRef(onViewableItemsChanged)
  // RN can report viewability from componentDidUpdate, before ancestor layout effects.
  useInsertionEffect(() => {
    appCallback.current = onViewableItemsChanged
  }, [onViewableItemsChanged])
  useInsertionEffect(() => {
    list.live = live
    for (const key of list.fired) if (!live.has(key)) list.fired.delete(key)
    for (const key of list.visible) if (!live.has(key)) list.visible.delete(key)
  }, [list, live])

  const viewability = useCallback<NonNullable<FlatListProps<unknown>['onViewableItemsChanged']>>((info) => {
    list.visible = new Set(info.viewableItems.map(({ key }) => key).filter((key) => list.live.has(key)))
    list.listeners.forEach((read) => read())
    appCallback.current?.(info)
  }, [list])
  const [pairs] = useState(() => viewabilityConfigCallbackPairs && [
    { viewabilityConfig: config, onViewableItemsChanged: viewability }, ...viewabilityConfigCallbackPairs,
  ])
  return { pairs, viewability }
}

export const ViewableFlatList = forwardRef<FlatList<unknown>, ViewableFlatListProps<unknown>>(function ViewableFlatList({
  data, keyExtractor, renderItem, ListItemComponent, onViewableItemsChanged, viewabilityConfig, viewabilityConfigCallbackPairs, onLayout, onScroll, onContentSizeChange, scrollEventThrottle = 16, ...props
}, ref) {
  const viewport = useContext(KuiScrollContext)
  const [config] = useState(() => initialConfig(viewabilityConfig))
  const live = useMemo(() => keysOf(data, keyExtractor), [data, keyExtractor])
  const [list] = useState<ListVisibility>(() => ({ live, onscreen: undefined, visible: new Set(), fired: new Set(), listeners: new Set() }))
  const { node, attach } = useMeasureRef(ref)
  const invalidate = useListVisibility(node, list)
  const { source, events, layout, contentSize } = useScrollSource({ ...props, onScroll })
  const attachSource = useCallback((value: FlatList<unknown> | null) => {
    source.ref(value as unknown as ScrollRef | null)
    return attach(value)
  }, [source.ref, attach])
  const { pairs, viewability } = useListViewability(list, live, config, { onViewableItemsChanged, viewabilityConfigCallbackPairs })
  const renderRow = useCallback((info: ListRenderItemInfo<unknown>) => {
    const key = keyExtractor(info.item, info.index)
    let child: ReactNode
    if (isValidElement(ListItemComponent)) child = ListItemComponent
    else if (ListItemComponent) child = createElement(ListItemComponent as ComponentType<ListRenderItemInfo<unknown>>, info)
    else child = renderItem?.(info)
    return <ListRow key={key} rowKey={key} list={list} config={config} viewport={viewport}>{child}</ListRow>
  }, [keyExtractor, ListItemComponent, renderItem, list, config, viewport])

  return (
    <ScrollSourceContext.Provider value={source}>
      <AnimatedList
        {...props} ref={attachSource} scrollEventThrottle={scrollEventThrottle}
        {...events}
        onLayout={(event) => {
          layout(event)
          invalidate()
          onLayout?.(event)
        }}
        onContentSizeChange={(width, height) => {
          contentSize(width, height)
          onContentSizeChange?.(width, height)
        }}
        data={data} keyExtractor={keyExtractor}
        renderItem={renderRow} viewabilityConfig={config}
        onViewableItemsChanged={pairs ? undefined : viewability} viewabilityConfigCallbackPairs={pairs}
      />
    </ScrollSourceContext.Provider>
  )
})

function useListVisibility(node: ReturnType<typeof useMeasureRef<FlatList<unknown>>>['node'], list: ListVisibility) {
  const scroll = useMemo(() => ({
    get current() { return node.current?.getNativeScrollRef() ?? null },
  }), [node])
  const [onscreen, setOnscreen] = useState<boolean>()
  const invalidate = useVisibility(scroll, {
    active: true, spec: undefined, threshold: undefined, onVisibility: setOnscreen,
  })
  useEffect(() => {
    list.onscreen = onscreen
    list.listeners.forEach((read) => read())
  }, [list, onscreen])
  return invalidate
}

function ListRow({ rowKey, list, config, viewport, children }: Omit<Row, 'key'> & {
  rowKey: string
  children: ReactNode
}) {
  const row = useMemo(() => ({ key: rowKey, list, config, viewport }), [rowKey, list, config, viewport])
  return <RowContext.Provider value={row}>{children}</RowContext.Provider>
}

function thresholdWarning(config: Config, threshold: string): string | undefined {
  const coverage = config.viewAreaCoveragePercentThreshold ?? 0
  if (coverage !== 0) return 'Kui.FlatList row visibility requires an itemVisiblePercentThreshold to match the row threshold'
  const percent = config.itemVisiblePercentThreshold ?? 0
  if (Math.abs(toThresholdRatio(threshold) - percent / 100) > Number.EPSILON) {
    return `Kui.FlatList row threshold "${threshold}" differs from the list's ${percent}% item visibility threshold`
  }
}

function visibleInList({ list, key }: Row): boolean | undefined {
  if (!list.live.has(key)) return undefined
  return list.onscreen && list.visible.has(key)
}

/** Drive the row's observed declaration from RN viewability when it is the nearest visibility source. */
export function useRowVisibility({ active, spec, threshold = '0%', edge, playhead, onVisibility }: VisibilityOptions & { playhead: KuiController }): boolean {
  const context = useContext(RowContext)
  const viewport = useContext(KuiScrollContext)
  const row = context?.viewport === viewport ? context : null
  const { focused, reporter } = useContext(KuiContext)
  const observed = spec !== undefined || onVisibility !== undefined
  const delivery = useMemo(() => ({
    inside: false, spent: false,
    once: spec && isOneShot(spec) ? spec.names[0] : undefined,
    // Sibling hosts mounted together get the same entering edge, even if RN already reported it.
    retained: row?.list.fired.has(row.key),
  }), [row, spec, playhead])

  useEffect(() => {
    if (!__DEV__ || !row || !observed) return
    const message = thresholdWarning(row.config, threshold)
    if (message) reporter.warn(message)
  }, [row, observed, spec, threshold, reporter])

  const observedRow = active && observed ? row : null
  useEffect(() => {
    if (!observedRow) return
    const { once } = delivery
    if (once && delivery.retained) {
      delivery.retained = false
      delivery.spent = true
      restorePlayhead(playhead)
    }
    if (!focused || (delivery.spent && !onVisibility)) return
    const { list, key } = observedRow
    const read = () => {
      const inside = visibleInList(observedRow)
      onVisibility?.(inside)
      if (inside === undefined || !spec || delivery.spent || inside === delivery.inside) return
      delivery.inside = inside
      const crossed = inside ? 'enter' : 'leave'
      if (once === crossed) {
        delivery.spent = true
        list.fired.add(key)
        if (!onVisibility) list.listeners.delete(read)
      }
      edge!(crossed)
    }
    list.listeners.add(read)
    read()
    return () => {
      list.listeners.delete(read)
      onVisibility?.(undefined)
    }
  }, [observedRow, spec, focused, delivery, edge, playhead, onVisibility])
  return row !== null
}
