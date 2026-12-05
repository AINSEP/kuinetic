import { useState } from 'react'
import { Button, ScrollView, Text, TextInput, View } from 'react-native'
import { Kui, nativeCatalog, useKui } from 'kuinetic/native'

export const title = 'Catalog'

export default function Catalog() {
  const [query, setQuery] = useState('')
  const motion = useKui({ effect: 'scene', progress: 'time', duration: 400, ease: 'linear' })
  const results = nativeCatalog.filter(({ name }) => name.includes(query.trim().toLowerCase()))
  return (
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 8 }}>
      <Text>Software support only. Device verification is pending.</Text>
      <Kui motion={motion} style={{ padding: 12 }}>
        <Kui.Text fx="fade-in 250ms">Advanced object declaration</Kui.Text>
        <Kui fx={{ effect: 'scene-step', from: 0, to: 1, x: '0->80px' }}>
          <View style={{ width: 30, height: 30, backgroundColor: '#176181' }} />
        </Kui>
      </Kui>
      <Button title="Replay scene" onPress={motion.restart} />
      <TextInput accessibilityLabel="Filter catalog by effect name" placeholder="Find an effect" value={query} onChangeText={setQuery} />
      {results.map((entry) => <Text key={entry.name} selectable>
        {entry.name} · {entry.status} · {entry.status === 'unsupported' ? entry.reason : entry.example}
      </Text>)}
    </ScrollView>
  )
}
