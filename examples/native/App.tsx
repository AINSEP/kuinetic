import { useEffect } from 'react'
import { StatusBar } from 'expo-status-bar'
import { StyleSheet, Text } from 'react-native'
// The public path, as an app installed from npm would write it. Static content for now: the
// playhead runs (`useKui`), and styles follow in a later commit.
import { Kui, useKui } from 'kuinetic/native'

export default function App() {
  const motion = useKui('fade-up 400ms')
  useEffect(() => motion.play(), [motion])
  return (
    <Kui.Provider>
      <Kui motion={motion} style={styles.container}>
        <Text>kuinetic/native smoke screen</Text>
        <StatusBar style="auto" />
      </Kui>
    </Kui.Provider>
  )
}

const styles = StyleSheet.create({
  container: { flex: 1, alignItems: 'center', justifyContent: 'center' },
})
