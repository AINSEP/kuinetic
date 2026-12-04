import { useState } from 'react'
import { Button, StyleSheet, Text, View } from 'react-native'
import { Kui } from 'kuinetic/native'

export const title = 'Visibility'

function Thresholds() {
  return (
    <Kui.ScrollView contentContainerStyle={styles.content}>
      <Text>Scroll down to reveal each card. Scroll back to see it reverse.</Text>
      <View style={styles.space} />
      <Kui style={styles.card} fx="fade-up 450ms on:enter/leave threshold:0%">
        <Text>Any overlap</Text>
      </Kui>
      <View style={styles.space} />
      <Kui style={styles.card} fx="fade-up 450ms on:enter/leave threshold:50%">
        <Text>Half visible</Text>
      </Kui>
      <View style={styles.space} />
    </Kui.ScrollView>
  )
}

function NestedScroll() {
  return (
    <Kui.ScrollView contentContainerStyle={styles.content}>
      <Text>Scroll the inner panel sideways to reveal the card.</Text>
      <Kui.ScrollView horizontal nestedScrollEnabled style={styles.panel} contentContainerStyle={styles.content}>
        <View style={styles.spacer} />
        <Kui style={styles.card} fx="fade-left 450ms on:enter/leave threshold:50%">
          <Text>Half visible in the inner viewport</Text>
        </Kui>
      </Kui.ScrollView>
      <View style={styles.space} />
    </Kui.ScrollView>
  )
}

export default function Visibility() {
  const [nested, setNested] = useState(false)
  return (
    <View style={styles.screen}>
      <Button title={nested ? 'Show thresholds' : 'Show nested scroll'} onPress={() => setNested(!nested)} />
      {nested ? <NestedScroll /> : <Thresholds />}
    </View>
  )
}

const styles = StyleSheet.create({
  screen: { flex: 1, gap: 12 },
  content: { padding: 12, gap: 12 },
  card: { backgroundColor: '#e3eaf4', borderRadius: 8, padding: 16, minHeight: 120 },
  panel: { height: 160, backgroundColor: '#f2f5fa', borderRadius: 8 },
  space: { height: 380 },
  spacer: { width: 400 },
})
