import type { JavascriptPrimitiveDescriptor, PresetDescriptor } from '../motion/descriptors.js'
import type { EffectParams } from '../types.js'

/**
 * Shader options: the descriptor table, the preset rows and the resolution of authored parameters into
 * the numbers a renderer uploads. A colour spelling only a browser can parse (`hsl()`, `oklch()`, a CSS
 * named colour outside the short table) comes through a host callback; WebGL, canvas, textures and the
 * GLSL stay in the web.
 */

/** Straight RGBA in 0..1. */
export type Rgba = [number, number, number, number]

/** A host's own colour parser: the RGBA for a spelling shared cannot read, or `null` for none. */
export type HostColorParser = (spelling: string) => Rgba | null

/** Band names an `audio:` parameter may follow, in the order the web publishes them. */
export const AUDIO_BANDS = ['bass', 'mid', 'treble', 'level'] as const

export type AudioBand = (typeof AUDIO_BANDS)[number]

/** The band an authored keyword names, or `null` for "no band" — including `off` and any non-band word. */
export function parseAudioBand(raw: string | null | undefined): AudioBand | null {
  if (!raw) return null
  const name = raw.trim()
  return (AUDIO_BANDS as readonly string[]).includes(name) ? (name as AudioBand) : null
}

function parseHex(raw: string): Rgba | null {
  if (!/^[0-9a-fA-F]{3,8}$/.test(raw)) return null
  if (raw.length === 3 || raw.length === 4) {
    const a = raw.length === 4 ? parseInt(raw[3]! + raw[3]!, 16) / 255 : 1
    return [parseInt(raw[0]! + raw[0]!, 16) / 255, parseInt(raw[1]! + raw[1]!, 16) / 255, parseInt(raw[2]! + raw[2]!, 16) / 255, a]
  }
  if (raw.length === 6 || raw.length === 8) {
    const a = raw.length === 8 ? parseInt(raw.slice(6, 8), 16) / 255 : 1
    return [parseInt(raw.slice(0, 2), 16) / 255, parseInt(raw.slice(2, 4), 16) / 255, parseInt(raw.slice(4, 6), 16) / 255, a]
  }
  return null
}

const RGBA_REGEX = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*([\d.]+))?\s*\)$/i

function parseRgbFunctional(val: string): Rgba | null {
  const match = RGBA_REGEX.exec(val)
  if (!match || !match[1] || !match[2] || !match[3]) return null
  const r = Math.min(255, Math.max(0, parseInt(match[1], 10))) / 255
  const g = Math.min(255, Math.max(0, parseInt(match[2], 10))) / 255
  const b = Math.min(255, Math.max(0, parseInt(match[3], 10))) / 255
  const a = match[4] !== undefined ? Math.min(1, Math.max(0, parseFloat(match[4]))) : 1
  return [r, g, b, a]
}

const NAMED_COLORS: Record<string, Rgba> = {
  transparent: [0, 0, 0, 0], black: [0, 0, 0, 1], white: [1, 1, 1, 1], red: [1, 0, 0, 1],
  green: [0, 0.5, 0, 1], blue: [0, 0, 1, 1], yellow: [1, 1, 0, 1], cyan: [0, 1, 1, 1],
  magenta: [1, 0, 1, 1], gray: [0.5, 0.5, 0.5, 1], grey: [0.5, 0.5, 0.5, 1], orange: [1, 0.647, 0, 1], purple: [0.5, 0, 0.5, 1],
}

/**
 * An authored colour as premultiplied-free RGBA in 0..1.
 *
 * Hex, `rgb()`/`rgba()` and the small named table are parsed here. Anything else is handed to
 * `host`, the browser's own parser and the only complete one; a host with none, or one that answers
 * `null`, gets opaque white.
 *
 * @param str - The authored value. Empty or unset answers opaque white, the harmless fallback for an
 *   unset `color1`; `backdrop` reads the raw string first precisely because white is *not* harmless there.
 * @param host - Parses what this module cannot.
 */
export function parseColor(str?: string, host?: HostColorParser): Rgba {
  if (!str) return [1, 1, 1, 1]
  const val = str.trim()
  if (val.startsWith('#')) {
    const hex = parseHex(val.slice(1))
    if (hex) return hex
  }
  const rgb = parseRgbFunctional(val)
  if (rgb) return rgb
  const lower = val.toLowerCase()
  if (lower in NAMED_COLORS) return NAMED_COLORS[lower]!
  return host?.(val) ?? [1, 1, 1, 1]
}

const ANGLE_UNITS: Record<string, number> = {
  deg: Math.PI / 180,
  grad: Math.PI / 200,
  rad: 1,
  turn: Math.PI * 2,
}

/**
 * An authored `angle` parameter as radians, for a consumer that is GLSL rather than a stylesheet.
 *
 * `core/params.ts` normalises a bare `hue:30` to `30deg` but leaves an explicitly-united value
 * alone, so all four CSS angle units can arrive here. Parsed rather than fed through `params.num`,
 * which is documented as "bare number, or a percentage" and would answer the fallback for every
 * spelling an angle parameter actually accepts.
 *
 * @param raw - The validated parameter string, e.g. `"30deg"`, `"0.5turn"`.
 * @returns The angle in radians, or `0` for anything unparseable.
 * @complexity O(n) in string length.
 */
export function parseAngleRadians(raw: string | undefined): number {
  if (!raw) return 0
  const match = /^([+-]?(?:\d+(?:\.\d+)?|\.\d+))(deg|grad|rad|turn)?$/i.exec(raw.trim())
  if (!match) return 0
  const value = parseFloat(match[1]!)
  if (!Number.isFinite(value)) return 0
  // The pattern only admits the four units `ANGLE_UNITS` holds, so the lookup cannot miss.
  return value * ANGLE_UNITS[(match[2] ?? 'deg').toLowerCase()]!
}

/** How many palette stops the generative program's `u_colors` array holds. */
export const PALETTE_SIZE = 5

/**
 * The default palette, used when the author set fewer than two colours.
 *
 * A generator with no colours has to render *something*, and the honest choices are a grey ramp or
 * a chosen pair. Grey is what a broken effect looks like, so a bare `shader-gradient` would read as
 * a bug on first use — which is the one impression a new capability cannot afford. Two stops, so an
 * author who sets `color1` alone still gets their colour against a neutral rather than a surprise.
 */
const DEFAULT_PALETTE: Rgba[] = [
  [0.09, 0.11, 0.25, 1],
  [0.45, 0.29, 0.78, 1],
]

/**
 * The five palette stops as one flat `Float32Array`, plus how many are real.
 *
 * `colorCount` drives the ramp's segment count in GLSL, so the unset tail of the array is never
 * read — it is filled with the last real stop anyway rather than left at zero, because a driver
 * that clamps an index differently than expected should land on a colour that exists rather than
 * on black.
 *
 * @param authored - The five parameter strings in order, empty for unset.
 * @param host - Passed straight through to {@link parseColor}; see the note there.
 * @returns The flattened palette and the number of stops the ramp should span.
 * @complexity O(1) — the array is a fixed five entries.
 */
export function buildPalette(
  authored: string[],
  host?: HostColorParser,
): { palette: Float32Array; colorCount: number } {
  const set = authored.filter((raw) => raw.trim() !== '').slice(0, PALETTE_SIZE)
  const stops = set.length >= 2 ? set.map((raw) => parseColor(raw, host)) : [...DEFAULT_PALETTE]
  const palette = new Float32Array(PALETTE_SIZE * 4)
  for (let i = 0; i < PALETTE_SIZE; i += 1) {
    const stop = stops[Math.min(i, stops.length - 1)]!
    palette.set(stop, i * 4)
  }
  return { palette, colorCount: stops.length }
}

/**
 * Every mode the `mode:` keyword accepts, in one list.
 *
 * The single source for `SHADER_PARAMETERS.mode.keywords` *and* for `prepareShaders`' gate; they
 * were two literals before, which is one edit away from a keyword the gate rejects.
 *
 * `logo` is deliberately **not** in {@link GENERATIVE_MODES}. It generates its colour, but it
 * behaves in every other respect exactly like the five filters: its texture is required (the
 * image is the stencil), its host is hidden (the field replaces it), and it measures the content
 * box so `object-fit` resolves the way it does for `displace`. That is what made it the mode that
 * needed no structural change to ship.
 */
export const SHADER_MODES = ['displace', 'fluid', 'liquid', 'particles', 'morph', 'gradient', 'logo'] as const

/**
 * `mask:` as the `u_maskMode` the generative program branches on. See `glyphMask()` in `glsl.ts`.
 *
 * `gradient` is pinned to `0` whatever the author wrote: there is no texture bound in that mode,
 * so a stencil is not a thing it can have, and silently honouring `mask:` there would produce a
 * black rectangle rather than a warning.
 */
export const MASK_MODES: Record<string, number> = { alpha: 1, luma: 2, 'luma-invert': 3 }

/**
 * `hover:` as the bitfield `u_hover` tests — `both` is `stir | light` and not a third code path.
 *
 * Bits rather than four ordinals because the shader's two gestures act at different stages (one on
 * the sample coordinate, one on the colour that coordinate produced), so `both` is genuinely the
 * two of them and there is nothing for a third branch to say.
 */
export const HOVER_MODES: Record<string, number> = { none: 0, stir: 1, light: 2, both: 3 }

/**
 * `motion:` as the int `u_motion` branches on.
 *
 * `evolve` is `0` and is the default, because it is what this program has always done: time as the
 * noise field's third axis, the pattern changing in place. `drift` and `swirl` are additions on
 * top of it. See {@link SHADER_PARAMETERS.motion} for why the inert keyword had to exist.
 */
export const MOTION_MODES: Record<string, number> = { evolve: 0, drift: 1, swirl: 2 }

export type ShaderParamAccessor = EffectParams | {
  keyword?: (name: string) => string
  text: (name: string, fallback?: string) => string
  num: (name: string, fallback?: number) => number
}

/** Everything the authored parameters resolve to, ready to upload. The texture handles join it in the web. */
export interface ShaderOptions {
  mode: string
  seed: number
  scale: number
  warp: number
  noise: number
  grain: number
  /** Radians. */
  hue: number
  detail: number
  bands: number
  palette: Float32Array
  colorCount: number
  maskMode: number
  hover: number
  /** Radians. */
  angle: number
  motion: number
  backdropRgba: Rgba
  strength: number
  speed: number
  frequency: number
  chromatic: number
  iridescence: number
  tintRgba: Rgba
  isDuotone: boolean
  c1Rgba: Rgba
  c2Rgba: Rgba
  blendMode: number
  to: string
  progress: number
  scrubsFromScroll: boolean
  audioBand: AudioBand | null
}

/**
 * `mode:` read through the validating accessor when there is one, and off the raw text when there
 * is not — an external caller may hand this module the bare `{ text, num }` shape.
 */
function readShaderMode(params: ShaderParamAccessor): string {
  return ('keyword' in params && typeof params.keyword === 'function')
    ? params.keyword('mode')
    : params.text('mode', 'displace')
}

/**
 * `mask:` as `u_maskMode`, pinned off outside `logo`: `gradient` binds no texture, and every filter
 * mode's program declares no `u_maskMode` at all, so honouring `mask:` there could only mislead.
 */
function readMaskMode(params: ShaderParamAccessor, mode: string): number {
  return mode === 'logo' ? (MASK_MODES[params.text('mask', 'alpha')] ?? MASK_MODES.alpha!) : 0
}

/**
 * The duotone pair, and whether the author authored one at all.
 *
 * Duotone is on only when *both* stops were written — one colour is a tint, not a pair — but each
 * stop still parses against its own fallback so the uniforms are never left undefined.
 */
function readDuotoneColors(c1Text: string, c2Text: string, host?: HostColorParser): {
  isDuotone: boolean
  c1Rgba: Rgba
  c2Rgba: Rgba
} {
  return {
    isDuotone: Boolean(c1Text && c2Text),
    c1Rgba: parseColor(c1Text || '#000000', host),
    c2Rgba: parseColor(c2Text || '#ffffff', host),
  }
}

/**
 * @param params - The authored parameters.
 * @param host - The host's colour parser, threaded to every colour parse below. Optional because a
 *   caller holding nothing but an accessor is a supported shape, and the colours it authored are
 *   overwhelmingly hex.
 */
export function extractShaderOptions(
  params: ShaderParamAccessor,
  host?: HostColorParser,
): ShaderOptions {
  const mode = readShaderMode(params)
  const c1Text = params.text('color1', '')
  const c2Text = params.text('color2', '')
  const backdropText = params.text('backdrop', '').trim()
  const blendMap: Record<string, number> = { normal: 0, screen: 1, multiply: 2, add: 3 }
  const { palette, colorCount } = buildPalette([
    c1Text, c2Text, params.text('color3', ''), params.text('color4', ''), params.text('color5', ''),
  ], host)

  return {
    mode,
    seed: params.num('seed', 0),
    scale: params.num('scale', 1),
    warp: params.num('warp', 0),
    noise: params.num('noise', 0),
    grain: params.num('grain', 0),
    hue: parseAngleRadians(params.text('hue', '0deg')),
    detail: params.num('detail', 3),
    bands: params.num('bands', 0),
    palette,
    colorCount,
    maskMode: readMaskMode(params, mode),
    hover: HOVER_MODES[params.text('hover', 'none')] ?? 0,
    angle: parseAngleRadians(params.text('angle', '0deg')),
    motion: MOTION_MODES[params.text('motion', 'evolve')] ?? 0,
    // Read through the raw string rather than straight into `parseColor`, which answers opaque
    // white for an empty input — the fallback that makes an unset `color1` harmless would make an
    // unset `backdrop` a white plate behind every logo on the page.
    backdropRgba: backdropText ? parseColor(backdropText, host) : [0, 0, 0, 0],
    strength: params.num('strength', 0.5),
    speed: params.num('speed', 1.0),
    frequency: params.num('frequency', 10.0),
    chromatic: params.num('chromatic', 0.0),
    iridescence: params.num('iridescence', 0.0),
    tintRgba: parseColor(params.text('tint', '#ffffff'), host),
    ...readDuotoneColors(c1Text, c2Text, host),
    blendMode: blendMap[params.text('blend', 'normal')] ?? 0,
    to: params.text('to', ''),
    progress: params.num('progress', -1),
    // Compared against the one enabling word rather than "not `off`", so — exactly as with
    // `audioBand` below — a caller passing an unvalidated accessor, or an author who typed
    // `scrub: scrol`, cannot turn the bridge on by accident.
    scrubsFromScroll: params.text('scrub', 'off') === 'scroll',
    // `parseAudioBand` answers `null` for `off`, for an empty string, and for any word that is not
    // a band, so a caller passing an unvalidated accessor cannot turn the feature on by accident.
    audioBand: parseAudioBand(params.text('audio', 'off')),
  }
}

export const SHADER_PARAMETERS = {
  mode: { type: 'keyword' as const, default: 'displace', keywords: [...SHADER_MODES], cssProperty: '--kui-shader-mode' },
  strength: { type: 'number' as const, default: '0.5', minimum: 0, maximum: 10, cssProperty: '--kui-shader-strength' },
  speed: { type: 'number' as const, default: '1.0', minimum: 0, maximum: 10, cssProperty: '--kui-shader-speed' },
  frequency: { type: 'number' as const, default: '10.0', minimum: 0.1, maximum: 50, cssProperty: '--kui-shader-frequency' },
  chromatic: { type: 'number' as const, default: '0.0', minimum: 0, maximum: 1, cssProperty: '--kui-shader-chromatic' },
  /**
   * How far the colour ramp is wrapped back on itself — the shimmer count.
   *
   * Ranged 0..8 rather than the 0..1 it carried before `mode: gradient` existed. The old bound was
   * right for a mix amount and wrong for a wrap count, and it cost nothing to police because **no
   * fragment program declared `u_iridescence` at all** — the value was extracted and uploaded to a
   * location that was `null` in all five programs. It reaches a shader for the first time here.
   */
  iridescence: { type: 'number' as const, default: '0.0', minimum: 0, maximum: 8, cssProperty: '--kui-shader-iridescence' },
  tint: { type: 'color' as const, default: '#ffffff', cssProperty: '--kui-shader-tint' },
  /*
   * `color1`/`color2` keep their original meaning — the duotone pair `mode: displace` remaps a
   * photo through — and `mode: gradient` reads the same two as the first stops of its palette.
   * `color3`..`color5` extend that palette without touching the duotone contract.
   *
   * Five separate `color` parameters rather than one comma-separated list: the attribute grammar
   * splits effect segments on top-level commas, so a list would have to be quoted, and the only
   * type that could carry it (`text`) validates nothing — a mistyped stop would silently become
   * white through `parseColor`'s fallback, which is the worst failure a colour input can have.
   */
  color1: { type: 'color' as const, default: '', cssProperty: '--kui-shader-color1' },
  color2: { type: 'color' as const, default: '', cssProperty: '--kui-shader-color2' },
  color3: { type: 'color' as const, default: '', cssProperty: '--kui-shader-color3' },
  color4: { type: 'color' as const, default: '', cssProperty: '--kui-shader-color4' },
  color5: { type: 'color' as const, default: '', cssProperty: '--kui-shader-color5' },
  /*
   * The generative field's own controls. Every one of these is read by this module's JavaScript and
   * by no stylesheet, so — as `ParamSpecBase.cssProperty` warns — setting the custom property
   * directly does nothing at all. Widening one means widening it here.
   */
  /** Which pattern. The same seed gives the same image on every load, which is the point of it. */
  seed: { type: 'number' as const, default: '0', minimum: 0, maximum: 9999, integer: true, cssProperty: '--kui-shader-seed' },
  /** How zoomed the field is. Larger means smaller, more numerous shapes. */
  scale: { type: 'number' as const, default: '1', minimum: 0.05, maximum: 20, cssProperty: '--kui-shader-scale' },
  /**
   * How many octaves of detail ride on the base shapes.
   *
   * Named `detail` rather than the reference tools' "definition" — the plainer word for the same
   * idea. Capped at 6, which is `KUI_MAX_OCTAVES` in the shader; a seventh would be accepted here
   * and silently ignored there.
   */
  detail: { type: 'number' as const, default: '3', minimum: 1, maximum: 6, integer: true, cssProperty: '--kui-shader-detail' },
  /** How far a second field distorts the first. The difference between contour rings and liquid. */
  warp: { type: 'number' as const, default: '0', minimum: 0, maximum: 2, cssProperty: '--kui-shader-warp' },
  /**
   * How much of `fluid`, `liquid`, `particles` and `morph`'s motion comes from real noise.
   *
   * Those four shipped with a single trigonometric term standing in for noise, which bands and
   * repeats visibly. This crossfades that term into the same `kuiFbm` field `mode: gradient`
   * generates from — `0` is the shipped picture exactly, `1` is the field on its own, and the
   * values between are a genuine dial rather than a rounded switch.
   *
   * **It is off by default and must stay that way.** Four modes are already in use; turning this
   * on for them without being asked would restyle live pages. See `FILTER_NOISE_GLSL` in
   * `glsl.ts` for why it is a parameter of its own rather than `warp` doing double duty.
   *
   * Above `0` it is also what gives `seed`, `scale`, `warp` and `detail` a meaning on these four
   * modes; below it they are read and uploaded but nothing samples them. `mode: displace`'s ripple
   * is a deliberate radial wave rather than fake noise, and `gradient`/`logo` are already nothing
   * but the noise core, so all three ignore this.
   */
  noise: { type: 'number' as const, default: '0', minimum: 0, maximum: 1, cssProperty: '--kui-shader-noise' },
  /** Posterise the ramp into this many steps. `0` is off, as with `chromatic` and `iridescence`. */
  bands: { type: 'number' as const, default: '0', minimum: 0, maximum: 32, integer: true, cssProperty: '--kui-shader-bands' },
  /** Film grain amount. */
  grain: { type: 'number' as const, default: '0', minimum: 0, maximum: 1, cssProperty: '--kui-shader-grain' },
  /**
   * Hue rotation, as a real angle (`hue: 30deg`, `hue: 0.25turn`).
   *
   * An `angle` rather than a normalised scalar, matching `carousel`'s `tilt:` and this repository's
   * standing rejection of normalised ranges where a CSS unit exists. A bare `hue: 30` is accepted
   * too — `core/params.ts` normalises it to `30deg`.
   */
  hue: { type: 'angle' as const, default: '0deg', cssProperty: '--kui-shader-hue' },
  /**
   * Which part of `mode: logo`'s host image is the mark. Ignored by every other mode.
   *
   * `alpha` for the usual transparent-ground SVG or PNG. `luma` and `luma-invert` are for a format
   * that has no alpha to read — a JPEG under `alpha` gives an all-opaque stencil and fills the
   * whole rectangle. `luma` takes the bright pixels as the mark, `luma-invert` the dark ones; both
   * directions are spelled out because guessing produces a perfect negative of the mark, which
   * looks deliberate and is exactly wrong.
   */
  mask: { type: 'keyword' as const, default: 'alpha', keywords: ['alpha', 'luma', 'luma-invert'], cssProperty: '--kui-shader-mask' },
  /**
   * How `mode: gradient` and `mode: logo` answer the pointer. Ignored by the five filter modes.
   *
   * Being *responsive to the pointer* is the one thing a shader background does that a video of a
   * shader cannot, and these two modes — the two built to stand in for a video background — were
   * the only ones in the tier with no pointer response at all. `displace` and `fluid` have read
   * `u_mouse` since they were written.
   *
   * - `stir` — the cursor drags the colour flow around it, like stirring thick paint. It moves the
   *   field's *sample point*, so on `mode: logo` the mark's edges do not move: `glyphMask()` reads
   *   the host image at the undistorted coordinate and multiplies the finished colour, which means
   *   the fill swirls inside a stencil that stays exactly where it was.
   * - `light` — the cursor is a torch held over the surface. Nothing moves; the colour under the
   *   pointer is multiplied up, which raises its saturation rather than washing it toward white.
   * - `both` — the two together. They compose cleanly because they act at different stages, one on
   *   the coordinate and one on the colour that coordinate produced.
   *
   * `none` by default, and `none` means the shader never reads `u_mouse` at all — not that it
   * reads it and multiplies by zero. Every page already running these modes renders what it always
   * rendered, byte for byte.
   *
   * With no pointer yet — the state of every page on load, every phone, and every screenshot —
   * `computeMousePos` answers the element's centre, so `light` rests as a centred glow and `stir`
   * as a centred swirl. Both are compositions someone might have authored on purpose, which is the
   * bar a resting state has to clear.
   */
  hover: { type: 'keyword' as const, default: 'none', keywords: ['none', 'stir', 'light', 'both'], cssProperty: '--kui-shader-hover' },
  /**
   * A colour painted behind the generative field, inside the element's own shape.
   *
   * What it is for is `mode: logo`: outside the mark the field has no coverage, so this is the
   * plate the mark sits on instead of the page showing through.
   *
   * On a bare `mode: gradient` it is **invisible**, and that is arithmetic rather than an
   * oversight — the field is opaque, so there is nothing behind it to see. It becomes visible
   * there through a `tint` whose alpha is below 1, which is how a field is made to sit *on* a page
   * colour rather than replace it. Unset by default, and read through the raw parameter string
   * rather than `parseColor`, whose empty-input fallback is opaque white.
   */
  backdrop: { type: 'color' as const, default: '', cssProperty: '--kui-shader-backdrop' },
  /**
   * The generative field's orientation: the axis it runs along.
   *
   * `transform: rotate()`'s convention — clockwise-positive, `0deg` pointing right — because that
   * is the one an author already has. It turns the field's whole domain, so it is visible at the
   * library defaults rather than only in company with another parameter, and it is the axis
   * `motion: drift` travels along. One idea with two consequences, not two behaviours: the field
   * has an axis, this names it, and `drift` slides along the thing it named.
   *
   * An `angle` rather than a normalised scalar, matching `hue` above and this repository's
   * standing rejection of 0..1 ranges where a CSS unit exists. A bare `angle: 30` is accepted —
   * `core/params.ts` normalises it to `30deg`.
   */
  angle: { type: 'angle' as const, default: '0deg', cssProperty: '--kui-shader-angle' },
  /**
   * How the generative field moves. Ignored by the five filter modes.
   *
   * - `evolve` — the field changes *in place*. Time is the noise function's third axis rather than
   *   a translation of a 2D field, which is why it reads as the pattern genuinely evolving instead
   *   of sliding past. See `NOISE_GLSL` in `glsl.ts`.
   * - `drift` — it also travels along `angle`, at a rate proportional to `scale` so the visual
   *   speed is the same at any zoom.
   * - `swirl` — it also turns about the element's centre.
   *
   * **`evolve` exists so that the default can be inert.** `drift` would have been the natural
   * default name, and it is what this parameter's brief asked for — but `drift` is a new look, and
   * defaulting to it would restyle every page already running `gradient` or `logo` on the next
   * release. That is the same trap `noise:` above is written around, and the reason `hover:`
   * defaults to `none`. So the shipped behaviour keeps the default and gets an accurate name, and
   * the two new ones are opt-in. `drift` and `swirl` add to `evolve` rather than replacing it, so
   * a travelling field is still changing as it goes rather than one frozen picture towed across
   * the box.
   */
  motion: { type: 'keyword' as const, default: 'evolve', keywords: ['evolve', 'drift', 'swirl'], cssProperty: '--kui-shader-motion' },
  blend: { type: 'keyword' as const, default: 'normal', keywords: ['normal', 'screen', 'multiply', 'add'], cssProperty: '--kui-shader-blend' },
  to: { type: 'text' as const, default: '', cssProperty: '--kui-shader-to' },
  /**
   * A fixed scrub position, 0..1. `-1` is the unauthored sentinel and means "no scrub".
   *
   * `--kui-shader-progress`, **not** `--kui-progress`. Every authored parameter reaches
   * `element.style` as its custom property — `core/compile.ts`'s `buildPlan` runs `resolveParams`
   * over JS-rendered entries too — so while this pointed at `--kui-progress` an authored
   * `progress: 0.4` wrote the scroll primitives' own channel onto the element: it raced
   * `scroll-progress` when the two were composed, and it inherited down to every descendant
   * shader and pinned timeline underneath. `test/carousel-3d.test.ts` already carries a
   * regression test that a primitive must not publish `--kui-progress` meaning something else.
   * Nothing is lost by renaming — this module reads the authored value from the parameter, never
   * back off the property.
   */
  progress: { type: 'number' as const, default: '-1', minimum: -1, maximum: 1, cssProperty: '--kui-shader-progress' },
  /**
   * Whether this shader is scrubbed by `--kui-progress` — the property `scroll-progress`,
   * `timeline: pin` and the rest of the scroll family publish.
   *
   * Opt-in, and `off` by default, for the same reason `audio:` below is: the value arrives as a
   * custom property written by some *other* primitive, and `--kui-progress` is an ordinary
   * inheriting custom property, so a shader that read one unasked changed its own output the
   * moment an unrelated `scroll-progress` appeared anywhere above it in the tree. That was not a
   * subtle drift — at the top of a scroll range the published value is `0`, every program
   * multiplies its effect by it, and the shader rendered an untouched copy of the source image.
   * Dead, silently, with no way for the author to decline.
   *
   * `keyword`, so the list is closed and a typo warns instead of quietly doing nothing.
   * `--kui-shader-scrub` is a name read by this module's JavaScript and by no stylesheet, so
   * setting the custom property directly does nothing; the value itself is read from
   * `--kui-progress`, which is a different contract entirely.
   */
  scrub: { type: 'keyword' as const, default: 'off', keywords: ['off', 'scroll'], cssProperty: '--kui-shader-scrub' },
  /**
   * Which `audio-source` band drives this shader, if any.
   *
   * Opt-in, and `off` by default: the value arrives as a custom property written by some *other*
   * primitive, so a shader that read one unasked would change its own output the moment an
   * unrelated `audio-source` appeared anywhere above it in the tree.
   *
   * `keyword`, so the list is closed — and `--kui-shader-audio` is a name, read by this module's
   * JavaScript and by no stylesheet, so setting the custom property in CSS does nothing. The
   * band values themselves are read from `--kui-audio-*`, which is a different contract entirely
   * (`audio.ts`'s `AUDIO_BAND_PROPERTIES`).
   */
  audio: { type: 'keyword' as const, default: 'off', keywords: ['off', ...AUDIO_BANDS], cssProperty: '--kui-shader-audio' },
}

export const SHADERS_PRESETS: readonly PresetDescriptor[] = [
  { name: 'shaders', primitive: 'shaders' },
  { name: 'shader-displace', primitive: 'shaders', params: { mode: 'displace' } },
  { name: 'shader-fluid', primitive: 'shaders', params: { mode: 'fluid' } }, { name: 'fluid-pointer', primitive: 'shaders', params: { mode: 'fluid' } },
  { name: 'shader-liquid', primitive: 'shaders', params: { mode: 'liquid' } }, { name: 'liquid-distort', primitive: 'shaders', params: { mode: 'liquid' } },
  { name: 'shader-particles', primitive: 'shaders', params: { mode: 'particles' } }, { name: 'particle-field', primitive: 'shaders', params: { mode: 'particles' } },
  { name: 'shader-morph', primitive: 'shaders', params: { mode: 'morph' } }, { name: 'image-morph', primitive: 'shaders', params: { mode: 'morph' } },
  /*
   * The generative family. One fragment program, four sets of defaults — a preset here is a
   * starting point in the same parameter space, not a separate shader.
   *
   * These are the only presets in the catalog that work on an element with no image in it, and
   * their honest surface is still an element nothing overlaps — but for a different reason than it
   * used to be. The shared canvas now defaults to `z-index: 1`, so a positioned headline laid over
   * one of these paints on top of it, where before the headline vanished behind it. Better, and
   * still not composition: `border-radius`, ancestor clipping and ancestor opacity are reproduced
   * in the fragment shader, but the replica's place in the stacking order is the *canvas's*, not
   * the element's. `--kui-shader-z` moves that one canvas and every replica on it together. See
   * `docs/advanced-modules.md`.
   */
  { name: 'shader-gradient', primitive: 'shaders', params: { mode: 'gradient' } },
  { name: 'gradient-liquid', primitive: 'shaders', params: { mode: 'gradient', warp: '1.1', detail: '4', speed: '0.4' } },
  { name: 'gradient-bands', primitive: 'shaders', params: { mode: 'gradient', bands: '8', warp: '0.6', speed: '0.3' } },
  // No palette on purpose: with fewer than two colours set the ramp falls back to its default pair,
  // and the sheen comes from wrapping it rather than from the stops themselves.
  { name: 'gradient-holo', primitive: 'shaders', params: { mode: 'gradient', iridescence: '3', chromatic: '0.5', warp: '0.4', speed: '0.5' } },
  /*
   * `logo` is the one generative mode with no stacking caveat at all. It replaces an `<img>`
   * exactly as the five filters do — the host image is the stencil, not the picture — so a mark
   * painting over the page is what an author wants rather than the limitation above.
   *
   * `<img src="mark.svg" data-kui="shader-logo">` and nothing else: the asset already carries the
   * shape, `object-fit` already decides where it sits, and the element is already the right size.
   */
  { name: 'shader-logo', primitive: 'shaders', params: { mode: 'logo' } },
  { name: 'logo-gradient', primitive: 'shaders', params: { mode: 'logo', warp: '0.8', detail: '4', scale: '1.6', speed: '0.4' } },
]

export const SHADERS_DESCRIPTOR: JavascriptPrimitiveDescriptor = {
  id: 'shaders',
  channels: ['opacity'],
  parameters: SHADER_PARAMETERS,
  timelines: ['time', 'view', 'scroll'],
  activations: ['load', 'enter', 'hover', 'click'],
  defaultActivation: 'load',
  perfClass: 'continuous',
  reducedMotion: 'disable',
}
