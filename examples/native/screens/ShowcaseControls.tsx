import { StyleSheet, Text, View } from 'react-native'
import { Kui } from 'kuinetic/native'

export const title = 'Showcase controls'

export default function ShowcaseControls() {
  return (
    <Kui.ScrollView contentContainerStyle={styles.page}>
      <Kui fx="pause-scope" style={styles.panel}>
        <Text>Outer pause scope</Text>
        <Kui fx="pause-scope, slow-mo rate:0.25" style={styles.panel}>
          <Text>Inner pause scope and speed control</Text>
          <Kui fx="fade-in 2s repeat:infinite yoyo:true" style={styles.tile}><Text>Timed motion</Text></Kui>
        </Kui>
      </Kui>
      <Kui fx="switcher print:selection" parts={{
        'choice:A': <Text>Fade</Text>,
        'choice:B': <Text>Zoom</Text>,
        'stage:A': <Kui fx="fade-in 400ms"><Text>Fade stage</Text></Kui>,
        'stage:B': <Kui fx="zoom-in 400ms"><Text>Zoom stage</Text></Kui>,
      }} />
      <Text>Scroll to change the sticky artwork.</Text>
      <Kui fx="scroll-story offset-top:45vh" parts={{
        'section:A': <View style={styles.section}><Text>Step A · Start here</Text></View>,
        'section:B': <View style={styles.section}><Text>Step B · Keep scrolling</Text></View>,
        'section:C': <View style={styles.section}><Text>Step C · The media releases at the end</Text></View>,
        'media:A': <View style={[styles.tile, { backgroundColor: '#bfdbfe' }]}><Text>A</Text></View>,
        'media:B': <View style={[styles.tile, { backgroundColor: '#a7f3d0' }]}><Text>B</Text></View>,
        'media:C': <View style={[styles.tile, { backgroundColor: '#fde68a' }]}><Text>C</Text></View>,
      }} />
    </Kui.ScrollView>
  )
}

const styles = StyleSheet.create({
  page: { gap: 18 },
  panel: { gap: 8, padding: 12, backgroundColor: '#f1f5f9' },
  tile: { minHeight: 48, flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#bfdbfe' },
  section: { minHeight: 450, paddingVertical: 24 },
})
