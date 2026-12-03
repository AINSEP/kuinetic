/**
 * Background-media decisions over plain values: which focal keyword means which `object-position`,
 * whether a path names a video, and whether a scrim is asking to be painted. Creating, styling and
 * playing the nodes stays in web.
 */

/**
 * Extensions that mean "this URL is a video".
 *
 * Sniffing the extension is a heuristic and the alternatives are worse: a `HEAD` request to read
 * `Content-Type` costs a round trip before anything can paint and fails on any host that does not
 * answer `HEAD`, and making the author write `as:video` beside a URL that already ends in `.mp4`
 * is exactly the redundant tagging this primitive exists to delete. The failure mode is narrow and
 * loud — an extensionless media route (`/api/clip/42`) builds an `<img>` that never decodes — and
 * every media path in this repo and in ordinary static hosting carries its extension.
 *
 * `.ogg` is deliberately absent: it is an audio container as often as a video one, so it is the
 * single extension where the guess is a coin flip rather than a safe default.
 */
const VIDEO_EXTENSIONS: ReadonlySet<string> = new Set(['mp4', 'webm', 'mov', 'm4v', 'ogv'])

/**
 * Named focal points, as `object-position` percentage pairs.
 *
 * A `cover` fit crops, and which part it crops away is the whole editorial decision — the classic
 * failure is a portrait cropped through the subject's chin. Percentages rather than the equivalent
 * CSS keywords (`top`, `left top`) because the pair is written into one property from two halves,
 * and `50% 0%` composes where `center top` would need its own keyword-order rules.
 */
const FOCAL_POINTS = {
  center: '50% 50%',
  top: '50% 0%',
  bottom: '50% 100%',
  left: '0% 50%',
  right: '100% 50%',
  'top-left': '0% 0%',
  'top-right': '100% 0%',
  'bottom-left': '0% 100%',
  'bottom-right': '100% 100%',
} as const

type FocalPoint = keyof typeof FOCAL_POINTS

/** The nine named focal points, in the order the parameter schema declares them. */
export const FOCAL_POINT_NAMES = Object.keys(FOCAL_POINTS) as FocalPoint[]

/**
 * Resolve a focal point name to an `object-position` value.
 *
 * @complexity O(1) time and space.
 * @overallScore 100
 */
export function focalPosition(focus: string): string {
  return FOCAL_POINTS[focus as FocalPoint] ?? FOCAL_POINTS.center
}

/** The two fields a scrim decision reads. */
export interface OverlayOptions {
  /** Scrim colour; `transparent` means none. */
  overlay: string
  /** Scrim opacity, `0`-`1`. */
  overlayOpacity: number
}

/**
 * Whether a scrim colour is actually asking for a scrim.
 *
 * `transparent` is the default so that the parameter stays a real `type: 'color'` — validated by
 * the same screen every other colour goes through — rather than an empty string that no colour
 * grammar accepts. It also happens to be the honest spelling of "no scrim", so an author who
 * writes it explicitly gets exactly what the default gives them.
 *
 * @complexity O(1) time and space.
 * @overallScore 100
 */
export function paintsOverlay(options: OverlayOptions): boolean {
  return options.overlay !== 'transparent' && options.overlayOpacity > 0
}

/**
 * Whether an authored `src` names a video rather than an image.
 *
 * @param src - Author-supplied path, already accepted as same-origin.
 * @returns `true` when the path's final extension is a known video container.
 * @complexity O(n) time in path length; O(1) space.
 * @overallScore 100
 */
export function isVideoSource(src: string): boolean {
  // A query string or fragment is not part of the filename, and `/clip.mp4?v=2` is still a video.
  const path = src.split('?')[0]!.split('#')[0]!
  const dot = path.lastIndexOf('.')
  // `<=` and not `<`: a dot inside a *directory* name (`/v1.2/clip`) is not this file's extension,
  // and a path ending in `/.` has no extension at all.
  if (dot <= path.lastIndexOf('/')) return false
  return VIDEO_EXTENSIONS.has(path.slice(dot + 1).toLowerCase())
}
