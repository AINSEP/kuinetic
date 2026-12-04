import { forwardRef, useContext, useMemo } from 'react'
import type { ComponentProps, ComponentRef } from 'react'
import type { ScrollView } from 'react-native'
import Animated from 'react-native-reanimated'
import { KuiScrollContext } from '../context.js'
import { invalidateViewport, useMeasureRef } from '../visibility.js'

export type ScrollRef = ComponentRef<typeof ScrollView>

export const MeasuredScrollView = forwardRef<ScrollRef, ComponentProps<typeof ScrollView>>(function MeasuredScrollView(
  { children, onLayout, onScroll, onContentSizeChange, scrollEventThrottle = 16, ...rest }, ref,
) {
  const { node, attach } = useMeasureRef(ref)
  const parent = useContext(KuiScrollContext)
  const viewport = useMemo(() => ({ node, parent }), [node, parent])
  return (
    <KuiScrollContext.Provider value={viewport}>
      <Animated.ScrollView
        {...rest}
        ref={attach}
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
    </KuiScrollContext.Provider>
  )
})
