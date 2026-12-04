import { forwardRef, useCallback, useContext, useMemo } from 'react'
import type { ComponentProps, ComponentRef } from 'react'
import type { ScrollView } from 'react-native'
import { InterceptingGestureDetector, useNativeGesture } from 'react-native-gesture-handler'
import Animated, { useAnimatedScrollHandler, useComposedEventHandler } from 'react-native-reanimated'
import { scheduleOnRN } from 'react-native-worklets'
import { KuiContext, KuiScrollContext } from '../context.js'
import { invalidateViewport, useMeasureRef } from '../visibility.js'

export type ScrollRef = ComponentRef<typeof ScrollView>

export const MeasuredScrollView = forwardRef<ScrollRef, ComponentProps<typeof ScrollView>>(function MeasuredScrollView(
  { children, horizontal = false, onLayout, onScroll, onContentSizeChange, scrollEventThrottle = 16, ...rest }, ref,
) {
  const { node, attach } = useMeasureRef(ref)
  const parent = useContext(KuiScrollContext)
  const { gestureRoot } = useContext(KuiContext)
  const config = useMemo(() => ({ enabled: gestureRoot === true, disableReanimated: true, disallowInterruption: true }), [gestureRoot])
  const native = useNativeGesture(config)
  const gesture = gestureRoot && native
  const viewport = useMemo(() => ({ node, parent, horizontal, gesture }), [node, parent, horizontal, gesture])
  const invalidate = useCallback(() => invalidateViewport(viewport), [viewport])
  // Reanimated exposes the processed handler as a function type, but registers an object.
  const animated = onScroll && typeof onScroll !== 'function' ? onScroll : null
  const measureScroll = useAnimatedScrollHandler(() => {
    'worklet'
    scheduleOnRN(invalidate)
  })
  const composed = useComposedEventHandler([measureScroll, animated])
  const scroll = (
    <Animated.ScrollView
      {...rest}
      ref={attach}
      horizontal={horizontal}
      scrollEventThrottle={scrollEventThrottle}
      onLayout={(event) => {
        invalidate()
        onLayout?.(event)
      }}
      onScroll={animated ? composed : (event) => {
        invalidate()
        onScroll?.(event)
      }}
      onContentSizeChange={(width, height) => {
        invalidate()
        onContentSizeChange?.(width, height)
      }}
    >
      {children}
    </Animated.ScrollView>
  )
  return (
    <KuiScrollContext.Provider value={viewport}>
      {gesture ? <InterceptingGestureDetector gesture={gesture}>{scroll}</InterceptingGestureDetector> : scroll}
    </KuiScrollContext.Provider>
  )
})
