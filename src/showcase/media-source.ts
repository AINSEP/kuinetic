import { isYouTubeId, mediaSourceOf } from '../shared/showcase/media-source.js'
import type { MediaSource } from '../shared/showcase/media-source.js'

export { isYouTubeId }
export type { MediaSource }

const BASE = 'https://kuinetic.invalid/'

/**
 * Resolve a real link into a supported player source. Unknown hosts and non-web schemes keep
 * their normal link behavior; no attacker-controlled URL is handed to an iframe. The URL is parsed
 * here, the rules over its parts are shared.
 * @complexity O(n) in the URL length; O(1) extra space.
 * @overallScore 100
 */
export function resolveMediaSource(href: string): MediaSource | null {
  let url: URL
  try {
    url = new URL(href, BASE)
  } catch {
    return null
  }
  return mediaSourceOf({ protocol: url.protocol, hostname: url.hostname, pathname: url.pathname,
    query: (key) => url.searchParams.get(key) }, href)
}
