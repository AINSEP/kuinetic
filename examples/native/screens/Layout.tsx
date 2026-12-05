import { useState } from 'react'
import { Button, StyleSheet, Text, View } from 'react-native'
import { Kui } from 'kuinetic/native'

export const title = 'Layout'

const cards = ['A', 'B', 'C', 'D', 'E', 'F']

export default function Layout() {
  const [order, setOrder] = useState(cards)
  const [filtered, setFiltered] = useState(false)
  const [list, setList] = useState(false)
  const [width, setWidth] = useState(0)
  const columns = list || width < 280 ? 1 : 2
  const columnWidth = (width - 12 * (columns - 1)) / columns
  return (
    <View style={styles.screen} onLayout={(event) => setWidth(event.nativeEvent.layout.width)}>
      <Button title={filtered ? 'Show all' : 'Filter'} onPress={() => setFiltered(!filtered)} />
      <Button title="Shuffle" onPress={() => setOrder((items) => {
        // eslint-disable-next-line sonarjs/pseudo-random -- This randomness only rearranges demo tiles.
        const next = items.map((item) => ({ item, roll: Math.random() }))
        next.sort((a, b) => a.roll - b.roll)
        return next.map(({ item }) => item)
      })} />
      <Button title={list ? 'Grid' : 'List'} onPress={() => setList(!list)} />
      {width > 0 && (
        <Kui fx="grid-to-list 450ms leave:fade cascade:65ms cols:auto" style={styles.grid}>
          {order.filter((item) => !filtered || !['B', 'D', 'F'].includes(item)).map((item) => (
            <Kui key={item} fx="fade-in 250ms" style={[styles.card, { width: columnWidth }]}>
              <Text style={styles.label}>{item}</Text>
            </Kui>
          ))}
        </Kui>
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  screen: { gap: 8 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  card: { height: 64, backgroundColor: '#D9E9F8', borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  label: { color: '#183A56', fontSize: 20, fontWeight: '600' },
})
