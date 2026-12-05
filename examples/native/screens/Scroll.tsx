import { useState } from 'react'
import { Button, StyleSheet, Text, View } from 'react-native'
import { Kui } from 'kuinetic/native'

export const title = 'Scroll'
const cards = Array.from({ length: 6 }, (_, i) => `Card ${i + 1}`)
const modes = ['Range', 'Direction', 'Nested source'] as const

export default function Scroll() {
  const [mode, setMode] = useState<(typeof modes)[number]>('Range')
  return (
    <>
      <View style={styles.buttons}>
        {modes.map((name) => <Button key={name} title={name} onPress={() => setMode(name)} />)}
      </View>
      {mode === 'Direction' ? (
        <Kui.FlatList horizontal data={cards} keyExtractor={(card) => card} renderItem={({ item }) =>
          <Kui style={styles.tile} fx="parallax-x distance:24px ease:linear timeline:'view inline' range:'cover 0% cover 100%'">
            <Text>{item}</Text>
          </Kui>} />
      ) : (
        <Kui.ScrollView key={mode} nestedScrollEnabled>
          <View style={styles.indicators}>
            <Kui style={styles.ring} fx="scroll-progress-ring ease:linear timeline:scroll" />
            <Kui style={styles.bar} fx="scroll-progress-bar ease:linear timeline:scroll" />
          </View>
          {mode === 'Nested source' && (
            <Kui.ScrollView horizontal nestedScrollEnabled style={styles.nested}>
              {cards.map((card) => (
                <Kui key={card} style={styles.tile} fx="parallax-rotate ease:linear timeline:'scroll inline'">
                  <Text>{card}</Text>
                </Kui>
              ))}
            </Kui.ScrollView>
          )}
          {cards.map((card) => (
            <Kui key={card} style={styles.tile} fx="scroll-fade opacity:0.2 ease:linear timeline:view range:'entry 0% contain 50%'">
              <Text>{card}</Text>
            </Kui>
          ))}
        </Kui.ScrollView>
      )}
    </>
  )
}

const styles = StyleSheet.create({
  buttons: { flexDirection: 'row', flexWrap: 'wrap' },
  indicators: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  ring: { width: 36, height: 36 },
  bar: { height: 8, width: 140, backgroundColor: '#4f46e5' },
  nested: { height: 140 },
  tile: { margin: 12, width: 180, height: 112, alignItems: 'center', justifyContent: 'center', backgroundColor: '#c7d2fe' },
})
