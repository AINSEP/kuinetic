import type { JavascriptPrimitiveDescriptor, PresetDescriptor } from '../motion/descriptors.js'
import { clamp } from '../geometry/three-d/model.js'

/**
 * Audio analysis: reducing a frequency-data array to bands, and snapping an analyser size to a
 * legal one. The Web Audio nodes and the `getByteFrequencyData` read stay with the host.
 */

export interface AudioBands {
  bass: number
  mid: number
  treble: number
  level: number
}

export function computeFrequencyBands(data: Uint8Array, sampleRate: number): AudioBands {
  const binCount = data.length
  if (binCount === 0) return { bass: 0, mid: 0, treble: 0, level: 0 }
  const nyquist = sampleRate > 0 ? sampleRate / 2 : 22050
  const hzPerBin = nyquist / binCount

  const getAverage = (minHz: number, maxHz: number): number => {
    const startBin = Math.max(0, Math.floor(minHz / hzPerBin))
    const endBin = Math.min(binCount, Math.max(startBin + 1, Math.ceil(maxHz / hzPerBin)))
    let sum = 0
    let count = 0
    for (let i = startBin; i < endBin; i++) {
      sum += data[i]!
      count++
    }
    return count > 0 ? sum / (count * 255) : 0
  }

  let totalSum = 0
  for (let i = 0; i < binCount; i++) totalSum += data[i]!
  const level = totalSum / (binCount * 255)

  return {
    bass: clamp(getAverage(20, 250), 0, 1),
    mid: clamp(getAverage(250, 4000), 0, 1),
    treble: clamp(getAverage(4000, 16000), 0, 1),
    level: clamp(level, 0, 1),
  }
}

/** Legal `AnalyserNode.fftSize` values inside the `fft` parameter's declared range. */
const FFT_SIZES = [32, 64, 128, 256, 512, 1024, 2048] as const

/**
 * The nearest legal `fftSize`.
 *
 * `AnalyserNode.fftSize` must be a power of two and throws `IndexSizeError` for anything else. The
 * parameter schema bounds the range but `clamp` cannot snap, so an authored `fft:300` threw inside
 * initialisation, left an open `AudioContext` with no analyser behind it, and then wrote `0.000`
 * for all five properties every frame — a silent dead effect with a running audio thread.
 */
export function snapFftSize(requested: number): number {
  let best: number = FFT_SIZES[0]
  for (const size of FFT_SIZES) {
    if (Math.abs(size - requested) < Math.abs(best - requested)) best = size
  }
  return best
}

export const AUDIO_PARAMETERS = {
  source: { type: 'keyword' as const, default: 'media', keywords: ['media', 'mic'], cssProperty: '--kui-audio-source' },
  /**
   * Which media element to analyse — the library's one spelling for "this effect names another
   * element", declared exactly as every other primitive that owns the key declares it — see
   * `compile.ts`'s `liftTarget` for the current set — down to the shared `--kui-target`.
   *
   * It was `media:`, which was both a second word for `target:`'s job and a live footgun:
   * `compile.ts`'s `liftTarget` only leaves `target:` in a primitive's own parameters when that
   * primitive declares it, and otherwise *relocates the whole effect* onto the elements the
   * selector matched. So `audio-source target:#track` used to move the analyser onto the `<audio>`
   * element itself — which happens to work, silently writing the five custom properties on the
   * wrong element. Declaring the key here claims it and closes that.
   *
   * No `scope: SCOPE_PARAM` alongside it, unlike its peers: this resolves its own two-step search
   * (`findMediaElement` — the host's own subtree first, the document only for an authored
   * selector), and importing core's shared declaration would be a value import from `src/effects`
   * into a tier whose bundle weight is measured (see `base.ts`'s `asRegistry`).
   */
  target: { type: 'text' as const, default: '', cssProperty: '--kui-target' },
  smoothing: { type: 'number' as const, default: '0.8', minimum: 0, maximum: 0.99, cssProperty: '--kui-audio-smoothing' },
  fft: { type: 'number' as const, default: '256', minimum: 32, maximum: 2048, cssProperty: '--kui-audio-fft' },
}

export const AUDIO_CHANNELS = [
  '--kui-audio-bass',
  '--kui-audio-mid',
  '--kui-audio-treble',
  '--kui-audio-level',
  '--kui-audio',
] as const

export const AUDIO_SOURCE_DESCRIPTOR: JavascriptPrimitiveDescriptor = {
  id: 'audio-source',
  // The five custom properties `updateFrame` writes, named exactly. `[]` said this primitive
  // touched nothing, so the registry's conflict detection could not see a second source writing
  // the same variables and let the two race, last frame wins.
  channels: AUDIO_CHANNELS,
  parameters: AUDIO_PARAMETERS,
  timelines: ['time'],
  // `manual` alongside the existing three (same additive shape as `interaction-proximity.ts`
  // and `interaction.ts`): `on:load` (the default) leaves `resumeContext`'s one-shot
  // page-gesture listener as the fallback, but an author who wants the AudioContext to wake on
  // one specific, deliberate gesture — a "start visualiser" button, not the visitor's next
  // incidental tap anywhere on the page — can now write `on:manual` and call `.play()` from
  // that button's own handler, which still lands inside the same user gesture the browser
  // requires.
  activations: ['load', 'enter', 'click', 'manual'],
  defaultActivation: 'load',
  perfClass: 'continuous',
  reducedMotion: 'disable',
}

export const AUDIO_PRESET_DESCRIPTORS: readonly PresetDescriptor[] = [
  { name: AUDIO_SOURCE_DESCRIPTOR.id, primitive: AUDIO_SOURCE_DESCRIPTOR.id },
  { name: 'audio-reactive', primitive: AUDIO_SOURCE_DESCRIPTOR.id },
  { name: 'audio-mic', primitive: AUDIO_SOURCE_DESCRIPTOR.id, params: { source: 'mic' } },
]
