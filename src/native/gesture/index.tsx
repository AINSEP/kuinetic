import { useContext, useLayoutEffect, useMemo, useRef } from 'react'
import type { ReactElement } from 'react'
import { GestureDetector, GestureStateManager, useCompetingGestures, useLongPressGesture, useManualGesture, usePanGesture, useSimultaneousGestures } from 'react-native-gesture-handler'
import type { GestureTouchEvent, PanGestureConfig } from 'react-native-gesture-handler'
import { useSharedValue } from 'react-native-reanimated'
import type { SharedValue } from 'react-native-reanimated'
import { scheduleOnRN, scheduleOnUI } from 'react-native-worklets'
import type { DragRange } from '../../shared/gesture/drag.js'
import { applyAxis, swipeDirection } from '../../shared/gesture/math.js'
import type { Axis, Direction } from '../../shared/gesture/math.js'
import { KuiContext, KuiScrollContext } from '../context.js'
import { useDevice } from '../device.js'
import { simulationTouchEvents } from '../simulation.js'
import type { SimulationTouch } from '../simulation.js'
import { useTouchGesture } from '../interaction/touch.js'
import type { ScrollViewport } from '../visibility.js'
import { movePan, REST_PAN, settlePan } from './pan.js'
import type { PanOptions, PanState } from './pan.js'
import { finishRelease, releasePan } from './release.js'
import type { KuiInputs, ReleaseRuntime, SwipeOptions } from './release.js'

const SLOP: [number, number] = [-4, 4]

export function directionConfig(axis: Axis, viewport: ScrollViewport | null): PanGestureConfig {
  if (axis === 'x') return {
    activeOffsetX: SLOP, ...(viewport?.horizontal === false && { failOffsetY: SLOP, block: viewport.gesture }),
  }
  if (axis === 'y') return {
    activeOffsetY: SLOP, ...(viewport?.horizontal === true && { failOffsetX: SLOP, block: viewport.gesture }),
  }
  return { minDistance: SLOP[1] }
}

interface GestureProps {
  options: PanOptions | undefined
  swipe: SwipeOptions | undefined
  hold: number | undefined
  range: DragRange | undefined
  state: SharedValue<PanState>
  active: boolean
  inputs: KuiInputs | undefined
  simulationTouch?: SharedValue<SimulationTouch>
  testID?: string
  touch?: Parameters<typeof useTouchGesture>[0]
  burst?: SharedValue<{ x: number; y: number } | null>
  children: ReactElement
}

function useReleaseState({ options, range, state }: GestureProps, runtime: ReleaseRuntime, reduced: boolean, enabled: boolean) {
  const { generation } = runtime
  useLayoutEffect(() => () => {
    scheduleOnUI(() => {
      'worklet'
      generation.value += 1
      state.value = REST_PAN
    })
  }, [options, generation, state])
  useLayoutEffect(() => {
    if (enabled) return
    scheduleOnUI(() => {
      'worklet'
      generation.value += 1
      const { offset, axis } = state.value
      state.value = { offset, axis }
    })
  }, [enabled, generation, state])
  useLayoutEffect(() => {
    if (!range) return
    scheduleOnUI(() => {
      'worklet'
      const current = state.value
      if (current.pickup) return
      if (current.target) {
        const target = settlePan({ axis: current.axis, offset: current.target }, [], range).offset
        state.value = { ...current, target }
      } else state.value = settlePan(current, [], range)
    })
  }, [range, state])
  useLayoutEffect(() => {
    if (!reduced) return
    scheduleOnUI(() => {
      'worklet'
      const { target } = state.value
      if (target) finishRelease(runtime, target)
    })
  }, [reduced, runtime, state])
}

function useGesturePan({ options, range, state, swipe, testID, simulationTouch }: GestureProps, runtime: ReleaseRuntime,
  { enabled, reduced, emitSwipe }: { enabled: boolean; reduced: boolean; emitSwipe: (direction: Direction) => void },
) {
  const viewport = useContext(KuiScrollContext)
  const { generation } = runtime
  const gesture = options ?? swipe
  const hasPan = Boolean(gesture ?? simulationTouch)
  const axis = gesture?.axis ?? 'both'
  const config: PanGestureConfig = {
    testID: hasPan ? testID : undefined,
    enabled: enabled && hasPan && (!options?.bounded || range !== undefined),
    onActivate: () => {
      'worklet'
      generation.value += 1
      const { offset } = state.value
      state.value = { offset, pickup: offset, axis }
    },
    onUpdate: ({ translationX, translationY, velocityX, velocityY }) => {
      'worklet'
      if (options) state.value = movePan(state.value, { dx: translationX, dy: translationY, vx: velocityX, vy: velocityY }, options)
    },
    onDeactivate: ({ translationX, translationY, velocityX, velocityY, canceled }) => {
      'worklet'
      const vector = { dx: translationX, dy: translationY, vx: velocityX, vy: velocityY }
      if (!state.value.pickup) return
      if (options) releasePan(runtime, options, range, { vector, canceled, reduced })
      else state.value = REST_PAN
      if (swipe && !canceled) {
        const direction = swipeDirection(applyAxis(vector, swipe.axis), Math.max(Number.EPSILON, swipe.velocity))
        if (direction) scheduleOnRN(emitSwipe, direction)
      }
    },
  }
  // The Worklets plugin rejects spreads in gesture hook config literals.
  Object.assign(config, directionConfig(axis, viewport), simulationTouchEvents(simulationTouch, !gesture))
  return usePanGesture(config)
}

function useGestureCallbacks({ options, swipe, hold, state, inputs }: GestureProps, enabled: boolean) {
  const generation = useSharedValue(0)
  const callbacks = useRef(inputs)
  const lifetime = useMemo(() => ({ live: false }), [options, swipe, hold, enabled])
  useLayoutEffect(() => { callbacks.current = inputs }, [inputs])
  useLayoutEffect(() => {
    lifetime.live = enabled
    return () => { lifetime.live = false }
  }, [lifetime, enabled])
  const runtime = useMemo(() => {
    const deliver = (id: number) => {
      if (lifetime.live && generation.value === id) callbacks.current?.onGestureComplete?.()
    }
    return {
      state, generation,
      complete: (id: number) => {
        'worklet'
        scheduleOnRN(deliver, id)
      },
    }
  }, [state, generation, lifetime])
  const emitSwipe = (direction: Direction) => {
    if (lifetime.live) callbacks.current?.onSwipe?.(direction)
  }
  const emitHold = () => {
    if (lifetime.live) callbacks.current?.onLongPress?.()
  }
  return { runtime, emitSwipe, emitHold }
}

function useGestureHold(hold: number | undefined, testID: string | undefined, enabled: boolean, emitHold: () => void) {
  return useLongPressGesture({
    testID,
    enabled: enabled && hold !== undefined,
    minDuration: hold,
    onActivate: () => {
      'worklet'
      scheduleOnRN(emitHold)
    },
  })
}

/** Observe local coordinates in the same native view that paints the burst, without winning the press. */
function useBurstTouch(capture: GestureProps['burst'], testID: string | undefined) {
  const sample = ({ changedTouches }: GestureTouchEvent) => {
    'worklet'
    const touch = changedTouches[0]
    if (touch) capture!.value = { x: touch.x, y: touch.y }
  }
  return useManualGesture({
    enabled: capture !== undefined, testID: capture ? testID : undefined,
    onTouchesDown: sample,
    onTouchesMove: sample,
    onTouchesUp: event => {
      'worklet'
      sample(event)
      GestureStateManager.fail(event.handlerTag)
    },
    onTouchesCancel: ({ handlerTag }) => {
      'worklet'
      capture!.value = null
      GestureStateManager.fail(handlerTag)
    },
  })
}

function useHostObservers(actions: ReturnType<typeof useCompetingGestures>, props: GestureProps) {
  const { testID, touch: tracking, burst: capture } = props
  const touch = useTouchGesture(tracking, testID && `${testID}-touch`)
  const burst = useBurstTouch(capture, testID && `${testID}-burst`)
  const simultaneous = useSimultaneousGestures(actions, touch, burst)
  return tracking || capture ? simultaneous : actions
}

export function HostGestures(props: Readonly<GestureProps>) {
  const { options, swipe, hold, active, testID, children } = props
  const { focused } = useContext(KuiContext)
  const device = useDevice()
  const enabled = active && focused && device.active
  const hasPan = Boolean(options ?? swipe ?? props.simulationTouch)
  const { runtime, emitSwipe, emitHold } = useGestureCallbacks(props, enabled)
  useReleaseState(props, runtime, device.reducedMotion, enabled)
  const pan = useGesturePan(props, runtime, { enabled, reduced: device.reducedMotion, emitSwipe })
  const holdID = hasPan && testID ? `${testID}-hold` : testID
  const press = useGestureHold(hold, hold === undefined ? undefined : holdID, enabled, emitHold)
  const actions = useCompetingGestures(pan, press)
  const gesture = useHostObservers(actions, props)
  return <GestureDetector gesture={gesture}>{children}</GestureDetector>
}
