import { useState } from 'react'
import { Button, ScrollView, StyleSheet, Text, View } from 'react-native'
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
      <TouchGrid />
      {presets.map((name) => <Button key={name} title={name} disabled={name === preset} onPress={() => setPreset(name)} />)}
    </ScrollView>
  )
}

function TouchGrid() {
  const [mode, setMode] = useState('proximity-field')
  return <>
    <Text>Drag across the grid. A mouse or hovering pen also moves the light.</Text>
    <Kui fx={mode} style={styles.grid}>
      <Kui fx="proximity-glow, tilt-3d" style={styles.cell}><Text>Tilt</Text></Kui>
      <Kui fx="proximity-glow, magnetic-snap" style={styles.cell}><Text>Magnetic</Text></Kui>
      <Kui fx="cursor-trail spacing:18px" style={styles.cell}><Text>Trail</Text></Kui>
    </Kui>
    <View style={styles.options}>
      {['proximity-field', 'group-dim', 'group-expand'].map((fx) =>
        <Button key={fx} title={fx} disabled={mode === fx} onPress={() => setMode(fx)} />)}
    </View>
  </>
}

const styles = StyleSheet.create({
  content: { gap: 10, padding: 6 },
  grid: { flexDirection: 'row', gap: 6 },
  options: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  cell: { minHeight: 84, minWidth: 75, padding: 12, justifyContent: 'center', backgroundColor: '#e4f1f6' },
  control: { minHeight: 52, justifyContent: 'center', alignItems: 'center', borderRadius: 8, backgroundColor: '#e4f1f6' },
})
