import type { EffectName } from 'kuinetic/native'
import { useMemo, useState } from 'react'
import { Button, StyleSheet, Text, View, useWindowDimensions } from 'react-native'
import { Kui } from 'kuinetic/native'
import type { KuiPlayer } from 'kuinetic/native'

export const title = 'Scroll'
const cards = Array.from({ length: 6 }, (_, i) => `Card ${i + 1}`)
const modes = ['Range', 'Direction', 'Nested source', 'Pin and strip', 'Nested pin', 'Snap', 'Spy', 'Scrub'] as const

function ScrollNavigation({ snap, horizontal }: Readonly<{ snap: boolean; horizontal: boolean }>) {
  const [active, setActive] = useState<string | null>(null)
  const [request, setRequest] = useState<{ key: string }>()
  return (
    <>
      <Text accessibilityLiveRegion="polite">{active ?? 'No active section'}</Text>
      <View style={styles.buttons}>
        {cards.map((card) => <Button key={card} title={card} onPress={() => setRequest({ key: card })} />)}
      </View>
      <Kui.ScrollView
        horizontal={horizontal}
        fx={snap ? `scroll-snap-${horizontal ? 'x' : 'y'} align:center, smooth-scroll-to` : 'scroll-spy offset-top:40px, smooth-scroll-to'}
        parts={sections}
        inputs={{ scrollToSection: request, onActiveSectionChange: setActive }}
      />
    </>
  )
}

function ScrollScrub() {
  const [time, setTime] = useState(0)
  const { height } = useWindowDimensions()
  const player = useMemo<KuiPlayer>(() => ({ duration: 20, seek: setTime }), [])
  return (
    <Kui.ScrollView>
      <Kui fx="sequence-scrub distance:240px" parts={frames} />
      <Kui fx="video-scrub distance:240px spacer:true" inputs={{ player }} style={styles.pin}>
        <Text>Player position {time.toFixed(1)} / 20 seconds</Text>
      </Kui>
      <View style={[styles.section, { minHeight: height }]}><Text>End of scrub</Text></View>
    </Kui.ScrollView>
  )
}

function controls(mode: (typeof modes)[number], selected?: EffectName) {
  if (mode === 'Snap' || mode === 'Spy') return <ScrollNavigation key={mode} snap={mode === 'Snap'} horizontal={selected === 'scroll-snap-x'} />
  if (mode === 'Scrub') return <ScrollScrub />
}

const rangePresets = ['parallax-y', 'parallax-scale', 'depth-layer', 'scroll-skew']
const scrollModes: Partial<Record<EffectName, (typeof modes)[number]>> = {
  'parallax-x': 'Direction', 'parallax-rotate': 'Nested source',
  'pin-section': 'Pin and strip', 'pin-until': 'Pin and strip', 'stacking-cards': 'Pin and strip',
  'horizontal-scroll': 'Pin and strip', 'pin-spacer': 'Nested pin',
  'scroll-snap-x': 'Snap', 'scroll-snap-y': 'Snap', 'smooth-scroll-to': 'Snap', 'scroll-spy': 'Spy',
  'sequence-scrub': 'Scrub', 'video-scrub': 'Scrub',
}

export default function Scroll({ preset: selected }: Readonly<{ preset?: EffectName }>) {
  const [mode, setMode] = useState<(typeof modes)[number]>(() => selected ? scrollModes[selected] ?? 'Range' : 'Range')
  const [progress, setProgress] = useState(0)
  return (
    <>
      <View style={styles.buttons}>
        {modes.map((name) => <Button key={name} title={name} onPress={() => setMode(name)} />)}
      </View>
      {controls(mode, selected) ?? (mode === 'Direction' ? (
        <Kui.FlatList horizontal data={cards} keyExtractor={(card) => card} renderItem={({ item }) =>
          <Kui style={styles.tile} fx="parallax-x distance:24px ease:linear timeline:'view inline' range:'cover 0% cover 100%'">
            <Text>{item}</Text>
          </Kui>} />
      ) : (
        <Kui.ScrollView key={mode} nestedScrollEnabled>
          <View style={styles.indicators}>
            <Kui style={styles.ring} fx="scroll-progress-ring ease:linear timeline:scroll" />
            <Kui style={styles.bar} fx={`${selected === "scroll-progress-bar-y" ? selected : "scroll-progress-bar"} ease:linear timeline:scroll`} />
          </View>
          {(selected === 'scroll-progress' || selected === 'scrollytelling-step') && (
            <Kui fx={`${selected} timeline:scroll`} inputs={{ onScrollProgress: ({ progress }) => setProgress(progress) }}>
              <Text>Scroll progress {Math.round(progress * 100)}%</Text>
            </Kui>
          )}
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
              <Kui style={styles.pin} fx={`${selected === "pin-until" ? selected : "pin-section"} distance:200px`}><Text>Pinned for 200 points</Text></Kui>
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
            <Kui key={card} style={styles.tile} fx={`${rangePresets.find(name => name === selected) ?? 'scroll-fade opacity:0.2'} ease:linear timeline:view range:'entry 0% contain 50%'`}>
              <Text>{card}</Text>
            </Kui>
          ))}
        </Kui.ScrollView>
      ))}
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
  section: { height: 220, alignItems: 'center', justifyContent: 'center', backgroundColor: '#c7d2fe' },
  tile: { margin: 12, width: 180, height: 112, alignItems: 'center', justifyContent: 'center', backgroundColor: '#c7d2fe' },
})

const sections = Object.fromEntries(cards.map((card) => [card, <View style={styles.section}><Text>{card}</Text></View>]))
const frames = Object.fromEntries(['#e0e7ff', '#a5b4fc', '#818cf8', '#6366f1'].map((color, index) => [
  `frame-${index + 1}`, <View style={[styles.pin, { backgroundColor: color }]}><Text>Frame {index + 1} of 4</Text></View>,
]))
