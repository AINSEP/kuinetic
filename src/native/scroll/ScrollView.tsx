import { forwardRef, useContext, useMemo } from 'react'
import type { ComponentProps, ComponentRef } from 'react'
import type { ScrollView } from 'react-native'
import { InterceptingGestureDetector, useNativeGesture } from 'react-native-gesture-handler'
import Animated from 'react-native-reanimated'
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
  const scroll = (
    <Animated.ScrollView
      {...rest}
      ref={attach}
      horizontal={horizontal}
      scrollEventThrottle={scrollEventThrottle}
      onLayout={(event) => {
        invalidateViewport(viewport)
        onLayout?.(event)
      }}
      onScroll={(event) => {
        invalidateViewport(viewport)
        onScroll?.(event)
      }}
      onContentSizeChange={(width, height) => {
        invalidateViewport(viewport)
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
