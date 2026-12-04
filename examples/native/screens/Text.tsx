import { useState } from 'react'
import { Button, ScrollView, StyleSheet } from 'react-native'
import { Kui, useKui } from 'kuinetic/native'

export const title = 'Text'

export default function Text() {
  const [narrow, setNarrow] = useState(true)
  const [rtl, setRtl] = useState(false)
  const lines = useKui('text-reveal-mask 600ms stagger:160ms')
  const words = useKui('text-reveal-up 600ms')
  return (
    <ScrollView contentContainerStyle={styles.content}>
      <Button title={rtl ? 'Show multiline' : 'Show RTL'} onPress={() => setRtl(!rtl)} />
      <Button title={narrow ? 'Widen text' : 'Narrow text'} onPress={() => setNarrow(!narrow)} />
      {rtl ? (
        <Kui.Text motion={words} style={[styles.text, styles.rtl, narrow && styles.narrow]}>
          {'مرحبًا بالعالم 123 — نص متحرك'}
        </Kui.Text>
      ) : (
        <Kui.Text motion={lines} style={[styles.text, narrow && styles.narrow]}>
          {'Native text wraps to fit. Change the width to measure the lines again.'}
        </Kui.Text>
      )}
      <Button title="Replay text" onPress={rtl ? words.restart : lines.restart} />
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  content: { gap: 16, padding: 24 },
  narrow: { width: 180 },
  text: { fontSize: 25, lineHeight: 34 },
  rtl: { writingDirection: 'rtl', textAlign: 'right' },
})
