import { useState } from 'react'
import { Button, StyleSheet, Text, View } from 'react-native'
import { Kui } from 'kuinetic/native'

export const title = 'Gestures'

const presets = ['Bounded', 'Wrapping', 'Nested'] as const

export default function Gestures() {
  const [preset, setPreset] = useState<(typeof presets)[number]>('Bounded')
  const [narrow, setNarrow] = useState(false)
  return (
    <View style={styles.screen}>
      <View style={styles.controls}>
        {presets.map((name) => <Button key={name} title={name} disabled={name === preset} onPress={() => setPreset(name)} />)}
      </View>
      {preset === 'Bounded' && <>
        <View style={[styles.stage, { width: narrow ? 148 : 240 }]}>
          <Kui fx={'drag-x limits:parent bounds:40 detents:"0 90 180"'} style={styles.handle}><Text>Drag</Text></Kui>
        </View>
        <Button title={narrow ? 'Widen bounds' : 'Narrow bounds'} onPress={() => setNarrow(!narrow)} />
      </>}
      {preset === 'Wrapping' && (
        <View style={[styles.stage, styles.clip]}>
          <Kui fx="drag-x wrap:80" style={styles.track}>
            {[0, 1, 2, 3, 4].map((tile) => <View key={tile} style={styles.tile}><Text>◆</Text></View>)}
          </Kui>
        </View>
      )}
      {preset === 'Nested' && (
        <Kui.ScrollView style={styles.scroll} contentContainerStyle={styles.content}>
          <Text>Scroll vertically or drag the handle horizontally.</Text>
          <View style={styles.stage}>
            <Kui fx="drag-x limits:parent" style={styles.handle}><Text>Drag</Text></Kui>
          </View>
          <View style={styles.spacer} />
          <Text>End of scroll area</Text>
        </Kui.ScrollView>
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  screen: { flex: 1, gap: 12 },
  controls: { flexDirection: 'row', flexWrap: 'wrap' },
  stage: { height: 64, width: 240, justifyContent: 'center', backgroundColor: '#e4eff5', borderRadius: 8 },
  clip: { overflow: 'hidden' },
  handle: { width: 60, height: 48, alignItems: 'center', justifyContent: 'center', backgroundColor: '#8dc8e8', borderRadius: 8 },
  track: { width: 400, left: -80, height: 48, flexDirection: 'row' },
  tile: { width: 80, height: 48, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: '#527e95' },
  scroll: { flex: 1 },
  content: { gap: 16 },
  spacer: { height: 600 },
})
