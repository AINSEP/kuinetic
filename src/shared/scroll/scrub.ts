import { clamp01 } from './progress.js'

/**
 * Scrub decisions: which frame a progress value lands on and what time it means. Pure arithmetic;
 * the `src`/`currentTime` writes, the element queries and the media tags stay web.
 */

/** Frame count of a `src:` scrub: the authored number, rounded, at least 1. */
export function srcFrameCount(authored: number): number {
  return Math.max(1, Math.round(authored))
}

/** Frame count of a `target:` scrub: the matched elements, at least 1. */
export function targetFrameCount(matched: number): number {
  return Math.max(1, matched)
}

/**
 * The frame live at `progress`: equal slices, the last one closed so progress 1 stays on it.
 * Fractional progress floors; a single frame is always index 0.
 */
export function frameIndexAt(progress: number, frames: number): number {
  return Math.min(frames - 1, Math.floor(progress * frames))
}

/** A video's time at `progress`; an unknown or infinite duration reads as 0. */
export function mediaTimeAt(duration: number, progress: number): number {
  const known = Number.isFinite(duration) ? duration : 0
  return known * clamp01(progress)
}

/**
 * Whether a video should seek: it has a duration and the time actually differs from where it
 * already is. Skipping equal writes keeps a paused scrub from re-seeking every frame.
 */
export function shouldSeek(duration: number, time: number, currentTime: number): boolean {
  return Number.isFinite(duration) && duration > 0 && currentTime !== time
}

/** The `src` for a frame: `{i}` replaced by the index, zero-padded to the frame count's width. */
export function frameSrc(pattern: string, index: number, frames: number): string {
  return pattern.replace('{i}', String(index).padStart(String(frames).length, '0'))
}
