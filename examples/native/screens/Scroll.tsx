import { useState } from 'react'
import { Button, StyleSheet, Text, View } from 'react-native'
import { Kui } from 'kuinetic/native'

export const title = 'Scroll'
const cards = Array.from({ length: 6 }, (_, i) => `Card ${i + 1}`)
const modes = ['Range', 'Direction', 'Nested source', 'Pin and strip', 'Nested pin'] as const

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
          {mode === 'Pin and strip' && (
            <>
              <Kui style={styles.pin} fx="pin-section distance:200px"><Text>Pinned for 200 points</Text></Kui>
              <Kui fx="horizontal-scroll distance:300px">
                {cards.map((card) => <View key={card} style={styles.tile}><Text>{card}</Text></View>)}
              </Kui>
              <Kui style={styles.pin} fx="stacking-cards distance:240px"><Text>First card</Text></Kui>
              <Kui style={styles.pin} fx="stacking-cards distance:240px offset-top:20px"><Text>Second card</Text></Kui>
            </>
          )}
          {mode === 'Nested pin' && (
            <Kui.ScrollView nestedScrollEnabled style={styles.nestedPin}>
              <View style={styles.tile}><Text>Scroll here to pin the inner card</Text></View>
              <Kui style={styles.pin} fx="pin-spacer distance:200px"><Text>Inner pin</Text></Kui>
              <View style={styles.tile}><Text>Inner pin released</Text></View>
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
  nestedPin: { height: 240, borderWidth: 1, borderColor: '#4f46e5' },
  pin: { padding: 24, backgroundColor: '#a5b4fc' },
  tile: { margin: 12, width: 180, height: 112, alignItems: 'center', justifyContent: 'center', backgroundColor: '#c7d2fe' },
})
