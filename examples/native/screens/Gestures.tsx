import type { EffectName } from 'kuinetic/native'
import { useState } from 'react'
import { Button, StyleSheet, Text, View } from 'react-native'
import { Kui } from 'kuinetic/native'

export const title = 'Gestures'

const presets = ['Bounded', 'Wrapping', 'Nested', 'Release', 'Re-grab', 'Swipe', 'Long press'] as const

function initialGesture(selected?: EffectName): (typeof presets)[number] {
  switch (selected) {
    case 'long-press': return 'Long press'
    case 'swipe': case 'swipe-x': case 'swipe-y': return 'Swipe'
    case 'elastic-pull': case 'rubber-band': case 'snap-back': return 'Release'
    case 'throwable': case 'drag-inertia': return 'Re-grab'
    default: return 'Bounded'
  }
}

export default function Gestures({ preset: selected }: Readonly<{ preset?: EffectName }>) {
  const [preset, setPreset] = useState<(typeof presets)[number]>(initialGesture(selected))
  const [narrow, setNarrow] = useState(false)
  const [result, setResult] = useState('')
  return (
    <View style={styles.screen}>
      <View style={styles.controls}>
        {presets.map((name) => <Button key={name} title={name} disabled={name === preset} onPress={() => {
          setPreset(name)
          setResult('')
        }} />)}
      </View>
      {preset === 'Bounded' && <>
        <View style={[styles.stage, { width: narrow ? 148 : 240 }]}>
          <Kui fx={selected === 'drag' || selected === 'drag-y' ? selected : 'drag-x limits:parent bounds:40 detents:"0 90 180"'} style={styles.handle}><Text>Drag</Text></Kui>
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
      {preset === 'Release' && <>
        <Text>Pull each handle and let it spring back.</Text>
        <Kui fx="elastic-pull axis:x" style={styles.handle}><Text>Elastic</Text></Kui>
        <Kui fx="rubber-band axis:x" style={styles.handle}><Text>Rubber</Text></Kui>
        <Kui fx="snap-back axis:x" style={styles.handle}><Text>Snap back</Text></Kui>
      </>}
      {preset === 'Re-grab' && <>
        <Text>Flick the handle, then catch it while it moves.</Text>
        <View style={styles.stage}>
          <Kui fx={`${selected === "drag-inertia" ? selected : "throwable"} axis:x limits:parent`} style={styles.handle}
            inputs={{ onGestureComplete: () => setResult('Settled') }}><Text>Throw</Text></Kui>
        </View>
      </>}
      {preset === 'Swipe' && (
        <Kui fx={`${selected === "swipe" || selected === "swipe-y" ? selected : "swipe-x"} velocity:300`} style={styles.stage}
          inputs={{ onSwipe: (direction) => setResult(direction) }}><Text>Swipe across this surface</Text></Kui>
      )}
      {preset === 'Long press' && (
        <Kui.Pressable fx="long-press 650ms" style={styles.stage}
          inputs={{ onLongPress: () => setResult('Hold complete') }}><Text>Hold for 650 ms</Text></Kui.Pressable>
      )}
      {result && <Text accessibilityLiveRegion="polite">{result}</Text>}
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
