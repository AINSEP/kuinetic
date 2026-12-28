import { expect, it } from 'vitest'
import { pcmSpectrum, smoothAudioBands } from '../src/shared/simulation/audio-frames.js'

it('returns silence for missing and nonfinite samples and snaps to the bounded FFT sizes', () => {
  expect(pcmSpectrum([NaN, Infinity, -Infinity], 64)).toEqual(new Uint8Array(32))
  expect(pcmSpectrum([], 300)).toEqual(new Uint8Array(128))
  expect(pcmSpectrum([], 100_000)).toEqual(new Uint8Array(1024))
})

it('places a bin-centered tone at its Fourier bin with symmetric Hann side bins', () => {
  const tone = Float32Array.from({ length: 256 }, (_, i) => 0.8 * Math.sin(2 * Math.PI * 4 * i / 256))
  const bins = pcmSpectrum(tone, 256)
  const expected = new Uint8Array(128)
  expected.set([102, 204, 102], 3)
  expect(bins).toEqual(expected)
})

it('analyzes only the latest samples and normalizes the DC window of clipped PCM', () => {
  const samples = [...Array.from({ length: 64 }, () => 0), ...Array.from({ length: 32 }, () => 5)]
  const expected = new Uint8Array(16)
  expected.set([255, 255])
  expect(pcmSpectrum(samples, 32)).toEqual(expected)
})

it('uses the authored fraction of the previous band values and leaves the inputs intact', () => {
  const zero = { bass: 0, mid: 0, treble: 0, level: 0 }
  const target = { bass: 1, mid: 0.5, treble: 0.25, level: 0.75 }
  expect(smoothAudioBands(zero, target, 0.5)).toEqual({ bass: 0.5, mid: 0.25, treble: 0.125, level: 0.375 })
  expect(smoothAudioBands(target, zero, 0.75)).toEqual({ bass: 0.75, mid: 0.375, treble: 0.1875, level: 0.5625 })
  expect(smoothAudioBands(target, zero, 0)).toEqual({ bass: 0, mid: 0, treble: 0, level: 0 })
  expect(target).toEqual({ bass: 1, mid: 0.5, treble: 0.25, level: 0.75 })
})
