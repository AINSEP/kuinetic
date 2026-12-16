import { createContext, useContext, useLayoutEffect, useMemo, useRef, useSyncExternalStore } from 'react'
import type { ReactNode } from 'react'
import { computeFrequencyBands } from '../shared/simulation/audio.js'
import type { AudioBands } from '../shared/simulation/audio.js'
import { pcmSpectrum, smoothAudioBands } from '../shared/simulation/audio-frames.js'
import type { CompiledStep } from './compile/types.js'
import { KuiContext, KuiPlaybackScope } from './context.js'
import { deviceAllowsMotion, deviceSnapshot, useDevice } from './device.js'
import { playbackIntent } from './playhead/index.js'
import type { KuiController } from './playhead/index.js'

export type KuiAudioFrame = { sampleRate: number } & (
  | { kind: 'pcm'; data: Float32Array | readonly number[] }
  | { kind: 'spectrum'; data: Uint8Array }
)

/** An app-owned source. Frames are read synchronously on the React Native thread. */
export interface KuiAudioSource {
  subscribe(frame: (frame: KuiAudioFrame) => void, fail: () => void): () => void
}

const SILENCE: Readonly<AudioBands> = Object.freeze({ bass: 0, mid: 0, treble: 0, level: 0 })

function createScope() {
  let snapshot = SILENCE
  const listeners = new Set<() => void>()
  return {
    getSnapshot: () => snapshot,
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    publish(next: Readonly<AudioBands>) {
      if (next.bass === snapshot.bass && next.mid === snapshot.mid && next.treble === snapshot.treble && next.level === snapshot.level) return
      snapshot = next
      for (const listener of listeners) listener()
    },
  }
}

const AudioContext = createContext(createScope())

/** Read the nearest audio declaration's latest bands, or silence outside an audio scope. */
export function useKuiAudioBands(): Readonly<AudioBands> {
  const { subscribe, getSnapshot } = useContext(AudioContext)
  return useSyncExternalStore(subscribe, getSnapshot)
}

type Scope = ReturnType<typeof createScope>
type FrameOptions = { fft: number; smoothing: number }

function listen(source: KuiAudioSource, scope: Scope, options: FrameOptions,
  { canRead, unavailable }: { canRead: () => boolean; unavailable: () => void },
) {
  let live = true
  let detach: (() => void) | undefined
  function stop() {
    live = false
    const unsubscribe = detach
    detach = undefined
    try { unsubscribe?.() } catch { /* The app source has already been retired. */ }
  }
  function fail() {
    if (!live) return
    stop()
    scope.publish(SILENCE)
    unavailable()
  }
  try {
    detach = source.subscribe((frame) => {
      if (!live || !canRead()) return
      const bins = frame.kind === 'pcm' ? pcmSpectrum(frame.data, options.fft) : frame.data
      const bands = computeFrequencyBands(bins, frame.sampleRate)
      scope.publish(smoothAudioBands(scope.getSnapshot(), bands, options.smoothing))
    }, fail)
    if (!live) stop() // A synchronous failure can precede the return of its cleanup.
  } catch {
    fail()
  }
  return stop
}

interface FeedProps {
  step: CompiledStep
  source: KuiAudioSource | undefined
  playhead: KuiController
  active: boolean
  scope: Scope
}

function audioAllowed(device: ReturnType<typeof useDevice>, focused: boolean) {
  return !device.reducedMotion && deviceAllowsMotion(device, focused)
}

function AudioFeed({ step, source, playhead, active, scope }: Readonly<FeedProps>) {
  const { focused, reporter } = useContext(KuiContext)
  const report = useRef(reporter)
  report.current = reporter
  const { paused: scopePaused } = useContext(KuiPlaybackScope)
  const device = useDevice()
  const intent = playbackIntent(playhead)
  const run = useSyncExternalStore(intent.subscribe, intent.getSnapshot)
  const enabled = active && !scopePaused && run !== 0 && audioAllowed(device, focused)
  const { effect, params: { fft, smoothing } } = step
  useLayoutEffect(() => {
    if (!source || !enabled) return
    const stop = listen(source, scope, { fft: Number(fft), smoothing: Number(smoothing) }, {
      canRead: () => intent.getSnapshot() === run && audioAllowed(deviceSnapshot(), true),
      unavailable: () => { if (__DEV__) report.current.warn(`"${effect}": inputs.audio is unavailable; using silence`) },
    })
    return () => {
      stop()
      scope.publish(SILENCE)
    }
  }, [source, enabled, scope, fft, smoothing, intent, run, effect])
  return null
}

export function AudioScope({ step, children, ...props }: Readonly<Omit<FeedProps, 'step' | 'scope'> & {
  step: CompiledStep | undefined
  children: ReactNode
}>) {
  const inherited = useContext(AudioContext)
  const scoped = step !== undefined
  const scope = useMemo(() => scoped ? createScope() : undefined, [scoped])
  return (
    <AudioContext.Provider value={scope ?? inherited}>
      {scope && <AudioFeed {...props} scope={scope} step={step!} />}
      {children}
    </AudioContext.Provider>
  )
}
