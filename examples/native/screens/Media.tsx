import { useState } from 'react'
import { Button, ScrollView, StyleSheet, Text, View } from 'react-native'
import { Circle, Path, Rect } from 'react-native-svg'
import { Kui, useKui } from 'kuinetic/native'

export const title = 'Media'

const samples = ['wipe-left', 'wipe-up', 'curtain-reveal', 'wipe-circle', 'wipe-diagonal', 'blur-in', 'blur-up',
  'grayscale-hover', 'duotone-hover', 'saturate-hover', 'scroll-desaturate']
const artwork = {
  media: <>
    <Rect width={200} height={120} fill="#174460" />
    <Circle cx={141} cy={43} r={23} fill="#ffbb59" />
    <Path d="M0 120 L59 35 L130 120 Z" fill="#68c4a7" />
    <Path d="M66 120 L117 66 L200 120 Z" fill="#e4827d" />
  </>,
}

export default function Media() {
  const [effect, setEffect] = useState('wipe-left')
  const motion = useKui(`${effect} 850ms linear`)
  const physical = samples.indexOf(effect) < 3
  return <ScrollView contentContainerStyle={styles.content}>
    <Kui motion={motion} style={styles.stage} {...(!physical && { inputs: { media: { viewBox: '0 0 200 120' } }, parts: artwork })}>
      {physical && <View style={styles.card}><Text style={styles.label}>Native card</Text></View>}
    </Kui>
    <View style={styles.controls}>
      <Button title="Replay" onPress={motion.restart} />
      <Button title="Seek to 50%" onPress={() => { motion.pause(); motion.seek(0.5) }} />
    </View>
    {samples.map((name) => <Button key={name} title={name} disabled={name === effect} onPress={() => setEffect(name)} />)}
  </ScrollView>
}

const styles = StyleSheet.create({
  content: { gap: 8 }, controls: { flexDirection: 'row', gap: 12 },
  stage: { width: 250, height: 150, alignSelf: 'center' },
  card: { flex: 1, backgroundColor: '#174460', alignItems: 'center', justifyContent: 'center' },
  label: { color: '#fff', fontSize: 20 },
})
