import type { EffectName } from 'kuinetic/native'
import { useState } from 'react'
import { Button, StyleSheet, Text, View } from 'react-native'
import { Kui } from 'kuinetic/native'

export const title = 'Carousel'

const cards = [
  { id: 'coast', label: 'Coast', color: '#144c64', width: 80 },
  { id: 'orchard', label: 'Orchard', color: '#386641', width: 140 },
  { id: 'canyon', label: 'Canyon', color: '#8f3f32', width: 100 },
  { id: 'forest', label: 'Forest', color: '#355f54', width: 160 },
  { id: 'ridge', label: 'Ridge', color: '#5d486d', width: 100 },
  { id: 'dunes', label: 'Dunes', color: '#7e532e', width: 140 },
  { id: 'bluff', label: 'Bluff', color: '#3a5378', width: 120 },
] as const

const presets = {
  Slide: 'carousel-slide 400ms autoplay:4s',
  Fade: 'carousel-fade 400ms autoplay:4s',
  'Mixed width': 'carousel-loop 400ms controls:auto',
  'Short deck': 'carousel-loop 400ms controls:auto',
  Stack: 'carousel-stack 550ms controls:auto shift:28px rise:22px',
  'Flat orbit': 'carousel-orbit 550ms controls:auto',
  'Outward ring': 'carousel-3d 550ms controls:auto',
  'High ring': 'carousel-3d-high 550ms controls:auto',
  'Low ring': 'carousel-3d-low 550ms controls:auto',
  'Inside ring': 'carousel-3d-inside 550ms controls:auto',
  Helix: 'carousel-3d 550ms shape:helix rise:45px controls:auto',
  Drum: 'carousel-3d 550ms axis:x controls:auto',
  Sphere: 'carousel-3d 550ms shape:sphere controls:auto',
  Coverflow: 'carousel-3d 550ms shape:coverflow controls:auto',
} as const

export default function Carousel({ preset: selected }: Readonly<{ preset?: EffectName }>) {
  const [preset, setPreset] = useState<keyof typeof presets>(() =>
    (Object.keys(presets) as (keyof typeof presets)[]).find(key => presets[key].split(' ')[0] === selected) ?? 'Slide')
  const [paused, setPaused] = useState(false)
  const [ordered, setOrdered] = useState(true)
  const loop = preset === 'Mixed width' || preset === 'Short deck'
  const ring = presets[preset].startsWith('carousel-3d')
  const depth = preset === 'Stack' || preset === 'Flat orbit' || ring
  const compact = loop || depth
  const shortDeck = cards.slice(0, ring ? 4 : 3)
  const deck = ['Mixed width', 'Stack', 'Helix', 'Sphere'].includes(preset) ? cards : shortDeck
  const data = ordered ? deck : [...deck.slice(1), deck[0]!]
  return (
    <View style={styles.screen}>
      <View style={styles.actions}>
        {(Object.keys(presets) as (keyof typeof presets)[]).map((name) => (
          <Button key={name} title={name} onPress={() => setPreset(name)} />
        ))}
        <Button title="Reorder slides" onPress={() => setOrdered(!ordered)} />
        {!compact && <Button title={paused ? 'Resume autoplay' : 'Hold autoplay'} onPress={() => setPaused(!paused)} />}
      </View>
      <Kui.Carousel
        accessibilityLabel="Landscapes"
        fx={presets[preset]}
        data={data}
        paused={paused}
        keyExtractor={(item) => item.id}
        renderItem={({ item }) => (
          <View style={[styles.card, { backgroundColor: item.color }, loop && { width: item.width }, depth && styles.depthCard]}>
            <Text style={[styles.label, compact && styles.compactLabel]}>{item.label}</Text>
          </View>
        )}
      />
    </View>
  )
}

const styles = StyleSheet.create({
  screen: { gap: 16 },
  actions: { flexDirection: 'row', flexWrap: 'wrap' },
  card: { minHeight: 180, alignItems: 'center', justifyContent: 'center', borderRadius: 12 },
  label: { fontSize: 26, fontWeight: '600', color: '#fff' },
  depthCard: { width: 112, minHeight: 84 },
  compactLabel: { fontSize: 18 },
})
