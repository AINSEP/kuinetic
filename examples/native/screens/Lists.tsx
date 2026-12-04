import { useState } from 'react'
import { Button, StyleSheet, Text, View } from 'react-native'
import { Kui } from 'kuinetic/native'

export const title = 'Lists'

const FIRST_ROWS = ['A', 'B']
const MORE_ROWS = Array.from({ length: 80 }, (_, index) => `Row ${index + 3}`)
const VIEWABILITY = { itemVisiblePercentThreshold: 50 }
const rowKey = (item: string) => item

export default function Lists() {
  const [reversed, setReversed] = useState(false)
  const [removed, setRemoved] = useState(false)
  const first = reversed ? [...FIRST_ROWS].reverse() : FIRST_ROWS
  const rows = [...first.filter((item) => !removed || item !== 'A'), ...MORE_ROWS]
  return (
    <View style={styles.screen}>
      <Text>Rows animate once. Scroll away and back, then remove and return A to replay its entrance.</Text>
      <View style={styles.controls}>
        <Button title="Swap A and B" onPress={() => setReversed(!reversed)} />
        <Button title={removed ? 'Return A' : 'Remove A'} onPress={() => setRemoved(!removed)} />
      </View>
      <Kui.FlatList
        data={rows}
        keyExtractor={rowKey}
        viewabilityConfig={VIEWABILITY}
        initialNumToRender={5}
        windowSize={3}
        contentContainerStyle={styles.rows}
        renderItem={({ item }) => (
          <Kui style={styles.row} fx="fade-up 500ms on:enter threshold:50%">
            <Text>{item}</Text>
          </Kui>
        )}
      />
    </View>
  )
}

const styles = StyleSheet.create({
  screen: { flex: 1, gap: 12 },
  controls: { flexDirection: 'row', justifyContent: 'space-between' },
  rows: { gap: 8, padding: 8 },
  row: { backgroundColor: '#e3eaf4', borderRadius: 8, justifyContent: 'center', minHeight: 88, paddingHorizontal: 16 },
})
