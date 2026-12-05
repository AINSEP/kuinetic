import { Children, Fragment, cloneElement, isValidElement, useCallback, useLayoutEffect, useRef, useState } from 'react'
import type { ReactElement, ReactNode } from 'react'
import { View } from 'react-native'
import type { LayoutChangeEvent, ViewProps } from 'react-native'
import Animated, { interpolate, useAnimatedStyle, useSharedValue } from 'react-native-reanimated'
import { nestedFrame } from '../../shared/layout/flip.js'
import type { Box } from '../../shared/layout/flip.js'
import { indicatorPlacement } from '../../shared/layout/indicator.js'
import { sizeAxisFor } from '../../shared/layout/size.js'
import type { CompiledStep } from '../compile/types.js'
import type { KuiController, StepSample } from '../playhead/index.js'
import type { KuiParts } from '../renderers.js'
import { useLayoutFrame } from './measure.js'

export interface LayoutInputs {
  /** Controlled state for accordion-height and expand-to-modal. Defaults to closed. */
  open?: boolean
  /** React key of the direct child followed by tab-indicator-slide. */
  activeKey?: string
}

interface LayoutProps {
  playhead: KuiController
  step: number
  autoplay: boolean
}

type Boxes = ReadonlyMap<string, Box>
export type Report = (id: string, box: Box | undefined) => void
type Target = Box & { closed?: true }
type Motion = { from: Box; to: Target; travels: boolean }
type MeasuredStep = CompiledStep & { renderer: 'accordion' | 'expand' | 'indicator' }
const ZERO: Box = { x: 0, y: 0, width: 0, height: 0 }

export function isMeasuredLayout(step: CompiledStep): step is MeasuredStep {
  return step.renderer === 'accordion' || step.renderer === 'expand' || step.renderer === 'indicator'
}

function sameBox(a: Box, b: Box): boolean {
  return a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height
}

function progressAt(samples: StepSample[], step: number): number {
  'worklet'
  return samples[step]?.progress ?? 0
}

/** Capture the displayed box before a new destination resets the declaration clock. */
function useMeasuredMotion({ playhead, step, autoplay }: LayoutProps, target: (boxes: Boxes) => Target | undefined) {
  const boxes = useRef(new Map<string, Box>()).current
  const previous = useRef<Motion | null>(null)
  const motion = useSharedValue<Motion | null>(null)
  const [ready, setReady] = useState(false)
  const { samples } = playhead
  const schedule = useLayoutFrame(() => {
    const to = target(boxes)
    const last = previous.current
    if (!to) {
      if (last) {
        motion.value = previous.current = null
        setReady(false)
      }
      return
    }
    if (last && sameBox(last.to, to) && last.to.closed === to.closed) return
    const from = last ? nestedFrame(last.from, last.to, progressAt(samples.value, step)) : to
    motion.value = previous.current = { from, to, travels: !sameBox(from, to) }
    setReady(true)
    if (last) {
      if (autoplay) playhead.restart()
      else playhead.cancel()
    }
  })
  useLayoutEffect(schedule)
  const report = useCallback<Report>((id, box) => {
    if (box) boxes.set(id, box)
    else boxes.delete(id)
    schedule()
  }, [boxes, schedule])
  return { motion, report, samples, ready }
}

function useLayoutReport(id: string, report: Report): (event: LayoutChangeEvent) => void {
  const mounted = useRef(false)
  useLayoutEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      report(id, undefined)
    }
  }, [id, report])
  return (event) => {
    if (mounted.current) report(id, event.nativeEvent.layout)
  }
}

function between(from: number, to: number, progress: number): number {
  'worklet'
  return interpolate(progress, [0, 1], [from, to])
}

function Accordion({ content, open, width, ...layout }: Readonly<LayoutProps & {
  content: ReactNode; open: boolean; width: boolean
}>) {
  const axis = sizeAxisFor(width)
  const { motion, report, samples } = useMeasuredMotion(layout, (boxes) => {
    const natural = boxes.get('content')
    return natural && { ...ZERO, [axis]: open ? natural[axis] : 0 }
  })
  const onLayout = useLayoutReport('content', report)
  const { step } = layout
  const paint = useAnimatedStyle(() => {
    'worklet'
    const current = motion.value
    if (!current) return { [axis]: open ? undefined : 0 }
    return { [axis]: Math.max(0, between(current.from[axis], current.to[axis], progressAt(samples.value, step))) }
  })
  return (
    <Animated.View style={[{ overflow: 'hidden', flexDirection: width ? 'row' : 'column' }, paint]}
      pointerEvents={open ? 'auto' : 'none'} accessibilityElementsHidden={!open}
      importantForAccessibility={open ? 'auto' : 'no-hide-descendants'}>
      <View collapsable={false} onLayout={onLayout} style={{ flexShrink: 0 }}>{content}</View>
    </Animated.View>
  )
}

function TabAnchor({ item, id, report }: Readonly<{
  item: ReactElement<Pick<ViewProps, 'onLayout'>>; id: string; report: Report
}>) {
  const measure = useLayoutReport(id, report)
  return cloneElement(item, { onLayout: (event: LayoutChangeEvent) => {
    measure(event)
    item.props.onLayout?.(event)
  } })
}

function Indicator({ children, group, indicator, activeKey, ...layout }: Readonly<LayoutProps & {
  children: ReactNode; group?: (report: Report) => ReactNode; indicator: ReactNode; activeKey: string | undefined
}>) {
  const { motion, report, samples, ready } = useMeasuredMotion(layout, (boxes) => {
    const anchor = activeKey === undefined ? undefined : boxes.get(activeKey)
    if (!anchor || anchor.width <= 0) return undefined
    const { shift } = indicatorPlacement({ left: anchor.x, width: anchor.width }, 0)
    return { ...ZERO, x: shift, width: anchor.width }
  })
  const { step } = layout
  const paint = useAnimatedStyle(() => {
    'worklet'
    const current = motion.value
    if (!current) return { opacity: 0 }
    const progress = progressAt(samples.value, step)
    return { opacity: 1, width: Math.max(0, between(current.from.width, current.to.width, progress)),
      transform: [{ translateX: between(current.from.x, current.to.x, progress) }] }
  })
  return (
    <>
      {group ? group(report) : Children.map(children, (item) => {
        if (!isValidElement<Pick<ViewProps, 'onLayout'>>(item) || item.key === null || item.type === Fragment) return <>{item}</>
        return <TabAnchor item={item} id={item.key} report={report} />
      })}
      {ready && (
        <Animated.View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
          style={[{ position: 'absolute', left: 0, bottom: 0 }, paint]}>{indicator}</Animated.View>
      )}
    </>
  )
}

function positiveArea(box: Box | undefined): box is Box {
  return box !== undefined && box.width > 0 && box.height > 0
}

function Expansion({ anchor, destination, open, scale, ...layout }: Readonly<LayoutProps & {
  anchor: ReactNode; destination: ReactNode; open: boolean; scale: boolean
}>) {
  const base = useSharedValue<Box>(ZERO)
  const [height, setHeight] = useState(0)
  const { motion, report, samples, ready } = useMeasuredMotion(layout, (boxes) => {
    const start = boxes.get('anchor')
    const end = boxes.get('destination')
    if (!positiveArea(start) || !positiveArea(end)) return undefined
    base.value = end
    setHeight(end.height)
    if (open) return end
    return { ...(scale ? start : { ...start, width: end.width, height: end.height }), closed: true }
  })
  const measureAnchor = useLayoutReport('anchor', report)
  const measureDestination = useLayoutReport('destination', report)
  const interactive = open && ready
  const { step } = layout
  const paint = useAnimatedStyle(() => {
    'worklet'
    const current = motion.value
    if (!current) return { opacity: 0 }
    const progress = progressAt(samples.value, step)
    const { from, to } = current
    const end = base.value
    if (to.closed && (progress >= 1 || !current.travels)) return { opacity: 0 }
    return {
      opacity: 1,
      transform: [
        { translateX: between(from.x, to.x, progress) - end.x },
        { translateY: between(from.y, to.y, progress) - end.y },
        { scaleX: between(from.width, to.width, progress) / end.width },
        { scaleY: between(from.height, to.height, progress) / end.height },
      ],
    }
  })
  return (
    <View style={{ minHeight: interactive ? height : undefined }}>
      <View collapsable={false} onLayout={measureAnchor} style={{ alignSelf: 'flex-start' }}
        accessibilityElementsHidden={interactive} importantForAccessibility={interactive ? 'no-hide-descendants' : 'auto'}>{anchor}</View>
      <View collapsable={false} pointerEvents="box-none" onLayout={measureDestination}
        style={{ position: 'absolute', left: 0, right: 0, top: 0, zIndex: 1 }}>
        <Animated.View pointerEvents={interactive ? 'auto' : 'none'} accessibilityViewIsModal={interactive}
          accessibilityElementsHidden={!interactive} importantForAccessibility={interactive ? 'auto' : 'no-hide-descendants'}
          style={[{ transformOrigin: '0px 0px' }, paint]}>{destination}</Animated.View>
      </View>
    </View>
  )
}

export function renderMeasuredLayout(layout: LayoutProps & { effect: MeasuredStep }, data: {
  children: ReactNode; parts: KuiParts | undefined; inputs: LayoutInputs | undefined; group?: (report: Report) => ReactNode
}): ReactElement {
  const { effect, ...timing } = layout
  const { children, parts, inputs, group } = data
  const open = inputs?.open === true
  switch (effect.renderer) {
    case 'accordion':
      return <>{children}<Accordion {...timing} content={parts!.content} open={open} width={effect.params.axis === 'width'} /></>
    case 'expand':
      return <>{children}<Expansion {...timing} anchor={parts!.anchor} destination={parts!.destination}
        open={open} scale={effect.params.scale === 'true'} /></>
    case 'indicator':
      return <Indicator {...timing} group={group} indicator={parts!.indicator} activeKey={inputs?.activeKey}>{children}</Indicator>
  }
}
