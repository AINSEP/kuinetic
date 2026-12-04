import { useState } from 'react'
import { Button, StyleSheet, Text, View } from 'react-native'
import { Kui } from 'kuinetic/native'

export const title = 'Carousel'

const cards = [
  { id: 'coast', label: 'Coast', color: '#144c64' },
  { id: 'orchard', label: 'Orchard', color: '#386641' },
  { id: 'canyon', label: 'Canyon', color: '#8f3f32' },
] as const

export default function Carousel() {
  const [fade, setFade] = useState(false)
  const [paused, setPaused] = useState(false)
  const [ordered, setOrdered] = useState(true)
  const data = ordered ? cards : [cards[2], cards[0], cards[1]]
  return (
    <View style={styles.screen}>
      <View style={styles.actions}>
        <Button title={fade ? 'Use slide' : 'Use fade'} onPress={() => setFade(!fade)} />
        <Button title="Reorder slides" onPress={() => setOrdered(!ordered)} />
        <Button title={paused ? 'Resume autoplay' : 'Hold autoplay'} onPress={() => setPaused(!paused)} />
      </View>
      <Kui.Carousel
        accessibilityLabel="Landscapes"
        fx={fade ? 'carousel-fade 400ms autoplay:4s' : 'carousel-slide 400ms autoplay:4s'}
        data={data}
        paused={paused}
        keyExtractor={(item) => item.id}
        renderItem={({ item }) => (
          <View style={[styles.card, { backgroundColor: item.color }]}>
            <Text style={styles.label}>{item.label}</Text>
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
})
