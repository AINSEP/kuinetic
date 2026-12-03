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
