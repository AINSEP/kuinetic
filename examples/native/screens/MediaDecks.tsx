import type { EffectName } from 'kuinetic/native'
import { useMemo, useState } from 'react'
import { Button, StyleSheet, Text, TextInput, View } from 'react-native'
import { Kui } from 'kuinetic/native'
import type { KuiVideoClip } from 'kuinetic/native'
import { expoClip } from '../adapters/video'

export const title = 'Media decks'

const keys = ['A', 'B', 'C']
const colors = ['#164e63', '#4338a0', '#75374b']

function Frame({ item, index }: Readonly<{ item: string; index: number }>) {
  return <View style={[styles.frame, { backgroundColor: colors[index] }]}>
    <View style={styles.shape} />
    <Text style={styles.caption}>{item}</Text>
  </View>
}

function syntheticClip(): KuiVideoClip {
  return {
    create: () => ({
      duration: 2, seek() {}, play() {}, pause() {}, setMuted() {}, release() {},
      subscribe(listener) { listener('ready'); return () => {} },
    }),
    render: () => <View style={styles.signal} />,
  }
}

const signal = syntheticClip()
const keyExtractor = (item: string) => item
const renderHero = ({ item }: { item: string }) => <View style={styles.frame}><Text style={styles.caption}>{item}</Text></View>
const renderItem = ({ item, index }: { item: string; index: number }) => <Frame {...{ item, index }} />

function mediaPreset(selected?: EffectName) {
  switch (selected) {
    case 'video':
    case 'video-backdrop': return selected
    case 'bg':
    case 'background': return `${selected} autoplay:always`
    default: return 'video-hero'
  }
}

export default function MediaDecks({ preset: selected }: Readonly<{ preset?: EffectName }>) {
  const [draft, setDraft] = useState('')
  const [uri, setUri] = useState('')
  const clip = useMemo(() => uri ? expoClip(uri) : signal, [uri])
  const videos = useMemo(() => ({ A: clip, B: signal }), [clip])
  const videoLightbox = useMemo(() => ({ videos: [{ key: 'clip', label: 'sample clip', clip }] }), [clip])
  return <Kui.ScrollView contentContainerStyle={styles.content}>
    <Text>Warp shows two slides and streaks. The hero deck plays only the selected clip.</Text>
    <Kui.Carousel fx="carousel-warp" data={keys} keyExtractor={keyExtractor} renderItem={renderItem} />
    <TextInput style={styles.input} accessibilityLabel="Direct video URL" placeholder="https://…/video.mp4"
      keyboardType="url" autoCapitalize="none" value={draft} onChangeText={setDraft} />
    <Button title="Use URL for Expo playback" onPress={() => setUri(draft.trim())} />
    <Text>{uri ? 'Expo Video on the first hero slide and in the lightbox.' : 'Synthetic video surface. Supply a direct file URL to exercise Expo Video.'}</Text>
    <Kui.Carousel fx="video-hero-slideshow media:active" data={keys} keyExtractor={keyExtractor}
      renderItem={renderHero} inputs={{ videos }} style={styles.heroDeck} />
    <Kui fx={mediaPreset(selected)} style={styles.hero} inputs={{ video: clip }}><Text style={styles.caption}>Video behind content</Text></Kui>
    <Kui fx="video-lightbox" inputs={{ showcase: { videoLightbox } }} />
  </Kui.ScrollView>
}

const styles = StyleSheet.create({
  content: { gap: 14 },
  heroDeck: { backgroundColor: '#164e63' },
  frame: { height: 145, alignItems: 'center', justifyContent: 'center' },
  hero: { height: 125, backgroundColor: '#164e63', justifyContent: 'center', alignItems: 'center' },
  caption: { color: '#fff', fontSize: 22, fontWeight: 'bold' },
  shape: { width: 54, height: 54, borderRadius: 27, borderWidth: 3, borderColor: '#f9df8c' },
  signal: { position: 'absolute', right: 8, top: 8, width: 14, height: 14, borderRadius: 7, backgroundColor: '#5eead4' },
  input: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 10, minHeight: 44 },
})
