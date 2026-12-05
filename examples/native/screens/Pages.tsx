import { useState } from 'react'
import { Button, StyleSheet, Text, View } from 'react-native'
import { Kui, useKui } from 'kuinetic/native'

export const title = 'Pages'

function card(label: string, detail = false) {
  return <View style={[styles.card, detail && styles.detail]}><Text>{label}</Text></View>
}

function Transition({ curtain }: Readonly<{ curtain: boolean }>) {
  const [destination, setDestination] = useState(false)
  const motion = useKui(curtain ? 'curtain 1600ms cover:wipe reveal:iris color:#6955ba' : 'view-swap 1600ms')
  return <>
    <View style={styles.controls}>
      <Button title="Play" onPress={motion.play} disabled={destination} />
      <Button title="Cancel" onPress={motion.cancel} />
    </View>
    <Kui motion={motion} inputs={{ onSwap: () => setDestination(true) }}
      parts={curtain ? undefined : { source: card('Article preview'), destination: card('Article details', true) }}>
      {curtain && (destination ? card('Destination page', true) : card('Source page', true))}
    </Kui>
    <Text accessibilityLiveRegion="polite">{destination ? 'Route updated' : 'Source route'}</Text>
  </>
}

export default function Pages() {
  const [curtain, setCurtain] = useState(false)
  const [attempt, setAttempt] = useState(0)
  return <>
    <View style={styles.controls}>
      <Button title="Live card" onPress={() => setCurtain(false)} />
      <Button title="Curtain" onPress={() => setCurtain(true)} />
      <Button title="Reset" onPress={() => setAttempt((value) => value + 1)} />
    </View>
    <Transition key={`${curtain}-${attempt}`} curtain={curtain} />
  </>
}

const styles = StyleSheet.create({
  controls: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  card: { width: 144, minHeight: 72, justifyContent: 'center', padding: 16, backgroundColor: '#ddd6fe', borderRadius: 12 },
  detail: { width: 260, minHeight: 150, backgroundColor: '#c7d2fe' },
})
