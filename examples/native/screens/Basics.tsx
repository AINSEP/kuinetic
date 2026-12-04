import { useState } from 'react'
import { Button, ScrollView, StyleSheet, Text, View } from 'react-native'
import { Kui, useKui } from 'kuinetic/native'

export const title = 'Basics'

const fade = { effect: 'fade-up', duration: 400, ease: 'linear' } as const

export default function Basics() {
  const [run, setRun] = useState(0)
  const motion = useKui('fade-up 400ms ease:linear')
  return (
    <ScrollView contentContainerStyle={styles.group}>
      <View key={run} style={styles.group}>
        <Kui style={styles.card} fx="fade-up 400ms ease:linear"><Text>String</Text></Kui>
        <Kui.Text style={styles.card} fx={fade}>Object</Kui.Text>
        <Kui.Pressable style={styles.card} data-kui={[fade]} onPress={() => setRun((value) => value + 1)}>
          <Text>Array · Tap to replay</Text>
        </Kui.Pressable>
      </View>
      <Kui.Text style={styles.card} motion={motion}>Controller</Kui.Text>
      <Button title="Replay declarations" onPress={() => setRun((value) => value + 1)} />
      <Button title="Play controlled fade" onPress={motion.restart} />
      <Button title="Seek controlled fade to 50%" onPress={() => { motion.pause(); motion.seek(0.5) }} />
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  group: { gap: 12 },
  card: { backgroundColor: '#e3eaf4', borderRadius: 8, padding: 16 },
})
