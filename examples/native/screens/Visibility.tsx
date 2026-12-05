import type { EffectName } from 'kuinetic/native'
import { useState } from 'react'
import { Button, StyleSheet, Text, useWindowDimensions, View } from 'react-native'
import { Kui } from 'kuinetic/native'

export const title = 'Visibility'

function Thresholds({ revealOnce = false }: Readonly<{ revealOnce?: boolean }>) {
  return (
    <Kui.ScrollView contentContainerStyle={styles.content}>
      <Text>Scroll down to reveal each card. Scroll back to see it reverse.</Text>
      <View style={styles.space} />
      <Kui style={styles.card} fx={revealOnce ? "reveal-once 450ms" : "fade-up 450ms on:enter/leave threshold:0%"}>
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

function BusyCadence() {
  return (
    <Kui.ScrollView contentContainerStyle={styles.content}>
      <Text>The first tick starts a three-second fade. The next tick leaves it running.</Text>
      <Kui style={styles.card} fx="fade-up 3s ease:linear on:manual every:2s">
        <Text>Busy ticks</Text>
      </Kui>
    </Kui.ScrollView>
  )
}

function OffscreenCadence() {
  const { height } = useWindowDimensions()
  return (
    <Kui.ScrollView contentContainerStyle={styles.content}>
      <Text>Scroll to the card to start cadence. Leave it offscreen, then return and wait for the next tick.</Text>
      <View style={{ height }} />
      <Kui style={styles.card} fx="fade-up 800ms on:manual every:2s">
        <Text>Visible cadence</Text>
      </Kui>
      <View style={{ height }} />
    </Kui.ScrollView>
  )
}

const presets = [
  { title: 'thresholds', Screen: Thresholds },
  { title: 'nested scroll', Screen: NestedScroll },
  { title: 'busy cadence', Screen: BusyCadence },
  { title: 'offscreen cadence', Screen: OffscreenCadence },
] as const

export default function Visibility({ preset: selected }: Readonly<{ preset?: EffectName }>) {
  const [index, setIndex] = useState(0)
  const next = (index + 1) % presets.length
  const { Screen } = presets[index]!
  return (
    <View style={styles.screen}>
      <Button title={`Show ${presets[next]!.title}`} onPress={() => setIndex(next)} />
      {index === 0 ? <Thresholds revealOnce={selected === "reveal-once"} /> : <Screen />}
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
