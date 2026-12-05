import { useRef, useState } from 'react'
import type { ComponentRef } from 'react'
import { Button, StyleSheet, Text, TextInput, View } from 'react-native'
import { Kui, useKui } from 'kuinetic/native'

export const title = 'Interaction'

const presets = ['lift', 'pop press:0.96', 'lift-shadow', 'shine-sweep', 'split-flap', 'press-depth', 'underline-slide',
  'underline-center', 'icon-wiggle', 'icon-spin', 'icon-bounce', 'border-draw', 'border-glow', 'beam-border', 'beam-border-auto']

export default function Interaction() {
  const [preset, setPreset] = useState('lift, press-depth at:with')
  const [taps, setTaps] = useState(0)
  const border = useKui('border-draw 500ms linear color:#176181 on:manual')
  return (
    <Kui.ScrollView contentContainerStyle={styles.content}>
      <Kui.Pressable accessibilityRole="button" focusable key={preset} fx={preset} style={styles.control} onPress={() => setTaps(taps + 1)}>
        <Text>Press, hover or focus · {taps} taps</Text>
      </Kui.Pressable>
      <Kui motion={border} style={styles.control}><Text>Border draw</Text></Kui>
      <Button title="Seek border to 50%" onPress={() => border.seek(0.5)} />
      <Button title="Replay border" onPress={border.restart} />
      <RevealPresets />
      <TouchGrid />
      {presets.map((name) => <Button key={name} title={name} disabled={name === preset} onPress={() => setPreset(name)} />)}
    </Kui.ScrollView>
  )
}

function TouchGrid() {
  const [mode, setMode] = useState('proximity-field')
  return <>
    <Text>Drag across the grid. A mouse or hovering pen also moves the light.</Text>
    <Kui fx={mode} style={styles.grid}>
      <Kui fx="proximity-glow, tilt-3d" style={styles.cell}><Text>Tilt</Text></Kui>
      <Kui fx="proximity-glow, magnetic-snap" style={styles.cell}><Text>Magnetic</Text></Kui>
      <Kui testID="interaction-trail" fx="cursor-trail spacing:18px" style={styles.cell}><Text>Trail</Text></Kui>
    </Kui>
    <View style={styles.options}>
      {['proximity-field', 'group-dim', 'group-expand'].map((fx) =>
        <Button key={fx} title={fx} disabled={mode === fx} onPress={() => setMode(fx)} />)}
    </View>
  </>
}

function RevealPresets() {
  const [query, setQuery] = useState('')
  const [focused, setFocused] = useState(false)
  const [dismissed, setDismissed] = useState(false)
  const search = useRef<ComponentRef<typeof TextInput>>(null)
  return <>
    <Kui.Pressable fx="masked-label-swap-x" style={styles.control} accessibilityRole="button"
      accessibilityLabel="Read notes" parts={{ from: 'Read notes', to: 'Open notes' }} />
    <Kui.Pressable fx="anchored-preview-right" accessibilityRole="button" focusable
      style={[styles.control, styles.edge]} parts={{ preview: <Text style={styles.preview}>Flips away from the right edge</Text> }}>
      <Text>Press and hold for preview</Text>
    </Kui.Pressable>
    <Kui fx="search-expand collapsed:48px width:100%" inputs={{
      open: !dismissed && (focused || query.length > 0),
      onDismiss: () => { setDismissed(true); search.current?.blur() },
    }} parts={{
      field: <TextInput ref={search} accessibilityLabel="Search" placeholder="Search…" value={query} onChangeText={setQuery}
        onFocus={() => { setDismissed(false); setFocused(true) }} onBlur={() => setFocused(false)} style={styles.field} />,
    }} />
  </>
}

const styles = StyleSheet.create({
  content: { gap: 10, padding: 6 },
  grid: { flexDirection: 'row', gap: 6 },
  options: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  cell: { minHeight: 84, minWidth: 75, padding: 12, justifyContent: 'center', backgroundColor: '#e4f1f6' },
  edge: { alignSelf: 'flex-end', paddingHorizontal: 10 },
  preview: { backgroundColor: '#bde7f7', padding: 10, maxWidth: 132 },
  field: { minHeight: 44, paddingHorizontal: 6, backgroundColor: '#e4f1f6', color: '#17374f' },
  control: { minHeight: 52, justifyContent: 'center', alignItems: 'center', borderRadius: 8, backgroundColor: '#e4f1f6' },
})
