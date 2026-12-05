import { File, Paths } from 'expo-file-system'
import type { AudioPlayer } from 'expo-audio'
import type { KuiAudioSource } from 'kuinetic/native'

const SAMPLE_RATE = 48000

/** Translate samples from the app's own Expo player. The app starts playback and grants platform access. */
export function expoPlaybackSource(player: AudioPlayer): KuiAudioSource {
  return {
    subscribe(frame, fail) {
      if (!player.isAudioSamplingSupported) {
        fail()
        return () => {}
      }
      const samples = player.addListener('audioSampleUpdate', ({ channels }) => {
        const mono = channels[0]
        if (mono) frame({ kind: 'pcm', data: mono.frames, sampleRate: SAMPLE_RATE })
      })
      try {
        player.setAudioSamplingEnabled(true)
      } catch (error) {
        samples.remove()
        throw error
      }
      return () => {
        samples.remove()
        player.setAudioSamplingEnabled(false)
      }
    },
  }
}

/** Generate a one-second mono WAV in the cache so the example has no bundled recording. */
export function playbackTone(): string {
  const pcmBytes = 2 * SAMPLE_RATE
  const data = new DataView(new ArrayBuffer(44 + pcmBytes))
  data.setUint32(0, 0x52494646) // RIFF
  data.setUint32(4, 36 + pcmBytes, true)
  data.setUint32(8, 0x57415645) // WAVE
  data.setUint32(12, 0x666d7420) // fmt
  data.setUint32(16, 16, true)
  data.setUint16(20, 1, true) // PCM
  data.setUint16(22, 1, true) // mono
  data.setUint32(24, SAMPLE_RATE, true)
  data.setUint32(28, 2 * SAMPLE_RATE, true)
  data.setUint16(32, 2, true)
  data.setUint16(34, 16, true)
  data.setUint32(36, 0x64617461) // data
  data.setUint32(40, pcmBytes, true)
  for (let i = 0; i < SAMPLE_RATE; i++) {
    const time = i / SAMPLE_RATE
    const envelope = Math.sin(Math.PI * time) ** 2
    data.setInt16(44 + 2 * i, 8000 * envelope * Math.sin(2 * Math.PI * 144 * time), true)
  }
  const file = new File(Paths.cache, 'kuinetic-example-tone.wav')
  file.create({ overwrite: true })
  file.writeSync(data.buffer)
  return file.uri
}
