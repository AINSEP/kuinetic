import type { ReactNode } from 'react'
import { StyleSheet } from 'react-native'
import Animated, { useAnimatedStyle } from 'react-native-reanimated'
import Svg, { Line } from 'react-native-svg'
import { passageMarks } from '../../shared/carousel/transition.js'
import type { PassageMark } from '../../shared/carousel/transition.js'
import { clamp01 } from '../../shared/scroll/progress.js'
import { WARP_TRACKS } from '../../shared/showcase/slides.js'
import { positions } from '../compile/styles.js'
import type { StyleChannelTrack } from '../compile/types.js'
import type { KuiController } from '../playhead/index.js'
import { valueAt } from '../style.js'

const tracks = WARP_TRACKS.slice(0, 3).map(({ stops }) => (['opacity', 'scale'] as const).map(channel => ({
  channel, unit: '', stops: stops.flatMap(({ at, declarations }) => declarations.filter(({ property }) => property === channel)
    .flatMap(({ values }) => positions(at).map(point => ({ at: point, value: Number((values[0] as { literal: string }).literal) })))),
} satisfies StyleChannelTrack)))
const [depart, arrive, streak] = tracks

type Timing = { samples: KuiController['samples']; step: number }

function useWarp({ samples, step }: Timing, track?: StyleChannelTrack[]) {
  return useAnimatedStyle(() => {
    const p = track ? clamp01(samples.value[step]!.progress) : 1
    const opacity = track ? clamp01(valueAt(track[0]!, p, 1, 1)) : 1
    const scale = track ? valueAt(track[1]!, p, 1, 1) : 1
    return { opacity, transform: [{ scale }] }
  })
}

function WarpLayer({ timing, active, mark, id, children }: Readonly<{
  timing: Timing; mark: PassageMark; active: boolean; id: string; children: ReactNode
}>) {
  const departure = mark === 'leaving' ? depart : undefined
  const pose = useWarp(timing, mark === 'arriving' ? arrive : departure)
  const resting = mark ? StyleSheet.absoluteFill : styles.hidden
  return <Animated.View testID={active || mark ? id : undefined} pointerEvents={active ? 'auto' : 'none'}
    accessibilityElementsHidden={!active} importantForAccessibility={active ? 'auto' : 'no-hide-descendants'}
    style={[active ? styles.active : resting, pose]}>{children}</Animated.View>
}

const lines = [[36, 39, 8, 17], [70, 34, 88, 6], [73, 62, 98, 76], [29, 65, 9, 91], [52, 76, 53, 99]]

function Streaks({ timing }: Readonly<{ timing: Timing }>) {
  const pose = useWarp(timing, streak)
  return <Animated.View style={[StyleSheet.absoluteFill, styles.streaks, pose]} pointerEvents="none" testID="warp-streaks">
    <Svg width="100%" height="100%" viewBox="0 0 100 100" preserveAspectRatio="none">
      {lines.map(([x1, y1, x2, y2]) => <Line key={x1} {...{ x1, y1, x2, y2 }} stroke="#fff" strokeWidth={0.65} />)}
    </Svg>
  </Animated.View>
}

export function WarpDeck({ keys, cards, from, index, timing }: Readonly<{
  keys: readonly string[]; cards: ReactNode[]; from: number | undefined; index: number; timing: Timing
}>) {
  const marks = passageMarks(from ?? null, index, keys.length)
  return <>
    {keys.map((key, at) => <WarpLayer key={key} id={`warp-${key}`} timing={timing}
      active={at === index} mark={marks?.[at] ?? null}>{cards[at]}</WarpLayer>)}
    {marks && <Streaks timing={timing} />}
  </>
}

const styles = StyleSheet.create({ active: { zIndex: 1 }, hidden: { display: 'none' }, streaks: { zIndex: 2 } })
