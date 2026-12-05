import type { EffectName } from 'kuinetic/native'
import { useState } from 'react'
import { Button, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native'
import type { AccessibilityActionEvent } from 'react-native'
import { Kui } from 'kuinetic/native'

export const title = 'Forms'

const EMAIL_FX = 'label-float, input-underline-grow at:with, focus-ring-grow 180ms at:with, validate-shake 320ms at:with, validate-check 220ms at:with'
const MIN = 50
const MAX = 100

function EmailField() {
  const [value, setValue] = useState('')
  const [focused, setFocused] = useState(false)
  const [invalid, setInvalid] = useState<boolean>()
  return (
    <View style={styles.group}>
      <Kui fx={EMAIL_FX} style={styles.field}
        inputs={{ form: { value, focused, invalid } }} parts={{ label: <Text>Email</Text> }}>
        <TextInput accessibilityLabel="Email" inputMode="email" autoCapitalize="none" style={styles.input}
          value={value} onChangeText={(text) => { setValue(text); setInvalid(undefined) }}
          onFocus={() => setFocused(true)} onBlur={() => setFocused(false)} />
      </Kui>
      <Button title="Validate email" onPress={() => setInvalid(!/^[^\s@]+@[^\s@.]+\.[^\s@]+$/.test(value))} />
      {invalid !== undefined && <Text accessibilityLiveRegion="polite">{invalid ? 'Enter an email address.' : 'Email is valid.'}</Text>}
    </View>
  )
}

function Choices() {
  const [enabled, setEnabled] = useState(false)
  const [checked, setChecked] = useState(false)
  const [delivery, setDelivery] = useState('Standard')
  return (
    <View style={styles.group}>
      <Kui fx="toggle-morph" inputs={{ form: { checked: enabled } }} style={styles.row}>
        <Text>Notifications</Text>
        <Switch accessibilityLabel="Notifications" value={enabled} onValueChange={setEnabled} />
      </Kui>
      <Kui.Pressable fx="checkbox-draw" inputs={{ form: { checked } }} style={styles.row}
        accessibilityRole="checkbox" accessibilityState={{ checked }} onPress={() => setChecked(!checked)}>
        <Text>Include order updates</Text>
      </Kui.Pressable>
      <Text accessibilityRole="header">Delivery</Text>
      {['Standard', 'Express'].map((option) => (
        <Kui.Pressable key={option} fx="radio-fill" inputs={{ form: { checked: delivery === option } }} style={styles.row}
          accessibilityRole="radio" accessibilityState={{ checked: delivery === option }} onPress={() => setDelivery(option)}>
          <Text>{option}</Text>
        </Kui.Pressable>
      ))}
    </View>
  )
}

function Volume() {
  const [value, setValue] = useState(75)
  const adjust = (by: number) => setValue((current) => Math.max(MIN, Math.min(MAX, current + by)))
  return (
    <View style={styles.group}>
      <Kui fx="range-fill" inputs={{ form: { range: { value, min: MIN, max: MAX } } }} style={styles.group}
        accessible accessibilityRole="adjustable" accessibilityLabel="Volume" accessibilityValue={{ min: MIN, max: MAX, now: value }}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={({ nativeEvent }: AccessibilityActionEvent) => {
          if (nativeEvent.actionName === 'increment') adjust(5)
          if (nativeEvent.actionName === 'decrement') adjust(-5)
        }}>
        <Text>Volume {value}</Text>
      </Kui>
      <View style={styles.row}>
        <Button title="Lower volume" disabled={value === MIN} onPress={() => adjust(-5)} />
        <Button title="Raise volume" disabled={value === MAX} onPress={() => adjust(5)} />
      </View>
    </View>
  )
}

function Password() {
  const [value, setValue] = useState('')
  return (
    <Kui fx="strength-meter 200ms" inputs={{ form: { value } }} style={styles.group}>
      <TextInput accessibilityLabel="Password" placeholder="Password" secureTextEntry
        style={styles.input} value={value} onChangeText={setValue} />
    </Kui>
  )
}

function Submission({ reject = false }: Readonly<{ reject?: boolean }>) {
  const label = reject ? 'Try a failed submission' : 'Try a successful submission'
  const [error, setError] = useState('')
  const onSubmit = async () => {
    setError('')
    await new Promise<void>((resolve) => setTimeout(resolve, 850))
    if (reject) {
      const message = 'The request failed. You can retry.'
      setError(message)
      throw new Error(message)
    }
  }
  return (
    <View style={styles.group}>
      <Kui.Pressable fx="submit-to-spinner-to-check hold:1500ms" inputs={{ form: { onSubmit } }}
        accessibilityRole="button" accessibilityLabel={label} style={styles.row}>
        <Text>{label}</Text>
      </Kui.Pressable>
      {error.length > 0 && <Text accessibilityLiveRegion="polite">{error}</Text>}
    </View>
  )
}

const ORDER_STEPS = ['Details', 'Delivery', 'Review']

function OrderProgress({ effect = 'step-progress' }: Readonly<{ effect?: 'carousel' | 'step-progress' }>) {
  const [keys, setKeys] = useState(ORDER_STEPS)
  const [activeKey, setActiveKey] = useState(ORDER_STEPS[0]!)
  return (
    <View style={styles.group}>
      <Kui fx={`${effect} 200ms`} style={styles.group}
        inputs={{ form: { steps: { keys, activeKey, onActiveKeyChange: setActiveKey } } }}>
        <Text>Order step · {activeKey}</Text>
      </Kui>
      <Button title="Reverse step order" onPress={() => setKeys((order) => [...order].reverse())} />
    </View>
  )
}

export default function Forms({ preset: selected }: Readonly<{ preset?: EffectName }>) {
  return (
    <ScrollView contentContainerStyle={styles.screen} keyboardShouldPersistTaps="handled">
      <EmailField />
      <Choices />
      <Volume />
      <Password />
      <Submission />
      <Submission reject />
      <OrderProgress effect={selected === 'carousel' ? selected : undefined} />
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  screen: { gap: 24, paddingVertical: 16 },
  group: { gap: 8 },
  field: { minHeight: 48, borderBottomWidth: 1, borderColor: '#76685f' },
  input: { minHeight: 48, paddingHorizontal: 0, fontSize: 17 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 44 },
})
