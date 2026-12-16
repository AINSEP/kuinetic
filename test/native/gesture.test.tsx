import { act, create } from 'react-test-renderer'
import { GestureDetector, GestureHandlerRootView, usePanGesture } from 'react-native-gesture-handler'
import {
  createGestureController,
  getByGestureTestId,
} from 'react-native-gesture-handler/jest-utils'
import Animated, { useAnimatedStyle, useSharedValue } from 'react-native-reanimated'

// Proves the harness later commits rely on: RNGH 3's jest utilities drive a real gesture hook
// whose callbacks run, and Reanimated 4's shared values / animated styles evaluate under jest.
const seen: number[] = []

function Probe() {
  const x = useSharedValue(0)
  const pan = usePanGesture({
    testID: 'pan',
    runOnJS: true,
    onUpdate: (e) => {
      x.value = e.translationX
      seen.push(e.translationX)
    },
  })
  const style = useAnimatedStyle(() => ({ transform: [{ translateX: x.value }] }))
  return (
    <GestureHandlerRootView>
      <GestureDetector gesture={pan}>
        <Animated.View testID="box" style={style} />
      </GestureDetector>
    </GestureHandlerRootView>
  )
}

describe('RNGH 3 + Reanimated 4 under jest-expo', () => {
  beforeEach(() => {
    jest.useFakeTimers()
    seen.length = 0
  })
  afterEach(() => {
    jest.useRealTimers()
  })

  it('fires a pan through the gesture utilities and updates the animated style', () => {
    let tree!: ReturnType<typeof create>
    act(() => {
      tree = create(<Probe />)
    })
    const controller = createGestureController(getByGestureTestId('pan'))
    act(() => {
      controller.begin({ translationX: 0 })
      controller.activate({ translationX: 0 })
      controller.update({ translationX: 42 })
      controller.end({ translationX: 42 })
    })
    expect(seen).toContain(42)
    act(() => {
      jest.advanceTimersByTime(50)
    })
    expect(JSON.stringify(tree.toJSON())).toContain('"translateX":42')
    
  })
})
