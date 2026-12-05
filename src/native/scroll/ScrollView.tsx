import { forwardRef, useCallback, useContext, useMemo, useState } from 'react'
import type { ComponentProps, ComponentRef } from 'react'
import type { ScrollView } from 'react-native'
import { InterceptingGestureDetector, useNativeGesture } from 'react-native-gesture-handler'
import Animated from 'react-native-reanimated'
import { KuiContext, KuiScrollContext } from '../context.js'
import { invalidateViewport, useMeasureRef } from '../visibility.js'
import { ScrollSourceContext, useScrollSource } from './bindings.js'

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
  const [pinViewport, setPinViewport] = useState({ width: 0, height: 0 })
  const { source, events, layout, contentSize } = useScrollSource({ ...rest, horizontal, onScroll }, invalidate, pinViewport)
  const attachSource = useCallback((view: ScrollRef | null) => {
    source.ref(view)
    return attach(view)
  }, [source.ref, attach])
  const scroll = (
    <Animated.ScrollView
      {...rest}
      ref={attachSource}
      horizontal={horizontal}
      scrollEventThrottle={scrollEventThrottle}
      onLayout={(event) => {
        layout(event)
        const { width, height } = event.nativeEvent.layout
        if (!horizontal) setPinViewport((last) => last.width === width && last.height === height ? last : { width, height })
        invalidate()
        onLayout?.(event)
      }}
      {...events}
      onContentSizeChange={(width, height) => {
        contentSize(width, height)
        invalidate()
        onContentSizeChange?.(width, height)
      }}
    >
      {children}
    </Animated.ScrollView>
  )
  return (
    <KuiScrollContext.Provider value={viewport}>
      <ScrollSourceContext.Provider value={source}>
        {gesture ? <InterceptingGestureDetector gesture={gesture}>{scroll}</InterceptingGestureDetector> : scroll}
      </ScrollSourceContext.Provider>
    </KuiScrollContext.Provider>
  )
})
