import type { EffectName } from 'kuinetic/native'
import { useEffect, useState } from 'react'
import { AccessibilityInfo, Button, StyleSheet, Text, View } from 'react-native'
import { Kui, useKui } from 'kuinetic/native'

export const title = 'Feedback'

const pulsePresets = ['skeleton-to-content', 'toast-slide-in', 'toast-slide-out', 'shake-error', 'badge-pop', 'count-bump', 'wobble']

export default function Feedback({ preset: selected }: Readonly<{ preset?: EffectName }>) {
  const pulse = useKui(`${pulsePresets.find(name => name === selected) ?? 'badge-pop'} 600ms`)
  const burst = useKui('confetti-burst origin:pointer pieces:20')
  const [copied, setCopied] = useState('')
  const [failure, setFailure] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [refreshes, setRefreshes] = useState(0)
  const [reduced, setReduced] = useState(false)

  useEffect(() => {
    void AccessibilityInfo.isReduceMotionEnabled().then(setReduced)
    const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduced)
    return () => subscription.remove()
  }, [])

  return (
    <Kui.ScrollView fx="pull-to-refresh" contentContainerStyle={styles.content}
      inputs={{ feedback: { refreshing, onRefresh: async () => {
        setRefreshing(true)
        try {
          await new Promise<void>((resolve) => setTimeout(resolve, 600))
          setRefreshes((count) => count + 1)
        } finally {
          setRefreshing(false)
        }
      } } }}>
      <Text>Pull to refresh · {refreshes} completed</Text>
      <Text>System Reduce Motion is {reduced ? 'on' : 'off'}</Text>
      <Kui motion={pulse} style={styles.button}><Text>Feedback sample</Text></Kui>
      <Button title="Replay feedback sample" onPress={pulse.restart} />
      <Kui fx="skeleton-shimmer" style={styles.skeleton} accessibilityLabel="Loading placeholder" />
      <View style={styles.row}>
        <Kui fx="spinner" accessibilityLabel="Loading" />
        <Kui fx="spinner-ring" accessibilityLabel="Loading" />
        <Kui fx="spinner-dots" accessibilityLabel="Loading" />
      </View>
      <Kui fx="progress-indeterminate" accessibilityLabel="Working" />
      <Kui.Pressable style={styles.button} fx="ripple origin:pointer strength:40%"><Text>Ripple</Text></Kui.Pressable>
      <Kui.Pressable style={styles.button} fx="heart-burst"><Text>Heart burst</Text></Kui.Pressable>
      <Kui.Pressable style={styles.button} motion={burst}><Text>Confetti</Text></Kui.Pressable>
      <Button title="Cancel confetti" onPress={burst.cancel} />
      <Button title={failure ? 'Simulate copy success' : 'Simulate copy failure'} onPress={() => setFailure(!failure)} />
      <Kui.Pressable style={styles.button} fx="copy-confirm"
        inputs={{ feedback: { onCopy: async () => {
          if (failure) {
            setCopied('Copy failed')
            throw new Error('Example copy failure')
          }
          setCopied('Saved example text to the mock clipboard')
        } } }}>
        <Text>Copy example text</Text>
      </Kui.Pressable>
      <Text accessibilityLiveRegion="polite">{copied}</Text>
    </Kui.ScrollView>
  )
}

const styles = StyleSheet.create({
  content: { gap: 12, padding: 16 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 18 },
  skeleton: { height: 34, borderRadius: 8, overflow: 'hidden' },
  button: { backgroundColor: '#deedf4', padding: 12, borderRadius: 8 },
})
