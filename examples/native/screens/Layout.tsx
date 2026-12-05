import type { EffectName } from 'kuinetic/native'
import { useState } from 'react'
import { Button, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native'
import { Kui } from 'kuinetic/native'

export const title = 'Layout'

const cards = ['A', 'B', 'C', 'D', 'E', 'F']

const presets = ['Reorder', 'Accordion', 'Expansion', 'Tabs'] as const
type Preset = typeof presets[number]

const flipEffects = ['flip-reorder', 'flip-filter', 'flip-sort', 'flip-shuffle', 'grid-to-list', 'masonry-reflow']

export default function Layout({ preset: selected }: Readonly<{ preset?: EffectName }>) {
  const [preset, setPreset] = useState<Preset>(() => {
    switch (selected) {
      case 'accordion-height': return 'Accordion'
      case 'expand-to-modal': return 'Expansion'
      case 'tab-indicator-slide': return 'Tabs'
      default: return 'Reorder'
    }
  })
  return (
    <View style={styles.screen}>
      <View style={styles.picker}>
        {presets.map((item) => <Pressable key={item} accessibilityRole="button"
          accessibilityState={{ selected: preset === item }} onPress={() => setPreset(item)}>
          <Text style={[styles.choice, preset === item && styles.selected]}>{item}</Text>
        </Pressable>)}
      </View>
      {preset === 'Reorder' && <Reorder effect={flipEffects.find(effect => effect === selected)} />}
      {preset === 'Accordion' && <Accordion />}
      {preset === 'Expansion' && <Expansion />}
      {preset === 'Tabs' && <Tabs />}
    </View>
  )
}

function Reorder({ effect = "grid-to-list" }: Readonly<{ effect?: string }>) {
  const [order, setOrder] = useState(cards)
  const [filtered, setFiltered] = useState(false)
  const [list, setList] = useState(false)
  const [width, setWidth] = useState(useWindowDimensions().width)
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
        <Kui fx={`${effect} 450ms leave:fade cascade:65ms cols:auto`} style={styles.grid}>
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

function Accordion() {
  const [open, setOpen] = useState(true)
  const [more, setMore] = useState(false)
  return (
    <>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} onPress={() => setOpen(!open)}>
        <Text style={styles.choice}>Details</Text>
      </Pressable>
      <Button title={more ? 'Show less' : 'Show more'} onPress={() => setMore(!more)} />
      <Kui fx="accordion-height 650ms" inputs={{ open }} parts={{ content: (
        <View style={styles.panel}>
          <Text>The panel follows the size of its content.</Text>
          {more && <Text>Extra text changes the natural height. Try closing and reopening the panel before it finishes moving.</Text>}
        </View>
      ) }} />
    </>
  )
}

function Expansion() {
  const [open, setOpen] = useState(false)
  return (
    <Kui fx="expand-to-modal 550ms" inputs={{ open }} parts={{
      anchor: <Button title="Open details" onPress={() => setOpen(true)} />,
      destination: (
        <View style={styles.panel}>
          <Text style={styles.label}>Details</Text>
          <Text>This live panel expands from the button.</Text>
          <Button title="Close details" onPress={() => setOpen(false)} />
        </View>
      ),
    }} />
  )
}

function Tabs() {
  const [activeKey, setActiveKey] = useState('Today')
  const [long, setLong] = useState(false)
  return (
    <>
      <Button title="Change label width" onPress={() => setLong(!long)} />
      <Kui fx="tab-indicator-slide 450ms" inputs={{ activeKey }} style={styles.picker}
        parts={{ indicator: <View style={styles.indicator} /> }}>
        {['Today', 'This week', 'Archive'].map((item) => (
          <Pressable key={item} accessibilityRole="tab" accessibilityState={{ selected: activeKey === item }}
            onPress={() => setActiveKey(item)} style={styles.tab}>
            <Text>{item === 'Today' && long ? 'All day today' : item}</Text>
          </Pressable>
        ))}
      </Kui>
    </>
  )
}

const styles = StyleSheet.create({
  screen: { gap: 8 },
  picker: { flexDirection: 'row', gap: 4 },
  choice: { padding: 8, color: '#183A56' },
  selected: { backgroundColor: '#D9E9F8', fontWeight: '600' },
  panel: { gap: 8, padding: 16, backgroundColor: '#D9E9F8', borderRadius: 8 },
  tab: { padding: 10 },
  indicator: { height: 3, backgroundColor: '#21609B' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  card: { height: 64, backgroundColor: '#D9E9F8', borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  label: { color: '#183A56', fontSize: 20, fontWeight: '600' },
})
