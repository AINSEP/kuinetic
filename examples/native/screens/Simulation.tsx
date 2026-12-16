import type { EffectName } from 'kuinetic/native'
import { useEffect, useState } from 'react'
import { Button, StyleSheet, Text, View } from 'react-native'
import { Kui, useKui } from 'kuinetic/native'

export const title = 'Simulation'

const presets = [
  ['Particle dissolve', 'particle-dissolve count:48 radius:65 color:#f3d34a'],
  ['Fluid trail', 'fluid-trail size:32 color:#51c8d7'],
  ['Cursor fluid', 'cursor-fluid size:18 viscosity:0.7 color:#f4877d'],
  ['Fluid cursor', 'fluid-cursor size:44 viscosity:0.96 color:#b5a1fc'],
] as const

export default function Simulation({ preset: selected }: Readonly<{ preset?: EffectName }>) {
  const [preset, setPreset] = useState(() => Math.max(0, presets.findIndex(([, fx]) => fx.split(' ')[0] === selected)))
  const [paused, setPaused] = useState(false)
  const motion = useKui(presets[preset]![1])
  useEffect(() => {
    if (paused) motion.pause()
    else motion.play()
  }, [motion, paused])
  return (
    <View style={styles.content}>
      <Text>Drag a finger across the surface.</Text>
      <Kui motion={motion} style={styles.stage} />
      <Button title={paused ? 'Resume' : 'Pause'} onPress={() => setPaused((value) => !value)} />
      {presets.map(([label], index) => (
        <Button key={label} title={label} disabled={index === preset} onPress={() => setPreset(index)} />
      ))}
    </View>
  )
}

const styles = StyleSheet.create({
  content: { gap: 8 },
  stage: { height: 200, borderRadius: 8, overflow: 'hidden', backgroundColor: '#14243a' },
})
