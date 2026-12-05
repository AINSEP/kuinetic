import type { EffectName } from 'kuinetic/native'
import { Button, ScrollView, StyleSheet, Text } from 'react-native'
import { Kui, useKui } from 'kuinetic/native'

export const title = 'Tween'

export default function Tween({ preset: selected }: Readonly<{ preset?: EffectName }>) {
  const opacity = useKui(`${selected === 'tween-from' ? 'tween-from' : 'tween'} 1000ms linear opacity:1`)
  const waypoints = useKui("tween 1000ms linear x:'0,80,20' rotate:'0,30,0' rotate-ease:ease-in")
  const axes = useKui('tween 1000ms linear scale:1.2 scale-x:1.5')
  return (
    <ScrollView contentContainerStyle={styles.content}>
      <Kui.Text style={[styles.card, styles.base]} motion={opacity}>Base opacity 40%</Kui.Text>
      <Button title="Play opacity tween" onPress={opacity.restart} />
      <Kui.Text style={styles.card} motion={waypoints}>Three waypoints</Kui.Text>
      <Button title="Play waypoints" onPress={waypoints.restart} />
      <Kui.Text style={styles.card} motion={axes}>Scale x 1.5, y 1.2</Kui.Text>
      <Button title="Play scale tween" onPress={axes.restart} />
      <Kui.Pressable accessibilityRole="button" style={styles.card}
        fx="tween 1000ms linear toggle:true x:70 background-color:#fec86a">
        <Text>Tap to toggle</Text>
      </Kui.Pressable>
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  content: { gap: 16, padding: 16 },
  card: { backgroundColor: '#b9dbf5', borderRadius: 8, alignSelf: 'flex-start', padding: 12 },
  base: { opacity: 0.4 },
})
