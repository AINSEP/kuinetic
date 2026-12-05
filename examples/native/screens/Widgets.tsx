import { StyleSheet, Text, View } from 'react-native'
import { Circle, Rect, Svg } from 'react-native-svg'
import { Kui } from 'kuinetic/native'
import type { ShowcaseInputs } from 'kuinetic/native'

export const title = 'Widgets'

function artwork(ground: string, sun: string) {
  return <Svg width="100%" height="100%" viewBox="0 0 280 160" preserveAspectRatio="xMidYMid slice">
    <Rect width={280} height={160} fill={ground} />
    <Circle cx={222} cy={44} r={30} fill={sun} />
    <Circle cx={60} cy={165} r={90} fill="#fff" opacity={0.25} />
  </Svg>
}

const parts = {
  morning: artwork('#306897', '#ffee8b'),
  noon: artwork('#207666', '#fff0ad'),
  night: artwork('#1c2346', '#aac3e7'),
  sun: <Text>The sun stays aligned while each layer reveals a different palette.</Text>,
  hill: <Text>The hill sits close to the left edge of the media box.</Text>,
}
const media = ['morning', 'noon', 'night']

// Tiny synthetic skies encoded inline, so the example needs neither network images nor assets.
const gallery: NonNullable<ShowcaseInputs['lightbox']> = {
  images: [
    { key: 'morning', label: 'Morning', source: { width: 28, height: 16, uri: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABwAAAAQCAIAAACKrYi4AAAAOUlEQVR4nGMwyJhOdcRAieb/77ohiGqGwk3ENJdMQ9FMRDN32BtKkzBFMxdNnCJDcaFRQ0cNpTICAKqVQewTwgvuAAAAAElFTkSuQmCC' } },
    { key: 'missing', label: 'Missing source' },
    { key: 'night', label: 'Night', source: { width: 28, height: 16, uri: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABwAAAAQCAIAAACKrYi4AAAAOUlEQVR4nGOQUXajOmKgRPOqw88hiGqGwk3ENJdMQ9FMRDN32BtKkzBFMxdNnCJDcaFRQ0cNpTICAMyHK7szeqq9AAAAAElFTkSuQmCC' } },
  ],
}

export default function Widgets() {
  return <Kui.ScrollView contentContainerStyle={styles.content}>
    <Text style={styles.label}>Framed artwork</Text>
    <Kui fx="device-frame kind:phone" style={styles.stage}>{parts.morning}</Kui>
    <Text style={styles.label}>Three-way comparison</Text>
    <Text>Drag either line or adjust a divider with your screen reader.</Text>
    <Kui fx="compare" parts={parts} inputs={{ showcase: { media } }} style={styles.stage} />
    <Text style={styles.label}>Edge hotspots</Text>
    <Kui fx="device-frame kind:browser, hotspots" parts={parts}
      inputs={{ showcase: { hotspots: { sun: { x: 96, y: 8, label: 'Sun' }, hill: { x: 8, y: 82, label: 'Hill' } } } }}
      style={styles.stage}>{parts.noon}</Kui>
    <Text style={styles.label}>Image gallery and opening flight</Text>
    <Text>Open Night to start at 2 / 2. Next is disabled at the end. Pinch to zoom or use the buttons to browse.</Text>
    <Kui fx="lightbox flight:true loop:false" inputs={{ showcase: { lightbox: gallery } }} />
    <Text style={styles.label}>Opening pose and looping gallery</Text>
    <Kui fx="lightbox-open 350ms scale:0.9" inputs={{ showcase: { lightbox: gallery } }} />
    <View style={styles.space} />
  </Kui.ScrollView>
}

const styles = StyleSheet.create({
  content: { gap: 10, padding: 12 },
  stage: { width: '100%', height: 190 },
  label: { fontWeight: '700', fontSize: 18 },
  space: { height: 12 },
})
