import { mediaTimeAt, shouldSeek } from '../../shared/scroll/scrub.js'

/** An app-supplied player. Duration and seek positions are in seconds. */
export interface KuiPlayer {
  readonly duration: number
  seek(seconds: number): void | Promise<void>
}

type SeekQueue = { waiting: boolean; next?: { owner: object; send: () => void | Promise<void> } }
const seeks = new WeakMap<KuiPlayer, SeekQueue>()

async function drain(queue: SeekQueue) {
  if (queue.waiting) return
  queue.waiting = true
  while (queue.next) {
    const { send } = queue.next
    queue.next = undefined
    try {
      const pending = send()
      if (pending) await pending
    } catch {
      // A player can reject while loading or closing. A later scroll can request another time.
    }
  }
  queue.waiting = false
}

/** Keep one seek in flight per player, even when React replaces its scroll binding. */
export function bindPlayer(player: KuiPlayer, duration: number) {
  let queue = seeks.get(player)
  if (!queue) {
    queue = { waiting: false }
    seeks.set(player, queue)
  }
  const shared = queue
  const owner = {}
  let disposed = false
  let sent = NaN
  return {
    update(progress: number, nextDuration = duration) {
      if (disposed) return
      duration = nextDuration
      const requested = mediaTimeAt(duration, progress)
      shared.next = { owner, send: () => {
        if (!shouldSeek(nextDuration, requested, sent)) return
        sent = requested
        return player.seek(sent)
      } }
      void drain(shared)
    },
    dispose() {
      disposed = true
      if (shared.next?.owner === owner) shared.next = undefined
    },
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
