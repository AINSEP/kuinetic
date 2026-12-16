import type { EffectName } from 'kuinetic/native'
import { useState } from 'react'
import { Button, ScrollView, StyleSheet, Text, View } from 'react-native'
import { Kui, useKui } from 'kuinetic/native'
import type { SvgInputs } from 'kuinetic/native'

export const title = 'Meters'

const presets = [
  ['progress-ring', 'Ring'], ['progress-bar', 'Bar'], ['progress-segments', 'Segments'],
  ['gauge-sweep', 'Gauge'], ['star-rating-fill', 'Stars'], ['sparkline-draw', 'Sparkline'], ['donut-sweep', 'Donut'],
] as const
const sparkline: SvgInputs = {
  viewBox: '0 0 100 40',
  values: [2, 5, 3, 7, 4, 6].map((value, index) => ({ key: String(index), value })),
}

export default function Meters({ preset: selected }: Readonly<{ preset?: EffectName }>) {
  const [[preset, label], setPreset] = useState(() => presets.find(([name]) => name === selected) ?? presets[0])
  const [value, setValue] = useState(0.6)
  const svg = preset === 'sparkline-draw' ? sparkline : undefined
  const motion = useKui(`${preset} 900ms linear`)
  return <ScrollView contentContainerStyle={styles.content}>
    <View style={styles.buttons}>
      {presets.map((option) => <Button key={option[0]} title={option[1]} onPress={() => setPreset(option)} disabled={option[0] === preset} />)}
    </View>
    <Text>Controlled</Text>
    <Kui fx={`${preset} 0ms`} inputs={{ svg, meter: { value, label: `${label}, controlled` } }} style={styles.stage} />
    <View style={styles.buttons}>
      {[0, 0.6, 1.4].map((target) => <Button key={target} title={`${Math.round(target * 100)}%`} onPress={() => setValue(target)} />)}
    </View>
    <Text>Animated</Text>
    <Kui motion={motion} inputs={{ svg, meter: { label: `${label}, animated`, value } }} style={styles.stage} />
    <View style={styles.buttons}>
      <Button title="Replay" onPress={motion.restart} />
      <Button title="Seek halfway" onPress={() => { motion.pause(); motion.seek(0.5) }} />
    </View>
  </ScrollView>
}

const styles = StyleSheet.create({
  content: { gap: 8 },
  buttons: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  stage: { height: 108, backgroundColor: '#f0f6f8', borderRadius: 8 },
})
