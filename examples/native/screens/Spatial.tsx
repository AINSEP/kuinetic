import type { EffectName } from 'kuinetic/native'
import { Alert, Button, ScrollView, StyleSheet, Text, View } from 'react-native'
import { Kui, useKui } from 'kuinetic/native'

export const title = 'Spatial'

const singleFaces = ['flip-in-x', 'flip-in-y', 'flip-out-x', 'flip-out-y', 'card-flip-x', 'card-flip-y']

export default function Spatial({ preset: selected }: Readonly<{ preset?: EffectName }>) {
  const book = useKui('book-page-turn 900ms ease-in-out')
  const fold = useKui('fold-panel 650ms ease-out')
  const single = singleFaces.find(name => name === selected) ?? 'card-flip-y'
  const flip = useKui(`${single} 900ms ease-in-out`)
  const cube = useKui('cube-rotate parts:cube tumble:true 3000ms linear')
  return (
    <ScrollView contentContainerStyle={styles.content}>
      <Kui parts={{
        front: <View style={[styles.surface, styles.front]}><Button title="Front action" onPress={() => Alert.alert('Front action')} /></View>,
        back: <View style={[styles.surface, styles.back]}><Button title="Back action" onPress={() => Alert.alert('Back action')} /></View>,
      }} fx="flip-card 700ms" />
      <Kui style={[styles.surface, styles.front]} motion={book}><Text>Left-bound page</Text></Kui>
      <View style={styles.controls}>
        <Button title="Turn page" onPress={book.restart} />
        <Button title="Reverse page" onPress={() => { book.reverse(); book.play() }} />
      </View>
      <Kui style={[styles.surface, styles.back]} motion={fold}><Text>Top-hinged panel</Text></Kui>
      <Button title="Unfold panel" onPress={fold.restart} />
      <Kui.Text style={[styles.surface, styles.front]} motion={flip}>Single surface</Kui.Text>
      <Button title="Spin single surface" onPress={flip.restart} />
      <Kui motion={cube} parts={cubeParts} />
      <Button title="Tumble cube" onPress={cube.restart} />
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  content: { gap: 12, padding: 16 },
  surface: { minHeight: 72, padding: 16, justifyContent: 'center', borderRadius: 8 },
  front: { backgroundColor: '#b9dbf5' },
  back: { backgroundColor: '#fec86a' },
  controls: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  face: { flex: 1, alignItems: 'center', justifyContent: 'center' },
})

const cubeParts = Object.fromEntries([
  ['front', '#b9dbf5'], ['back', '#fec86a'], ['right', '#a5dcbe'],
  ['left', '#ecb2c8'], ['top', '#cbb9f5'], ['bottom', '#f5da94'],
].map(([label, backgroundColor]) => [label!, <View style={[styles.face, { backgroundColor }]}><Text>{label}</Text></View>]))
