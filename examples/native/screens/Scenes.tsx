import type { EffectName } from 'kuinetic/native'
import { useState } from 'react'
import { Button, StyleSheet, Text, View } from 'react-native'
import { Kui, useKui } from 'kuinetic/native'
import type { KuiAudioSource } from 'kuinetic/native'

export const title = 'Scenes'

const audio: KuiAudioSource = {
  subscribe(frame) {
    let tick = 0
    const timer = globalThis.setInterval(() => {
      const data = new Uint8Array(128)
      data.fill(Math.round(127.5 * (1 - Math.cos(tick++ / 3))), 1, 8)
      frame({ kind: 'spectrum', sampleRate: 8192, data })
    }, 80)
    return () => globalThis.clearInterval(timer)
  },
}

function Window() {
  return (
    <Kui fx="scene-step from:.25 to:.75 x:0->100px opacity:.2->1" style={styles.card}>
      <Text>Window .25–.75</Text>
    </Kui>
  )
}

function Layers() {
  return (
    <>
      <Kui fx="camera-layer z:-100" style={[styles.layer, styles.back]}><Text>Far</Text></Kui>
      <Kui fx="camera-layer z:120" style={[styles.layer, styles.front]}><Text>Near</Text></Kui>
    </>
  )
}

export default function Scenes({ preset: selected }: Readonly<{ preset?: EffectName }>) {
  const [preset, choose] = useState<'time' | 'scroll' | 'touch' | 'audio'>(selected === 'camera-scene' || selected === 'camera-layer' ? 'touch' : 'time')
  const motion = useKui('scene progress:time duration:1000 on:manual')
  return (
    <>
      <View style={styles.buttons}>
        {(['time', 'scroll', 'touch', 'audio'] as const).map((id) => <Button key={id} title={id} onPress={() => choose(id)} />)}
      </View>
      {preset === 'time' && <>
        <Button title="Replay" onPress={() => motion.restart()} />
        <Kui motion={motion} style={styles.stage}><Window /></Kui>
      </>}
      {preset === 'scroll' && (
        <Kui.ScrollView style={styles.scroll}>
          <View style={styles.spacer}><Text>Scroll into the scene</Text></View>
          <Kui fx="scene progress:scroll" style={styles.stage}><Window /></Kui>
          <View style={styles.spacer}><Text>Scroll out of the scene</Text></View>
        </Kui.ScrollView>
      )}
      {preset === 'touch' && <Kui fx="camera-scene mouse-tilt:on" style={styles.stage}><Layers /></Kui>}
      {preset === 'audio' && (
        <Kui fx="audio-source smoothing:0.5" inputs={{ audio }}>
          <Kui fx="camera-scene audio:bass mouse-tilt:off" style={styles.stage}><Layers /></Kui>
        </Kui>
      )}
    </>
  )
}

const styles = StyleSheet.create({
  buttons: { flexDirection: 'row', justifyContent: 'space-between', flexWrap: 'wrap' },
  stage: { height: 150, justifyContent: 'center', backgroundColor: '#e2e8f0' },
  card: { alignSelf: 'flex-start', padding: 10, backgroundColor: '#67e8f9' },
  scroll: { height: 260 },
  spacer: { height: 240, justifyContent: 'center' },
  layer: { position: 'absolute', alignItems: 'center', justifyContent: 'center', width: 100, height: 68 },
  back: { left: '24%', top: 25, backgroundColor: '#a5b4fc' },
  front: { left: '39%', top: 49, backgroundColor: '#5eead4' },
})
