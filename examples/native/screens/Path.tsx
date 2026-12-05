import type { EffectName } from 'kuinetic/native'
import { useState } from 'react'
import { Button, ScrollView, StyleSheet, Switch, Text, View } from 'react-native'
import { Kui, useKui } from 'kuinetic/native'

export const title = 'Path'

const presets = ['motion-path', 'path-arc', 'path-wave', 'path-loop', 'path-swoop'] as const

export default function Path({ preset: selected }: Readonly<{ preset?: EffectName }>) {
  const [preset, setPreset] = useState(() => presets.find(name => name === selected) ?? 'path-arc')
  const [guide, setGuide] = useState(true)
  const motion = useKui(`${preset} anchor:center rotate:auto guide:${guide}`)
  return (
    <ScrollView contentContainerStyle={styles.content}>
      <View style={styles.stage}>
        <Kui motion={motion} style={[styles.mover, preset === 'path-swoop' && styles.swoop]}>
          <Text style={styles.arrow}>➜</Text>
        </Kui>
      </View>
      <View style={styles.controls}>
        <Text>Show guide</Text>
        <Switch accessibilityLabel="Show guide" value={guide} onValueChange={setGuide} />
      </View>
      <View style={styles.controls}>
        <Button title="Play" onPress={motion.restart} />
        <Button title="Reverse" onPress={() => { motion.reverse(); motion.play() }} />
        <Button title="Seek to 50%" onPress={() => { motion.pause(); motion.seek(0.5) }} />
      </View>
      {presets.map((name) => <Button key={name} title={name} disabled={preset === name} onPress={() => setPreset(name)} />)}
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  content: { gap: 8 },
  controls: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 12 },
  stage: { height: 180, borderRadius: 8, backgroundColor: '#e4eff5' },
  mover: { marginTop: 80, marginLeft: 24, width: 24, height: 24, alignItems: 'center', justifyContent: 'center' },
  swoop: { marginLeft: 136 },
  arrow: { color: '#164568', fontSize: 22, lineHeight: 24 },
})
