import { StyleSheet } from 'react-native'
import type { TextProps, TextStyle } from 'react-native'

// Text styles cross a View attachment, but box styles belong to the host.
const METRICS = [
  'fontFamily', 'fontSize', 'fontStyle', 'fontWeight', 'fontVariant', 'fontVariationSettings', 'includeFontPadding',
  'letterSpacing', 'lineHeight', 'textAlign', 'textAlignVertical', 'textTransform', 'writingDirection',
] as const
const PAINT = [
  'color', 'textDecorationColor', 'textDecorationLine', 'textDecorationStyle',
  'textShadowColor', 'textShadowOffset', 'textShadowRadius',
] as const

export const TEXT_STYLE_KEYS = [...METRICS, ...PAINT] as const

export function typography(props: TextProps, fontScale: number) {
  const { allowFontScaling, maxFontSizeMultiplier, dynamicTypeRamp, numberOfLines, ellipsizeMode,
    textBreakStrategy, lineBreakStrategyIOS, adjustsFontSizeToFit, minimumFontScale } = props
  const scaling = { allowFontScaling, maxFontSizeMultiplier, dynamicTypeRamp }
  const scale = allowFontScaling === false ? 1 : Math.min(fontScale, maxFontSizeMultiplier || Infinity)
  const flat = StyleSheet.flatten(props.style)
  const font = Object.fromEntries(TEXT_STYLE_KEYS.flatMap((key) => {
    const value = flat?.[key]
    return value === undefined ? [] : [[key, value]]
  })) as TextStyle
  const key = JSON.stringify([scale, scaling, METRICS.map((key) => font[key]), numberOfLines, ellipsizeMode,
    textBreakStrategy, lineBreakStrategyIOS, adjustsFontSizeToFit, minimumFontScale])
  return { key, scaling, font, scale, em: (font.fontSize ?? 14) * scale }
}
