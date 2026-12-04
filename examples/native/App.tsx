import { StatusBar } from 'expo-status-bar'
import { StyleSheet, Text, View } from 'react-native'
// The public path, as an app installed from npm would write it. Type-only for now: the runtime
// (`Kui`, `useKui`) arrives in a later commit, and this import proves the types resolve.
import type { Fx } from 'kuinetic/native'

const fx: Fx = 'fade-up 400ms'

export default function App() {
  return (
    <View style={styles.container}>
      <Text>kuinetic/native smoke screen</Text>
      <Text>{typeof fx === 'string' ? fx : 'object fx'}</Text>
      <StatusBar style="auto" />
    </View>
  )
}

const styles = StyleSheet.create({
  container: { flex: 1, alignItems: 'center', justifyContent: 'center' },
})
