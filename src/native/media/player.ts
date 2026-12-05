import { mediaTimeAt, shouldSeek } from '../../shared/scroll/scrub.js'

/** An app-supplied player. Duration and seek positions are in seconds. */
export interface KuiPlayer {
  readonly duration: number
  seek(seconds: number): void | Promise<void>
}

/** Keep one seek in flight per binding and retain only the newest requested time. */
export function bindPlayer(player: KuiPlayer, duration: number) {
  let requested = NaN
  let sent = NaN
  let waiting = false
  let disposed = false
  async function drain() {
    if (disposed || waiting || !shouldSeek(duration, requested, sent)) return
    waiting = true
    sent = requested
    try {
      await player.seek(sent)
    } catch {
      // A player can reject while loading or closing. A later scroll can request another time.
    } finally {
      waiting = false
      void drain()
    }
  }
  return {
    update(progress: number, nextDuration = duration) {
      duration = nextDuration
      requested = mediaTimeAt(duration, progress)
      void drain()
    },
    dispose() { disposed = true },
  }
}

export type KuiVideoStatus = 'loading' | 'ready' | 'error'

/** A fresh, owned player for each mounted clip. Status subscriptions report the current state too. */
export interface KuiVideoPlayer extends KuiPlayer {
  play(options: { rate: number; loop: boolean }): void
  pause(): void
  setMuted(muted: boolean): void
  subscribe(listener: (status: KuiVideoStatus) => void): () => void
  release(): void
}
