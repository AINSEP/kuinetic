/// <reference types="expo/types" />

import { useState } from 'react'
import type { ComponentType } from 'react'
import { StatusBar } from 'expo-status-bar'
import { Button, ScrollView, StyleSheet, Text, View } from 'react-native'
import { Kui } from 'kuinetic/native'

interface Screen {
  title: string
  default: ComponentType
}

const modules = require.context('./screens', false, /\.tsx$/)
const screens = modules.keys().sort().map((key) => ({ key, screen: modules<Screen>(key) }))

export default function App() {
  const [screen, setScreen] = useState<Screen>()
  const Screen = screen?.default
  return (
    <Kui.Provider>
      <StatusBar style="auto" />
      {screen && Screen ? (
        <View style={styles.screen}>
          <Button title="All examples" onPress={() => setScreen(undefined)} />
          <Text accessibilityRole="header" style={styles.title}>{screen.title}</Text>
          <Screen />
        </View>
      ) : (
        <ScrollView contentContainerStyle={styles.menu}>
          <Text accessibilityRole="header" style={styles.title}>kUInetic Native</Text>
          {screens.map(({ key, screen: entry }) =>
            <Button key={key} title={entry.title} onPress={() => setScreen(entry)} />)}
        </ScrollView>
      )}
    </Kui.Provider>
  )
}

const styles = StyleSheet.create({
  menu: { flexGrow: 1, justifyContent: 'center', padding: 24, gap: 16 },
  screen: { flex: 1, padding: 24, paddingTop: 48, gap: 16 },
  title: { fontSize: 28, fontWeight: 'bold' },
})
