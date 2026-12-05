import type { EffectName } from 'kuinetic/native'
import { useState } from 'react'
import { Button, ScrollView, StyleSheet } from 'react-native'
import { Kui, useKui } from 'kuinetic/native'

export const title = 'Numbers'

const countDemo: Partial<Record<EffectName, string>> = {
  'count-up': 'count-up from:0 to:100',
  'count-down': 'count-down from:100 to:0',
  'count-compact': 'count-compact from:0 to:1000000',
  'number-formatting': 'number-formatting',
}

export default function Numbers({ preset: selected }: Readonly<{ preset?: EffectName }>) {
  const [locale, setLocale] = useState('en-US')
  const [carry, setCarry] = useState(false)
  const roll = useKui(carry ? 'odometer-roll 1200ms linear from:999 to:1000' : 'odometer-roll 1200ms linear from:99 to:100')
  return (
    <Kui.Provider locale={locale}>
      <ScrollView contentContainerStyle={styles.content}>
        <Button title={locale === 'en-US' ? 'Switch to de-DE' : 'Switch to en-US'}
          onPress={() => setLocale(locale === 'en-US' ? 'de-DE' : 'en-US')} />
        {selected && <Kui.Text key={selected} style={styles.number} fx={countDemo[selected]}>{selected === "number-formatting" ? "1,000.00" : undefined}</Kui.Text>}
        <Kui.Text style={styles.number} fx="count-currency to:12.5 decimals:2" />
        <Kui.Text style={styles.number} fx="count-percent to:0.25" />
        <Button title={carry ? 'Show 99 to 100' : 'Show 999 to 1,000'} onPress={() => setCarry(!carry)} />
        <Kui.Text style={styles.number} motion={roll} />
        <Button title="Roll digits" onPress={roll.restart} />
      </ScrollView>
    </Kui.Provider>
  )
}

const styles = StyleSheet.create({
  content: { gap: 16, padding: 24 },
  number: { fontSize: 28, lineHeight: 36, fontVariant: ['tabular-nums'] },
})
