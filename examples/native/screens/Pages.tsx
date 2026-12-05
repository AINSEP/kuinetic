import type { EffectName } from 'kuinetic/native'
import { useState } from 'react'
import { Button, StyleSheet, Text, View } from 'react-native'
import { Kui, useKui } from 'kuinetic/native'

export const title = 'Pages'

function card(label: string, detail = false) {
  return <View style={[styles.card, detail && styles.detail]}><Text>{label}</Text></View>
}

type TransitionKind = 'curtain' | 'curtain-wipe' | 'page-morph' | 'view-swap'
function Transition({ kind }: Readonly<{ kind: TransitionKind }>) {
  const curtain = kind === 'curtain' || kind === 'curtain-wipe'
  const [destination, setDestination] = useState(false)
  const motion = useKui(kind === 'curtain' ? 'curtain 1600ms cover:wipe reveal:iris color:#6955ba' : `${kind} 1600ms`)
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

const transitions: readonly TransitionKind[] = ['curtain', 'curtain-wipe', 'page-morph', 'view-swap']
const pageTracks = ['page-fade', 'page-slide', 'loading-bar']

export default function Pages({ preset: selected }: Readonly<{ preset?: EffectName }>) {
  const [kind, setKind] = useState(() => transitions.find(name => name === selected) ?? 'view-swap')
  const [attempt, setAttempt] = useState(0)
  return <>
    <View style={styles.controls}>
      <Button title="Live card" onPress={() => setKind("view-swap")} />
      <Button title="Curtain" onPress={() => setKind("curtain")} />
      <Button title="Reset" onPress={() => setAttempt((value) => value + 1)} />
    </View>
    {pageTracks.includes(selected ?? '') && <Kui key={attempt} fx={selected} style={styles.card}><Text>{selected}</Text></Kui>}
    <Transition key={`${kind}-${attempt}`} kind={kind} />
  </>
}

const styles = StyleSheet.create({
  controls: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  card: { width: 144, minHeight: 72, justifyContent: 'center', padding: 16, backgroundColor: '#ddd6fe', borderRadius: 12 },
  detail: { width: 260, minHeight: 150, backgroundColor: '#c7d2fe' },
})
