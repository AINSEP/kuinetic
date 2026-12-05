import { forwardRef, useCallback, useContext, useMemo } from 'react'
import type { ComponentProps, ComponentRef } from 'react'
import type { ScrollView } from 'react-native'
import { InterceptingGestureDetector, useNativeGesture } from 'react-native-gesture-handler'
import Animated from 'react-native-reanimated'
import { KuiCompiledContext, KuiContext, KuiScrollContext } from '../context.js'
import { useDevice } from '../device.js'
import type { KuiParts } from '../renderers.js'
import { invalidateViewport, useMeasureRef } from '../visibility.js'
import { ScrollSourceContext, useScrollSource } from './bindings.js'
import { useScrollNavigation } from './navigation.js'
import type { ScrollNavigationInputs } from './navigation.js'

export type ScrollRef = ComponentRef<typeof ScrollView>

type MeasuredProps = ComponentProps<typeof ScrollView> & { inputs?: ScrollNavigationInputs; parts?: KuiParts }

export const MeasuredScrollView = forwardRef<ScrollRef, MeasuredProps>(function MeasuredScrollView(
  { children, inputs, parts, horizontal = false, onLayout, onScroll, onContentSizeChange, scrollEventThrottle = 16, ...rest }, ref,
) {
  const { node, attach } = useMeasureRef(ref)
  const parent = useContext(KuiScrollContext)
  const { gestureRoot } = useContext(KuiContext)
  const config = useMemo(() => ({ enabled: gestureRoot === true, disableReanimated: true, disallowInterruption: true }), [gestureRoot])
  const native = useNativeGesture(config)
  const gesture = gestureRoot && native
  const viewport = useMemo(() => ({ node, parent, horizontal, gesture }), [node, parent, horizontal, gesture])
  const invalidate = useCallback(() => invalidateViewport(viewport), [viewport])
  const compiled = useContext(KuiCompiledContext)
  const { reducedMotion: reduced } = useDevice()
  const navigation = useScrollNavigation(node, compiled, { parts, inputs, horizontal, reduced, contentOffset: rest.contentOffset })
  const { source, events, layout, contentSize } = useScrollSource(
    { ...rest, horizontal, onScroll }, invalidate, horizontal ? undefined : navigation.viewport, navigation.observe,
  )
  const attachSource = useCallback((view: ScrollRef | null) => {
    source.ref(view)
    return attach(view)
  }, [source.ref, attach])
  const scroll = (
    <Animated.ScrollView
      {...rest}
      snapToOffsets={navigation.snapToOffsets ?? rest.snapToOffsets}
      ref={attachSource}
      horizontal={horizontal}
      scrollEventThrottle={scrollEventThrottle}
      onLayout={(event) => {
        layout(event)
        const { width, height } = event.nativeEvent.layout
        navigation.layout({ width, height })
        invalidate()
        onLayout?.(event)
      }}
      {...events}
      onContentSizeChange={(width, height) => {
        contentSize(width, height)
        navigation.contentSize({ width, height })
        invalidate()
        onContentSizeChange?.(width, height)
      }}
    >
      {children}
      {navigation.sections}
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
