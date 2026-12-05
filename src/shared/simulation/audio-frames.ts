import { clamp } from '../geometry/three-d/model.js'
import { snapFftSize } from './audio.js'
import type { AudioBands } from './audio.js'

/** Radix-2 FFT, starting with samples in bit-reversed order. */
function transform(real: Float64Array, imaginary: Float64Array): void {
  for (let width = 2; width <= real.length; width *= 2) {
    const half = width / 2
    for (let offset = 0; offset < half; offset++) {
      const angle = -2 * Math.PI * offset / width
      const cos = Math.cos(angle)
      const sin = Math.sin(angle)
      for (let left = offset; left < real.length; left += width) {
        const right = left + half
        const x = real[right]! * cos - imaginary[right]! * sin
        const y = real[right]! * sin + imaginary[right]! * cos
        real[right] = real[left]! - x
        imaginary[right] = imaginary[left]! - y
        real[left] = real[left]! + x
        imaginary[left] = imaginary[left]! + y
      }
    }
  }
}

/** Analyze the latest window of mono PCM. Short frames are zero-padded and nonfinite samples are silent. */
export function pcmSpectrum(samples: ArrayLike<number>, fft: number): Uint8Array {
  const size = snapFftSize(fft)
  const real = new Float64Array(size)
  const imaginary = new Float64Array(size)
  const start = Math.max(0, samples.length - size)
  for (let i = 0, reversed = 0; i < size; i++) {
    const sample = samples[start + i]!
    const window = (1 - Math.cos(2 * Math.PI * i / size)) / 2
    if (Number.isFinite(sample)) real[reversed] = clamp(sample, -1, 1) * window
    let bit = size >> 1
    for (; reversed & bit; bit >>= 1) reversed ^= bit
    reversed ^= bit
  }
  transform(real, imaginary)
  // One-sided linear magnitudes, normalized for the Hann window's coherent gain.
  const bins = new Uint8Array(size / 2)
  for (let i = 0; i < bins.length; i++) {
    const gain = i === 0 ? 2 : 4
    bins[i] = Math.round(255 * Math.min(1, gain / size * Math.hypot(real[i]!, imaginary[i]!)))
  }
  return bins
}

export function smoothAudioBands(previous: Readonly<AudioBands>, next: Readonly<AudioBands>, smoothing: number): AudioBands {
  const mix = (key: keyof AudioBands) => previous[key] * smoothing + next[key] * (1 - smoothing)
  return { bass: mix('bass'), mid: mix('mid'), treble: mix('treble'), level: mix('level') }
}
