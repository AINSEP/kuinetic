import type { EffectName } from 'kuinetic/native'
import { useState } from 'react'
import { Button, StyleSheet, Text, View } from 'react-native'
import { Kui } from 'kuinetic/native'

export const title = 'Ambient'

const presets = [
  'gradient-mesh', 'aurora', 'wave-blob', 'spotlight-follow', 'gradient-border', 'gradient-rotate-border',
  'scanline', 'dot-grid-drift', 'line-grid-drift', 'starfield', 'float', 'bob', 'orbit', 'floating-shapes', 'glow-pulse', 'glass',
]
const appBlur = <View style={[StyleSheet.absoluteFill, { backgroundColor: '#4f638d' }]} />

export default function Ambient({ preset: selected }: Readonly<{ preset?: EffectName }>) {
  const [preset, setPreset] = useState<string>(selected ?? 'gradient-mesh')
  const [hidden, setHidden] = useState(false)
  const [blur, setBlur] = useState(false)
  const [point, setPoint] = useState<{ x: number; y: number }>()
  const [size, setSize] = useState({ width: 1, height: 1 })
  return (
    <Kui.ScrollView contentContainerStyle={styles.content}>
      <Button title={hidden ? 'Show preview' : 'Move preview offscreen'} onPress={() => setHidden(!hidden)} />
      {preset === 'glass' && <Button title={blur ? 'Use tint fallback' : 'Show app blur slot'} onPress={() => setBlur(!blur)} />}
      <View style={styles.stage}>
        <Kui
          fx={preset === 'glass' ? 'glass tint:#8dcaff opacity:35% radius:18px' : preset}
          parts={blur ? { blur: appBlur } : undefined}
          inputs={{ ambientPoint: point }}
          onLayout={({ nativeEvent: { layout } }) => setSize({ width: layout.width, height: layout.height })}
          onTouchMove={({ nativeEvent: { locationX, locationY } }) => {
            if (preset === 'spotlight-follow') setPoint({ x: locationX / size.width, y: locationY / size.height })
          }}
          style={[styles.preview, { top: hidden ? 10000 : 8 }]}
        >
          <Text pointerEvents="none" style={styles.label}>{preset}</Text>
        </Kui>
      </View>
      {presets.map((name) => <Button key={name} title={name} disabled={name === preset} onPress={() => setPreset(name)} />)}
    </Kui.ScrollView>
  )
}

const styles = StyleSheet.create({
  content: { gap: 8 },
  stage: { height: 172, overflow: 'hidden', backgroundColor: '#2b3959' },
  preview: { position: 'absolute', left: 12, right: 12, height: 156, borderRadius: 18, backgroundColor: '#101b30', justifyContent: 'center' },
  label: { color: '#ffffff', textAlign: 'center', fontSize: 18 },
})
