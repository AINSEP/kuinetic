import { useContext, useLayoutEffect } from 'react'
import type { ReactElement } from 'react'
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler'
import type { PanGestureConfig } from 'react-native-gesture-handler'
import type { SharedValue } from 'react-native-reanimated'
import { scheduleOnUI } from 'react-native-worklets'
import type { DragRange } from '../../shared/gesture/drag.js'
import type { Axis } from '../../shared/gesture/math.js'
import { KuiScrollContext } from '../context.js'
import type { ScrollViewport } from '../visibility.js'
import { movePan, REST_PAN, settlePan } from './pan.js'
import type { PanOptions, PanState } from './pan.js'

const SLOP: [number, number] = [-4, 4]

function directionConfig(axis: Axis, viewport: ScrollViewport | null): PanGestureConfig {
  if (axis === 'x') return {
    activeOffsetX: SLOP, ...(viewport?.horizontal === false && { failOffsetY: SLOP, block: viewport.gesture }),
  }
  if (axis === 'y') return {
    activeOffsetY: SLOP, ...(viewport?.horizontal === true && { failOffsetX: SLOP, block: viewport.gesture }),
  }
  return { minDistance: SLOP[1] }
}

interface PanProps {
  options: PanOptions
  range: DragRange | undefined
  state: SharedValue<PanState>
  active: boolean
  testID?: string
  children: ReactElement
}

export function PanGesture({ options, range, state, active, testID, children }: Readonly<PanProps>) {
  const viewport = useContext(KuiScrollContext)
  useLayoutEffect(() => () => {
    state.value = REST_PAN
  }, [options, state])
  useLayoutEffect(() => {
    if (!range) return
    scheduleOnUI(() => {
      'worklet'
      const current = state.value
      if (!current.pickup) state.value = settlePan(current, [], range)
    })
  }, [range, state])

  const config: PanGestureConfig = {
    testID,
    enabled: active && (!options.bounded || range !== undefined),
    onActivate: () => {
      'worklet'
      const { offset } = state.value
      state.value = { offset, pickup: offset, axis: options.axis }
    },
    onUpdate: ({ translationX, translationY, velocityX, velocityY }) => {
      'worklet'
      state.value = movePan(state.value, { dx: translationX, dy: translationY, vx: velocityX, vy: velocityY }, options, range)
    },
    onFinalize: () => {
      'worklet'
      const current = state.value
      if (current.pickup) state.value = settlePan(current, options.detents, range)
    },
  }
  // The Worklets plugin rejects spreads in gesture hook config literals.
  Object.assign(config, directionConfig(options.axis, viewport))
  const pan = usePanGesture(config)
  return <GestureDetector gesture={pan}>{children}</GestureDetector>
}
