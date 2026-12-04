import { StatusBar } from 'expo-status-bar'
import { StyleSheet, Text, View } from 'react-native'
// The public path, as an app installed from npm would write it. The entry is type-only for now
// (the runtime `Kui`/`useKui` arrive in a later commit): the bare import makes Metro resolve and
// bundle the real `kuinetic/native` module, which `npm run verify:native` checks for.
import 'kuinetic/native'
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
