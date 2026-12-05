import type { EffectName } from 'kuinetic/native'
import { useState } from 'react'
import { Button, ScrollView, StyleSheet, View } from 'react-native'
import { Circle, Path } from 'react-native-svg'
import { Kui, useKui } from 'kuinetic/native'
import type { SvgInputs } from 'kuinetic/native'

export const title = 'Svg'

const viewBox = '0 0 120 80'
const signature = 'M8 61 C25 6 44 12 47 44 S65 61 71 37 S96 21 112 35'
const shapes = {
  'draw-stroke': signature,
  'draw-signature': signature,
  'draw-underline': 'M10 54 Q60 38 110 48',
  'checkmark-draw': 'M24 41 L47 62 L96 18',
  'cross-draw': 'M34 14 L86 66 M86 14 L34 66',
  'gradient-stroke': signature,
  'heart-fill': 'M60 72 C49 57 24 46 24 28 C24 9 47 5 60 24 C73 5 96 9 96 28 C96 46 71 57 60 72 Z',
  'bookmark-fill': 'M41 14 H79 V70 L60 56 L41 70 Z',
}
const charts = ['chart-line-draw', 'chart-area-fill', 'chart-bar-grow'] as const
const icons = ['hamburger-to-x', 'plus-to-minus', 'play-to-pause']
const presets = [...Object.keys(shapes), ...charts, 'logo-build', 'icon-morph', 'blob-morph', 'text-path', ...icons]
const morphStart = 'M23 40 C23 9 97 9 97 40 C97 71 23 71 23 40 Z'
const morphEnd = 'M12 40 C48 40 60 3 108 40 C60 77 48 40 12 40 Z'
const values = [{ key: 'jan', value: 3 }, { key: 'feb', value: 7 }, { key: 'mar', value: 5 }]
const parts = {
  disk: <Circle cx={60} cy={40} r={29} fill="#237595" />,
  mark: <Path d="M43 48 L58 22 L75 57 Z" fill="#f4a321" />,
}

function artwork(preset: string): SvgInputs {
  if (preset === 'text-path') return { viewBox, text: 'Type on a curve', paths: { curve: { d: 'M3 57 Q60 2 117 57' } } }
  if (preset.endsWith('-morph')) return { viewBox, paths: { mark: { d: morphStart, fill: '#237595' } } }
  const d = shapes[preset as keyof typeof shapes]
  return d ? { viewBox, paths: { mark: { d, stroke: '#237595', strokeWidth: 3, strokeLinecap: 'round',
    ...(preset.endsWith('-fill') && { fill: '#f4a321' }) } } } : { viewBox, values }
}

export default function Svg({ preset: selected }: Readonly<{ preset?: EffectName }>) {
  const [preset, setPreset] = useState<string>(selected ?? 'draw-signature')
  const [logoRun, setLogoRun] = useState(0)
  const gradient = preset === 'gradient-stroke' ? ' stroke-from:#237595 stroke-via:#f4a321 stroke-to:#82254f repeat:1' : ''
  let options = preset === 'text-path' ? ' from:10% to:90% 2s' : gradient
  if (preset.endsWith('-morph')) options = ` to:"${morphEnd}"`
  const motion = useKui(`${preset}${options}`)
  const icon = icons.includes(preset)
  const logo = preset === 'logo-build'
  return (
    <ScrollView contentContainerStyle={styles.content}>
      {icon && (
        <Kui.Pressable key={preset} fx={`${preset} toggle:click`} accessibilityLabel="Menu" inputs={{ svg: { viewBox } }} style={styles.stage} />
      )}
      {logo && (
        <>
          <Kui key={logoRun} fx="cascade:100ms" style={styles.stage}>
            {Object.entries(parts).map(([key, shape]) => (
              <Kui key={key} fx="logo-build" inputs={{ svg: { viewBox } }} parts={{ [key]: shape }} style={StyleSheet.absoluteFill} />
            ))}
          </Kui>
          <Button title="Replay logo" onPress={() => setLogoRun((run) => run + 1)} />
        </>
      )}
      {!icon && !logo && (
        <>
          <Kui motion={motion} inputs={{ svg: artwork(preset) }} style={styles.stage} />
          <View style={styles.controls}>
            <Button title="Play" onPress={motion.restart} />
            <Button title="Seek to 50%" onPress={() => { motion.pause(); motion.seek(0.5) }} />
          </View>
        </>
      )}
      {presets.map((name) => <Button key={name} title={name} disabled={name === preset} onPress={() => setPreset(name)} />)}
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  stage: { height: 180, backgroundColor: '#edf5f8', borderRadius: 8 },
  content: { gap: 8 },
  controls: { flexDirection: 'row', gap: 12 },
})
