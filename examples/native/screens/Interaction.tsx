import { useState } from 'react'
import { Button, ScrollView, StyleSheet, Text } from 'react-native'
import { Kui, useKui } from 'kuinetic/native'

export const title = 'Interaction'

const presets = ['lift', 'pop press:0.96', 'lift-shadow', 'shine-sweep', 'split-flap', 'press-depth', 'underline-slide',
  'underline-center', 'icon-wiggle', 'icon-spin', 'icon-bounce', 'border-draw', 'border-glow', 'beam-border', 'beam-border-auto']

export default function Interaction() {
  const [preset, setPreset] = useState('lift, press-depth at:with')
  const [taps, setTaps] = useState(0)
  const border = useKui('border-draw 500ms linear color:#176181 on:manual')
  return (
    <ScrollView contentContainerStyle={styles.content}>
      <Kui.Pressable accessibilityRole="button" focusable key={preset} fx={preset} style={styles.control} onPress={() => setTaps(taps + 1)}>
        <Text>Press, hover or focus · {taps} taps</Text>
      </Kui.Pressable>
      <Kui motion={border} style={styles.control}><Text>Border draw</Text></Kui>
      <Button title="Seek border to 50%" onPress={() => border.seek(0.5)} />
      <Button title="Replay border" onPress={border.restart} />
      {presets.map((name) => <Button key={name} title={name} disabled={name === preset} onPress={() => setPreset(name)} />)}
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  content: { gap: 10, padding: 6 },
  control: { minHeight: 52, justifyContent: 'center', alignItems: 'center', borderRadius: 8, backgroundColor: '#e4f1f6' },
})
