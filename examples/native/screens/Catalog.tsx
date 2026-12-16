import { useState } from 'react'
import { Button, FlatList, Text, TextInput, View } from 'react-native'
import type { EffectName } from 'kuinetic/native'
import { Kui, nativeCatalog, useKui } from 'kuinetic/native'

export const title = 'Preset catalog'

export default function Catalog({ openExample, exampleTitle }: Readonly<{
  openExample: (id: string, preset: EffectName) => void
  exampleTitle: (id: string) => string
}>) {
  const [query, setQuery] = useState('')
  const motion = useKui({ effect: 'scene', progress: 'time', duration: 400, ease: 'linear' })
  const results = nativeCatalog.filter(({ name }) => name.includes(query.trim().toLowerCase()))
  return (
    <FlatList
      data={results}
      keyExtractor={(entry) => entry.name}
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={{ gap: 8 }}
      ListHeaderComponent={<View style={{ gap: 8 }}>
        <Text>Software support only. Device verification is pending.</Text>
        <Kui motion={motion} style={{ padding: 12 }}>
          <Kui.Text fx="fade-in 250ms">Advanced object declaration</Kui.Text>
          <Kui fx={{ effect: 'scene-step', from: 0, to: 1, x: '0->80px' }}>
            <View style={{ width: 30, height: 30, backgroundColor: '#176181' }} />
          </Kui>
        </Kui>
        <Button title="Replay scene" onPress={motion.restart} />
        <TextInput accessibilityLabel="Filter catalog by effect name" placeholder="Find an effect" value={query} onChangeText={setQuery} />
      </View>}
      ListEmptyComponent={<Text>No matching presets.</Text>}
      renderItem={({ item }) => item.status === 'unsupported'
        ? <Text selectable>{item.name} · {item.status} · {item.reason}</Text>
        : <View>
          <Text selectable>{item.name} · {item.status}</Text>
          <Button title={`Open ${exampleTitle(item.example)}`} accessibilityLabel={`Open the ${item.name} family example`}
            onPress={() => openExample(item.example, item.name)} />
        </View>}
    />
  )
}
