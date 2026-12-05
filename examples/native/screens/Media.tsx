import type { EffectName } from 'kuinetic/native'
import { useState } from 'react'
import { Button, StyleSheet, Text, View } from 'react-native'
import { Circle, Path, Rect } from 'react-native-svg'
import { Kui, useKui } from 'kuinetic/native'

export const title = 'Media'

const samples = ['wipe-left', 'wipe-up', 'curtain-reveal', 'wipe-down', 'wipe-right', 'mask-reveal', 'wipe-circle', 'wipe-diagonal',
  'blur-in', 'blur-out', 'fade-blur-up', 'fade-blur-in', 'blur-up',
  'grayscale-hover', 'duotone-hover', 'saturate-hover', 'scroll-desaturate']
const framing = ['ken-burns', 'ken-burns-out', 'image-parallax-frame', 'before-after-wipe', 'slat-assemble', 'image-flight', 'line-boil']

// Tiny synthetic landscapes, encoded inline so the example needs no files or network.
const frames = [
  { uri: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABgAAAAPCAIAAABxxpiMAAAAYklEQVR4nGMQd0mgCmIYMIP+746EIIoMgpuCaRYJBqGZgmbWkDaIzDDKOLIcU/BJUy1psQY0BYKQjUBGmFqwGAQ3BYLQjMBlHAMeI4gxDotBeEwhxmkMRJpC0CwG4k3BbxYArsyvwPfxBRUAAAAASUVORK5CYII=' },
  { uri: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABgAAAAPCAIAAABxxpiMAAAAX0lEQVR4nGMQ0valCmIY+gb9eToXgigyCG4KplkkGIRmCppZQ8Wgrd23qRBGQFMgCFkwcvYqCCI21uCmwM2CG4GJsBuEZgQyIsYsBoKmEDQLYhwDMaYQYxYDkaYQNAsAT3WZlSQIMskAAAAASUVORK5CYII=' },
  { uri: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABgAAAAPCAIAAABxxpiMAAAAY0lEQVR4nGMQd0mgCmIYMIP+746EIIoMgpuCaRYJBqGZgmbWkDaIzDDKOLIcTeRJUy3JsQY0BYLgRiAjrFqwGAQ3BYLQTMFlHAMeIwgah90gPKYQ4zQGIk3BbxYQMRBvCn6zAKcHrEhuXN5CAAAAAElFTkSuQmCC' },
]
const destinations = [
  { x: 45, y: 22, width: 160, height: 96 },
  { x: 92, y: 8, width: 110, height: 130 },
]
const artwork = {
  media: <>
    <Rect width={200} height={120} fill="#174460" />
    <Circle cx={141} cy={43} r={23} fill="#ffbb59" />
    <Path d="M0 120 L59 35 L130 120 Z" fill="#68c4a7" />
    <Path d="M66 120 L117 66 L200 120 Z" fill="#e4827d" />
  </>,
}

export default function Media({ preset: selected }: Readonly<{ preset?: EffectName }>) {
  const [effect, setEffect] = useState<string>(selected ?? 'wipe-left')
  const [target, setTarget] = useState(0)
  const framed = framing.includes(effect)
  const flight = effect === 'image-flight'
  const boil = effect === 'line-boil'
  const declaration = effect === 'image-parallax-frame' ? 'image-parallax-frame timeline:scroll distance:25% linear'
    : effect === 'scroll-desaturate' ? 'scroll-desaturate timeline:scroll'
    : flight ? 'image-flight destination:detail lift:16px 1600ms ease-in-out'
    : boil ? 'line-boil fps:8' : `${effect} 850ms linear`
  const motion = useKui(declaration)
  const media = framed ? { viewBox: '0 0 200 120', image: frames[0], after: frames[1], frames,
    destinations: { detail: destinations[target]! } } : { viewBox: '0 0 200 120' }
  const physical = ['wipe-left', 'wipe-up', 'wipe-down', 'wipe-right', 'mask-reveal', 'curtain-reveal'].includes(effect)
  return <Kui.ScrollView contentContainerStyle={styles.content}>
    <Kui motion={motion} style={styles.stage} {...(!physical && { inputs: { media }, parts: framed ? undefined : artwork })}>
      {physical && <View style={styles.card}><Text style={styles.label}>Native card</Text></View>}
    </Kui>
    <View style={styles.controls}>
      <Button title="Replay" onPress={motion.restart} />
      <Button disabled={boil || effect === 'image-parallax-frame'} title="Seek to 50%" onPress={() => { motion.pause(); motion.seek(0.5) }} />
    </View>
    {flight && <Button title="Move destination" onPress={() => setTarget((index) => 1 - index)} />}
    {boil && <Button title="Hold frames" onPress={motion.pause} />}
    {[...samples, ...framing].map((name) => <Button key={name} title={name} disabled={name === effect} onPress={() => setEffect(name)} />)}
  </Kui.ScrollView>
}

const styles = StyleSheet.create({
  content: { gap: 8 }, controls: { flexDirection: 'row', gap: 12 },
  stage: { width: 250, height: 150, alignSelf: 'center' },
  card: { flex: 1, backgroundColor: '#174460', alignItems: 'center', justifyContent: 'center' },
  label: { color: '#fff', fontSize: 20 },
})
