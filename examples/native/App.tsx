/// <reference types="expo/types" />

import { useState } from 'react'
import type { ComponentType } from 'react'
import { StatusBar } from 'expo-status-bar'
import { Button, ScrollView, StyleSheet, Text, View } from 'react-native'
import type { EffectName } from 'kuinetic/native'
import { Kui } from 'kuinetic/native'

interface Screen {
  title: string
  default: ComponentType<{
    openExample: (id: string, preset?: EffectName) => void
    preset?: EffectName
    exampleTitle: (id: string) => string
  }>
}

const modules = require.context('./screens', false, /\.tsx$/)
const screens = new Map(modules.keys().map((key) => [key.slice(2, -4), modules<Screen>(key)]))
const families = [...screens].filter(([id]) => id !== 'Catalog')
  .sort(([, a], [, b]) => a.title.localeCompare(b.title))
const exampleTitle = (id: string) => screens.get(id)?.title ?? id

export default function App() {
  const [{ id, preset }, setRoute] = useState<{ id: string; preset?: EffectName }>({ id: '' })
  const openExample = (id: string, preset?: EffectName) => setRoute({ id, preset })
  const screen = screens.get(id)
  const Screen = screen?.default
  return (
    <Kui.Provider>
      <StatusBar style="auto" />
      {screen && Screen ? (
        <View style={styles.screen}>
          <Button title="All examples" onPress={() => openExample('')} />
          <Text accessibilityRole="header" style={styles.title}>{screen.title}</Text>
          <Screen key={id} {...{ openExample, exampleTitle, preset }} />
        </View>
      ) : (
        <ScrollView contentContainerStyle={styles.menu}>
          <Text accessibilityRole="header" style={styles.title}>kUInetic Native</Text>
          <Text>Find an effect by name or open its family example. Behavior on devices is still unverified.</Text>
          <Button title="Find a preset in the catalog" onPress={() => openExample('Catalog')} />
          <Text accessibilityRole="header">Family examples</Text>
          {families.map(([key, entry]) =>
            <Button key={key} title={entry.title} onPress={() => openExample(key)} />)}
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
