import { useState } from 'react'
import type { ComponentProps, ComponentRef, ForwardedRef } from 'react'
import { ScrollView, StyleSheet, Text, View } from 'react-native'
import type { StyleProp, TextProps as NativeTextProps, TextStyle } from 'react-native'
import Animated, { useAnimatedProps, useAnimatedStyle } from 'react-native-reanimated'
import {
  MARQUEE_TRACK, TEXT_3D_EXTRUDE_TRACK, VAR_AXIS_TRACK, VAR_SLANT_TRACK, VAR_WEIGHT_TRACK, VAR_WIDTH_TRACK,
} from '../../shared/text/tracks.js'
import type { Timeline } from '../../shared/types.js'
import { paramText, quantity, styleTrackOf } from '../compile/styles.js'
import type { Quantity } from '../compile/styles.js'
import type { ResolvedEffect } from '../compile/resolve.js'
import type { StyleTrack } from '../compile/types.js'
import type { KuiController } from '../playhead/index.js'
import { hiddenRun } from './split.js'

type AxisTrack = { kind: 'axis'; tag: string; from: number; to: number }
type MarqueeTrack = { kind: 'marquee'; fraction: number }
export type MovingTrack = AxisTrack | MarqueeTrack | { kind: 'extrusion' }

const NAMED_AXES = new Map([
  [VAR_WEIGHT_TRACK, { tag: 'wght', units: 'number', sign: 1 }],
  [VAR_WIDTH_TRACK, { tag: 'wdth', units: 'length', sign: 1 }],
  // CSS oblique angles lean right when positive; OpenType slnt uses the opposite sign.
  [VAR_SLANT_TRACK, { tag: 'slnt', units: 'angle', sign: -1 }],
] as const)
const CUSTOM_AXIS = { tag: '', units: 'number', sign: 1 } as const
const MARQUEE_END = MARQUEE_TRACK.stops[0]!.declarations[0]!.values[0] as { literal: string }

function axisTrack(effect: ResolvedEffect, track: typeof VAR_AXIS_TRACK) {
  const axis = track === VAR_AXIS_TRACK ? CUSTOM_AXIS : NAMED_AXES.get(track)
  if (!axis) return
  if (effect.rejectedParams.has('axis') || effect.rejectedParams.has('from') || effect.rejectedParams.has('to')) return {}
  const endpoint = (index: number) => {
    const value = track.stops[index]!.declarations[0]!.values.at(-1)! as { param: string }
    // Shared parameter validation has already checked the number and its unit.
    return (quantity(paramText(value, effect)!, axis.units) as { value: Quantity }).value.value
  }
  const from = endpoint(0)
  const to = endpoint(1)
  return { moving: {
    kind: 'axis', tag: axis.tag || effect.params.axis!.slice(1, -1),
    from: from * axis.sign, to: to * axis.sign,
  } satisfies AxisTrack }
}

export function prepareMoving(effect: ResolvedEffect) {
  const track = effect.tracks[0]
  if (!track) return
  const bind = (style: StyleTrack, problems: string[] = []) => ({
    renderer: problems.length ? null : 'text-moving' as const,
    style, problems, channels: problems.length ? [] : [...effect.primitive.channels],
  })
  if (track === MARQUEE_TRACK) {
    return bind({ channels: [], moving: { kind: 'marquee', fraction: parseFloat(MARQUEE_END.literal) / 100 } })
  }
  if (track === TEXT_3D_EXTRUDE_TRACK) {
    const { track: style, problems } = styleTrackOf(effect)
    return bind({ ...style, moving: { kind: 'extrusion' } }, problems)
  }
  const axis = axisTrack(effect, track)
  if (!axis) return
  if (axis.moving) return bind({ channels: [], moving: axis.moving })
  return { renderer: null, style: { channels: [] }, channels: [], problems: [] }
}

export function movingProblem(track: MovingTrack, { inline, text }: { inline?: boolean; text?: string }) {
  if (track.kind === 'axis') return
  if (inline) return 'moving text requires a standalone Kui.Text'
  if (text === undefined) return 'moving text requires string children'
}

export function movingTimelineProblem(track: MovingTrack, timeline: Timeline) {
  if (timeline !== 'time' && (track.kind !== 'marquee' || timeline !== 'scroll')) return `timeline:${timeline} has no native driver`
}

type TextProps = ComponentProps<typeof Animated.Text>
type Samples = KuiController['samples']

function variationString(settings: TextStyle['fontVariationSettings']) {
  if (typeof settings === 'string') return settings
  return Object.entries(settings ?? {}).map(([tag, value]) => {
    const quote = tag.includes("'") ? '"' : "'"
    return `${quote}${tag}${quote} ${value}`
  }).join(', ')
}

export type BoundAxis = AxisTrack & { index: number }

/** Fabric consumes a raw string. Reanimated 4.7's animated style builder filters out this property. */
export function useFontAxes(axes: BoundAxis[], samples: Samples,
  style: TextProps['style'], reduced: boolean) {
  const base = variationString(StyleSheet.flatten(style as StyleProp<TextStyle>)?.fontVariationSettings)
  return useAnimatedProps<Pick<TextStyle, 'fontVariationSettings'>>(() => {
    if (reduced) return { fontVariationSettings: base }
    let axis = axes[0]!
    for (let i = 1; i < axes.length; i += 1) {
      const candidate = axes[i]!
      const sample = samples.value[candidate.index]
      if (sample && sample.state !== 'before') axis = candidate
    }
    const progress = samples.value[axis.index]?.progress ?? 0
    return { fontVariationSettings: `'${axis.tag}' ${axis.from + (axis.to - axis.from) * progress}` }
  })
}

type Copies = Pick<NativeTextProps, 'allowFontScaling' | 'maxFontSizeMultiplier' | 'dynamicTypeRamp' |
  'numberOfLines' | 'ellipsizeMode' | 'textBreakStrategy' | 'lineBreakStrategyIOS' |
  'adjustsFontSizeToFit' | 'minimumFontScale'>

const depths = [0.7, 0.6, 0.5, 0.4, 0.3, 0.35]
const styles = StyleSheet.create({
  clip: { overflow: 'hidden' },
  measure: { flexGrow: 0, direction: 'ltr' },
  rail: { flexDirection: 'row', alignSelf: 'flex-start', direction: 'ltr' },
  depth: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },
})

export function depthCopies(text: string, font: TextStyle, props: Copies) {
  const { allowFontScaling, maxFontSizeMultiplier, dynamicTypeRamp, numberOfLines, ellipsizeMode,
    textBreakStrategy, lineBreakStrategyIOS, adjustsFontSizeToFit, minimumFontScale } = props
  return (
    <View {...hiddenRun} pointerEvents="none" style={styles.depth}>
      {depths.map((opacity, index) => {
        const offset = index + 1
        return <Text key={offset} style={[font, styles.depth, { opacity, transform: [{ translateX: offset }, { translateY: offset }] }]}
          {...{ allowFontScaling, maxFontSizeMultiplier, dynamicTypeRamp, numberOfLines, ellipsizeMode,
            textBreakStrategy, lineBreakStrategyIOS, adjustsFontSizeToFit, minimumFontScale }}>{text}</Text>
      })}
    </View>
  )
}

export function Marquee({ samples, index, fraction, box, ink, hostRef, ...props }: Readonly<TextProps & {
  samples: Samples; index: number; fraction: number; box: ComponentProps<typeof Animated.View>['style']
  ink: ComponentProps<typeof Animated.Text>['style']; hostRef: ForwardedRef<ComponentRef<typeof Animated.Text>>
}>) {
  const [viewport, setViewport] = useState(0)
  const [period, setPeriod] = useState(0)
  const shift = useAnimatedStyle(() => ({
    transform: [{ translateX: 2 * fraction * period * (samples.value[index]?.progress ?? 0) || 0 }],
  }))
  const item = [ink, { minWidth: viewport, flexShrink: 0 }]
  return (
    <Animated.View style={[box, styles.clip]} onLayout={(event) => setViewport(event.nativeEvent.layout.width)}>
      {/* Horizontal scroll content measures intrinsically rather than with the clip width. */}
      <ScrollView horizontal scrollEnabled={false} showsHorizontalScrollIndicator={false}
        automaticallyAdjustContentInsets={false} removeClippedSubviews={false} style={styles.measure}>
        <Animated.View style={[styles.rail, shift]}>
          <Animated.Text {...props} ref={hostRef} numberOfLines={1} style={item}
            onLayout={(event) => setPeriod(event.nativeEvent.layout.width)} />
          <Animated.Text {...hiddenRun} pointerEvents="none" allowFontScaling={props.allowFontScaling}
            maxFontSizeMultiplier={props.maxFontSizeMultiplier} dynamicTypeRamp={props.dynamicTypeRamp}
            numberOfLines={1} style={[item, { width: period || undefined }]} animatedProps={props.animatedProps}>{props.children}</Animated.Text>
        </Animated.View>
      </ScrollView>
    </Animated.View>
  )
}
