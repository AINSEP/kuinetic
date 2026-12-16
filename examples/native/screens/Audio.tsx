import type { EffectName } from 'kuinetic/native'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useAudioPlayer, useAudioPlayerStatus } from 'expo-audio'
import { Button, PermissionsAndroid, Platform, StyleSheet, Text, View } from 'react-native'
import { Kui, useKui, useKuiAudioBands } from 'kuinetic/native'
import type { KuiAudioSource } from 'kuinetic/native'
import { expoPlaybackSource, playbackTone } from '../adapters/audio'

export const title = 'Audio'

function synthetic(kind: 'spectrum' | 'pcm'): KuiAudioSource {
  return {
    subscribe(frame) {
      let tick = 0
      const timer = globalThis.setInterval(() => {
        const volume = (1 - Math.cos(Math.PI * tick++ / 10)) / 2
        if (kind === 'spectrum') {
          const data = new Uint8Array(128)
          data.fill(Math.round(255 * volume), 1, 8)
          frame({ kind, data, sampleRate: 8192 })
        } else {
          const data = Float32Array.from({ length: 256 }, (_, i) => volume * Math.sin(2 * Math.PI * 4 * i / 256))
          frame({ kind, data, sampleRate: 8192 })
        }
      }, 80)
      return () => globalThis.clearInterval(timer)
    },
  }
}

const sources = { spectrum: synthetic('spectrum'), pcm: synthetic('pcm') }

function Bands() {
  const bands = useKuiAudioBands()
  return Object.entries(bands).map(([name, value]) => (
    <View key={name} style={styles.row}>
      <Text>{name} {Math.round(value * 100)}%</Text>
      <View style={styles.track}>
        <View style={[styles.fill, { width: `${value * 100}%` }]} />
      </View>
    </View>
  ))
}

function Playback() {
  const player = useAudioPlayer(null)
  const status = useAudioPlayerStatus(player)
  const source = useMemo(() => expoPlaybackSource(player), [player])
  const motion = useKui('audio-source fft:1024 smoothing:0.5 on:manual')
  const loaded = useRef(false)
  const mounted = useRef(false)
  const [message, setMessage] = useState('')
  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])
  useEffect(() => {
    if (status.playing) motion.play()
    else motion.pause()
  }, [motion, status.playing])

  async function play() {
    if (Platform.OS === 'android' && !loaded.current) {
      // Android's per-player visualizer requires this permission for playback samples.
      const permission = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.RECORD_AUDIO, {
        title: 'Visualize playback', message: 'Android requires audio permission to read samples from this player.', buttonPositive: 'Continue',
      })
      if (!mounted.current) return
      if (permission !== PermissionsAndroid.RESULTS.GRANTED) {
        setMessage('Playback sampling permission was declined.')
        return
      }
    }
    try {
      if (!loaded.current) {
        player.replace(playbackTone())
        player.loop = true
        loaded.current = true
      }
      player.play()
      setMessage('')
    } catch {
      setMessage('Unable to start the example tone.')
    }
  }

  return (
    <>
      <Button title={status.playing ? 'Pause test tone' : 'Play test tone'} onPress={status.playing ? () => player.pause() : play} />
      {message !== '' && <Text accessibilityRole="alert">{message}</Text>}
      <Kui motion={motion} inputs={{ audio: source }} style={styles.bands}><Bands /></Kui>
    </>
  )
}

export default function Audio({ preset: selected }: Readonly<{ preset?: EffectName }>) {
  const [preset, setPreset] = useState<'spectrum' | 'pcm' | 'playback'>(selected === 'audio-mic' ? 'pcm' : 'spectrum')
  return (
    <>
      <Button title="Supplied spectrum" onPress={() => setPreset('spectrum')} />
      <Button title="Supplied PCM" onPress={() => setPreset('pcm')} />
      <Button title="Expo playback" onPress={() => setPreset('playback')} />
      {preset === 'playback' ? <Playback /> : (
        <Kui fx={`${selected === 'audio-mic' || selected === 'audio-source' ? selected : 'audio-reactive'} smoothing:0.5`} inputs={{ audio: sources[preset] }} style={styles.bands}><Bands /></Kui>
      )}
    </>
  )
}

const styles = StyleSheet.create({
  bands: { gap: 10 },
  row: { gap: 4 },
  track: { height: 8, backgroundColor: '#e2e8f0', borderRadius: 4 },
  fill: { height: '100%', backgroundColor: '#0f766e', borderRadius: 4 },
})
