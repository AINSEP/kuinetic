import type { EffectName } from 'kuinetic/native'
import { useState } from 'react'
import { Button, Platform, StyleSheet, Text as Label, View } from 'react-native'
import { Kui, useKui } from 'kuinetic/native'

export const title = 'Text'

export default function Text({ preset: selected }: Readonly<{ preset?: EffectName }>) {
  const [narrow, setNarrow] = useState(true)
  const [rtl, setRtl] = useState(false)
  const [replacement, setReplacement] = useState(false)
  const lines = useKui('text-reveal-mask 600ms stagger:160ms')
  const words = useKui('text-reveal-up 600ms')
  const selectedText = textTracks.find(name => name === selected)
  const letters = useKui(selectedText ?? 'split-chars')
  const typing = useKui('typewriter rhythm:natural step:180ms')
  return (
    <Kui.ScrollView contentContainerStyle={styles.content}>
      {selectedText && <>
        <Kui.Text motion={letters} style={[styles.text, styles.narrow]}>Letters and words wrap across lines.</Kui.Text>
        <Button title="Play selected text motion" onPress={letters.restart} />
      </>}
      {selected === 'marquee' && <MarqueeCheck />}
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
      <Kui.Text motion={typing} style={styles.text}>{replacement ? 'OK' : 'A👩🏽‍💻'}</Kui.Text>
      <Button title="Replay typing" onPress={typing.restart} />
      <Button title={replacement ? 'Restore typing text' : 'Replace typing text'} onPress={() => setReplacement(!replacement)} />
      <Kui.Text fx="scramble 900ms" style={styles.text}>Scramble</Kui.Text>
      <Kui.Text fx="decode 900ms" style={styles.text}>Decode</Kui.Text>
      <Kui.Text fx="glitch 900ms" style={styles.text}>Glitch</Kui.Text>
      <Kui.Text fx="word-cycler words:First|Second swap:scramble every:3s" style={styles.text}>Word cycle</Kui.Text>
      <PaintPresets narrow={narrow} selected={selected} />
      <MovingPresets selected={selected} />
    </Kui.ScrollView>
  )
}

function PaintPresets({ narrow, selected }: Readonly<{ narrow: boolean; selected?: EffectName }>) {
  const [contrast, setContrast] = useState(false)
  const paint = useKui(paintTracks.find(name => name === selected) ?? (contrast ? 'text-outline-fill 800ms' : 'highlight-sweep 800ms color:gold'))
  return (
    <>
      <Button title={contrast ? 'Show highlight' : 'Show high-contrast outline'} onPress={() => setContrast(!contrast)} />
      <Kui.Text motion={paint} style={[styles.text, styles.paint, narrow && styles.narrow]}>
        {contrast ? 'High contrast' : 'Highlight follows each measured line.'}
      </Kui.Text>
      <Button title="Replay paint" onPress={paint.restart} />
    </>
  )
}

function MovingPresets({ selected }: Readonly<{ selected?: EffectName }>) {
  const [custom, setCustom] = useState(false)
  const axes = useKui(axisTracks.find(fx => fx.split(' ')[0] === selected) ?? (custom ? 'var-axis axis:GRAD from:0 to:150 1000ms linear' : 'var-weight from:300 to:700 1000ms linear'))
  // An app can select its registered variable font here. The example ships with system text.
  const fontFamily = Platform.select({ ios: 'System', android: 'sans-serif' })
  return (
    <>
      <Kui.Text motion={axes} style={[styles.text, { fontFamily }]}>{custom ? 'Custom font · GRAD' : 'Font axis · Weight'}</Kui.Text>
      <Button title={custom ? 'Show weight axis' : 'Show custom axis'} onPress={() => setCustom(!custom)} />
      <Button title="Replay font axis" onPress={axes.restart} />
      <Kui.Text fx="marquee 5s linear" style={styles.text}>Time marquee · Time marquee · </Kui.Text>
      <Kui.ScrollView style={styles.marqueeViewport} stickyHeaderIndices={[0]}>
        <View style={styles.paint}>
          <Kui.Text fx="marquee-scroll-linked timeline:scroll" style={styles.text}>Scroll marquee · Scroll marquee · </Kui.Text>
        </View>
        <Kui.Text style={styles.marqueeContent}>Scroll this panel to move the marquee.</Kui.Text>
      </Kui.ScrollView>
      <Kui.Text fx="text-3d-extrude 800ms" style={styles.text}>Projected extrusion</Kui.Text>
    </>
  )
}

const textTracks = ['split-chars', 'split-words', 'split-lines', 'text-reveal-up', 'text-reveal-down', 'text-wave', 'text-jitter', 'typewriter-loop']
const paintTracks = ['gradient-shimmer', 'gradient-sweep', 'text-outline-fill', 'underline-draw', 'redaction-reveal']
const axisTracks = ['var-width', 'var-slant', 'var-axis axis:GRAD from:0 to:150']

function MarqueeCheck() {
  const motion = useKui('marquee 100ms linear repeat:1')
  const [nativeLine, setNativeLine] = useState<{ text: string; width: number }>()
  return <>
    <Label>80-point marquee clip</Label>
    <Kui.Text testID="marquee-device-clip" motion={motion} style={styles.marqueeCheck}
      allowFontScaling={false} onTextLayout={({ nativeEvent: { lines } }) => {
        const line = lines[0]
        if (line) setNativeLine({ text: line.text, width: line.width })
      }}>PREFIX--SUFFIX!!</Kui.Text>
    <Label>{nativeLine?.text.endsWith('SUFFIX!!') && nativeLine.width > 80
      ? 'Native line includes the suffix' : 'Native line not yet verified'}</Label>
    <Button title="Seek marquee to 50%" onPress={() => { motion.pause(); motion.seek(0.5) }} />
  </>
}

const styles = StyleSheet.create({
  content: { gap: 16, padding: 24 },
  narrow: { width: 180 },
  text: { fontSize: 25, lineHeight: 34 },
  paint: { color: '#13223d', backgroundColor: '#fff', padding: 8 },
  rtl: { writingDirection: 'rtl', textAlign: 'right' },
  marqueeCheck: { width: 80, fontSize: 16, fontFamily: Platform.select({ ios: 'Courier', default: 'monospace' }), backgroundColor: '#e2e8f0' },
  marqueeViewport: { height: 110 },
  marqueeContent: { height: 250, padding: 8 },
})
