import { StatusBar } from 'expo-status-bar'
import { StyleSheet, Text } from 'react-native'
// The public path, as an app installed from npm would write it. Static content for now: a `Kui`
// resolves and validates its declaration, and playback arrives in a later commit.
import { Kui } from 'kuinetic/native'

export default function App() {
  return (
    <Kui.Provider>
      <Kui fx="fade-up 400ms" style={styles.container}>
        <Text>kuinetic/native smoke screen</Text>
        <StatusBar style="auto" />
      </Kui>
    </Kui.Provider>
  )
}

const styles = StyleSheet.create({
  container: { flex: 1, alignItems: 'center', justifyContent: 'center' },
})
