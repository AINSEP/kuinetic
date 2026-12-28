import { useSyncExternalStore } from 'react'
import { AccessibilityInfo, AppState } from 'react-native'
import { motionActive } from '../shared/timing/cadence.js'

/** What the OS says right now: the reduced-motion preference and whether the app is in the foreground. */
export interface DeviceState {
  reducedMotion: boolean
  /** False until the OS has answered once (the first read or a change event): `reducedMotion` is a guess before that. */
  reducedKnown: boolean
  active: boolean
}

/**
 * One shared subscription to `AccessibilityInfo` and `AppState`, attached while any host or
 * provider is mounted and removed with the last. It is global rather than provider-owned so a host
 * outside a `Kui.Provider` still honours reduced motion: ignoring it silently would be an
 * accessibility failure, not a default.
 */
const UNKNOWN: DeviceState = { reducedMotion: false, reducedKnown: false, active: true }
let snapshot = UNKNOWN
const listeners = new Set<() => void>()
let detach: (() => void) | undefined

const foreground = (state: string | null | undefined) => state !== 'background' && state !== 'inactive'

function update(patch: Partial<DeviceState>) {
  const next = { ...snapshot, ...patch }
  if (next.reducedMotion === snapshot.reducedMotion && next.reducedKnown === snapshot.reducedKnown && next.active === snapshot.active) return
  snapshot = next
  for (const listener of Array.from(listeners)) listener()
}

function attach(): () => void {
  let heard = false
  let live = true
  update({ active: foreground(AppState.currentState) })
  // The initial read is async; a change event that lands first is newer and wins.
  void AccessibilityInfo.isReduceMotionEnabled().then((reduced) => {
    if (live && !heard) update({ reducedMotion: reduced, reducedKnown: true })
  })
  const motion = AccessibilityInfo.addEventListener('reduceMotionChanged', (reduced) => {
    heard = true
    update({ reducedMotion: reduced, reducedKnown: true })
  })
  const app = AppState.addEventListener('change', (state) => update({ active: foreground(state) }))
  return () => {
    live = false
    motion.remove()
    app.remove()
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  detach ??= attach()
  return () => {
    listeners.delete(listener)
    if (listeners.size === 0) {
      detach!()
      detach = undefined
      snapshot = UNKNOWN // unknown again until the next subscriber reads it
    }
  }
}

/** The OS state, live. Every caller shares the one subscription. */
export function useDevice(): DeviceState {
  return useSyncExternalStore(subscribe, deviceSnapshot)
}

export function deviceSnapshot(): DeviceState {
  return snapshot
}

/** The device and screen holds shared by timed playback and automatic cadence. */
export function deviceAllowsMotion(device: DeviceState, onscreen: boolean, scopePaused = false): boolean {
  return motionActive({
    userPaused: false, hovered: false, focused: false, onscreen, gesture: false, held: !device.reducedKnown,
    viewing: false, scopePaused, hidden: !device.active,
  })
}
