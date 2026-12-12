import type { EffectSpec, KeywordParamSpec, ParameterSchema } from '../types.js'
import type {
  PresetDescriptor,
  PrimitiveDescriptor,
  TrackDeclaration,
  TrackDescriptor,
  TrackSet,
  TrackStop,
} from '../motion/descriptors.js'

/**
 * Text styling as data: the thirteen pure-CSS names of section D (gradients and sweeps, the
 * variable-font axes, the marquee, the redaction bar, the extruded shadow) and the one value
 * decision among them, `var-axis`'s tag grammar.
 *
 * Not here, on purpose: the static rules in `text.css` (the gradient paint, the stroke, the shadow
 * stack) stay hand-written, and so does everything that restructures text. Segmentation, reveals
 * and the typing state machines are in `segments.ts`, `reveal.ts` and `playback.ts`; splitting
 * nodes and measuring lines is DOM work and stays in `effects/catalog/text-shared.ts`.
 */

const fontWeightParams = {
  from: { type: 'number', default: '100', cssProperty: '--kui-from-weight', minimum: 1, maximum: 1000 },
  to: { type: 'number', default: '800', cssProperty: '--kui-to-weight', minimum: 1, maximum: 1000 },
} as const satisfies ParameterSchema

const fontWidthParams = {
  from: { type: 'percentage', default: '75%', cssProperty: '--kui-from-width' },
  to: { type: 'percentage', default: '125%', cssProperty: '--kui-to-width' },
} as const satisfies ParameterSchema

const fontSlantParams = {
  from: { type: 'angle', default: '0deg', cssProperty: '--kui-from-slant' },
  to: { type: 'angle', default: '10deg', cssProperty: '--kui-to-slant' },
} as const satisfies ParameterSchema

const textSweepParams = {
  color: { type: 'color', default: 'currentColor', cssProperty: '--kui-sweep-color' },
} as const satisfies ParameterSchema

const extrudeParams = {
  angle: { type: 'angle', default: '-20deg', cssProperty: '--kui-from-angle' },
  distance: { type: 'length', default: '32px', cssProperty: '--kui-distance' },
} as const satisfies ParameterSchema

const gradientSweepParams = {
  ...textSweepParams,
  fill: { type: 'keyword', default: 'false', keywords: ['true', 'false'], cssProperty: '--kui-sweep-fill' },
} as const satisfies ParameterSchema

/** The paint `gradient-sweep fill:true` swaps in: a hard 50% edge between the colour and a faint copy. */
const FILL_PAINT =
  'linear-gradient(90deg, var(--kui-sweep-color, currentColor) 50%, color-mix(in srgb, var(--kui-sweep-color, currentColor) 20%, transparent) 50%)'

/** The parameters only the `fill:true` variant adds; the keyframe reads them with its own fallbacks. */
const GRADIENT_SWEEP_FILL_SCHEMA = {
  paint: { type: 'keyword', default: FILL_PAINT, keywords: [FILL_PAINT], cssProperty: '--kui-sweep-paint' },
  'fill-start': { type: 'percentage', default: '100%', cssProperty: '--kui-sweep-start' },
  'fill-end': { type: 'percentage', default: '0%', cssProperty: '--kui-sweep-end' },
  'fill-size': { type: 'percentage', default: '200%', cssProperty: '--kui-sweep-size' },
} as const satisfies ParameterSchema

/**
 * A four-character OpenType variation axis tag, exactly as `font-variation-settings` spells it.
 *
 * **Case is significant and is never normalised.** The five registered axes are lowercase (`wght`,
 * `wdth`, `slnt`, `ital`, `opsz`) and every vendor axis is uppercase (`GRAD`, `CASL`, `MONO`, ...),
 * which is how a font tells the two apart; lowercasing would turn every custom axis into a tag no
 * font has, and the failure is silent. Narrower than the OpenType grammar (any byte in U+20-U+7E),
 * which admits `"` and `\` and so would let an authored value escape the CSS string it lands in.
 */
const AXIS_TAG = /^[A-Za-z0-9]{4}$/

/** The axis tag itself, split out so {@link varAxisVariant} can re-declare it per spec. */
const varAxisTagSpec: KeywordParamSpec = {
  type: 'keyword',
  // Quoted, because that is what reaches the stylesheet: `font-variation-settings` takes a
  // `<string>`, and an unquoted `wght` is an ident that makes the whole declaration invalid.
  default: '"wght"',
  cssProperty: '--kui-axis',
  // Deliberately empty, not a guess at the real axis list: the accepted set is open, which no
  // closed list can express. `varAxisVariant` synthesises a one-entry list per authored spec, so
  // this declared list is only reachable if that variant did not run, and empty then rejects and
  // falls back to the stylesheet's own `"wght"`, the safe direction.
  keywords: [],
}

/**
 * The generic variable-font axis: `data-kui="var-axis axis:GRAD from:0 to:150"`.
 *
 * `from`/`to` are deliberately unbounded numbers: axis ranges belong to the font, not to CSS, and
 * CSS Fonts 4 clamps an out-of-range value to the range the font declares. The defaults are
 * weight-shaped (100 to 900) because `wght` is the most common axis.
 */
export const varAxisParams: ParameterSchema = {
  axis: varAxisTagSpec,
  from: { type: 'number', default: '100', cssProperty: '--kui-from-axis', finite: true },
  to: { type: 'number', default: '900', cssProperty: '--kui-to-axis', finite: true },
}

/** What a primitive's `variantFor` may answer: parameter values to resolve and a schema to resolve them against. */
export interface ParameterRefinement {
  readonly params?: Record<string, string>
  readonly schema?: ParameterSchema
}

/**
 * Turn an authored `axis:GRAD` into the quoted CSS string the keyframe needs, and into a schema
 * that accepts exactly that one value.
 *
 * A rejected tag is *dropped*, not substituted: rewriting it to the default would animate the
 * wrong axis under a name the author did not write, so the `var()` fallback stays in force and the
 * warning is the only account of what happened. `spec` is never touched.
 *
 * @complexity O(p) time and space in the spec's parameter count, for the copy.
 */
export function varAxisVariant(spec: Pick<EffectSpec, 'params'>, warn: (message: string) => void): ParameterRefinement {
  const tag = spec.params['axis']
  if (tag === undefined) return {}

  const rest = Object.fromEntries(Object.entries(spec.params).filter(([key]) => key !== 'axis'))
  if (!AXIS_TAG.test(tag)) {
    warn(
      `"axis:${tag}" is not an OpenType axis tag — expected exactly four letters or digits, ` +
        `case-significant, e.g. axis:wght (registered) or axis:GRAD (vendor)`,
    )
    return { params: rest }
  }

  const quoted = `"${tag}"`
  return {
    params: { ...rest, axis: quoted },
    schema: { axis: { ...varAxisTagSpec, keywords: [quoted] } },
  }
}

/**
 * `gradient-sweep fill:true` swaps the soft highlight for a hard-edged fill that wipes across the
 * glyphs; any other value leaves the primitive as declared.
 */
export function gradientSweepVariant(spec: Pick<EffectSpec, 'params'>): ParameterRefinement {
  if (spec.params['fill'] !== 'true') return {}
  return {
    params: { ...spec.params, paint: FILL_PAINT, 'fill-start': '100%', 'fill-end': '0%', 'fill-size': '200%' },
    schema: { ...GRADIENT_SWEEP_FILL_SCHEMA },
  }
}

export const TEXT_SHIMMER_DESCRIPTOR: PrimitiveDescriptor = {
  id: 'text-shimmer',
  // `color` beside `background`: the rule sets `-webkit-text-fill-color: transparent`, a real claim
  // on the glyph fill that `text-outline-fill` animates on its own `color` channel.
  channels: ['background', 'color'],
  parameters: {},
  reducedMotion: 'disable',
}
export const TEXT_GRADIENT_SWEEP_DESCRIPTOR: PrimitiveDescriptor = {
  id: 'text-gradient-sweep',
  channels: ['background', 'color'],
  parameters: gradientSweepParams,
}
/** `highlight-sweep` and `underline-draw` paint only a `background-image`, so they claim no `color`. */
export const TEXT_SWEEP_DESCRIPTOR: PrimitiveDescriptor = {
  id: 'text-sweep',
  channels: ['background'],
  parameters: {
    ...textSweepParams,
    position: { type: 'percentage', default: '100%', cssProperty: '--kui-sweep-position' },
  },
}
export const TEXT_OUTLINE_FILL_DESCRIPTOR: PrimitiveDescriptor = {
  id: 'text-outline-fill',
  channels: ['stroke', 'color'],
  parameters: {},
}
export const VAR_WEIGHT_DESCRIPTOR: PrimitiveDescriptor = { id: 'var-weight', channels: ['font'], parameters: fontWeightParams }
export const VAR_WIDTH_DESCRIPTOR: PrimitiveDescriptor = { id: 'var-width', channels: ['font'], parameters: fontWidthParams }
export const VAR_SLANT_DESCRIPTOR: PrimitiveDescriptor = { id: 'var-slant', channels: ['font'], parameters: fontSlantParams }
export const VAR_AXIS_DESCRIPTOR: PrimitiveDescriptor = { id: 'var-axis', channels: ['font'], parameters: varAxisParams }
/** `discrete` too: the shared rule pins `display: flex` so the two copies sit side by side. */
export const TEXT_MARQUEE_DESCRIPTOR: PrimitiveDescriptor = {
  id: 'text-marquee',
  channels: ['translate', 'discrete'],
  parameters: {
    speed: { type: 'number', default: '0', finite: true, minimum: 0, cssProperty: '--kui-marquee-speed' },
  },
  timelines: ['time', 'scroll'],
  reducedMotion: 'disable',
}
/** `discrete` too: the rule pins `display: inline-block` for sizing. */
export const REDACTION_REVEAL_DESCRIPTOR: PrimitiveDescriptor = {
  id: 'redaction-reveal',
  channels: ['clip', 'discrete', 'pseudo-before'],
  parameters: {},
}
/** `text-shadow` and `discrete` for the static six-layer extrusion and its `inline-block` sizing. */
export const TEXT_3D_EXTRUDE_DESCRIPTOR: PrimitiveDescriptor = {
  id: 'text-3d-extrude',
  channels: ['rotate', 'translate', 'text-shadow', 'discrete'],
  parameters: extrudeParams,
}

export const TEXT_PRIMITIVE_DESCRIPTORS: readonly PrimitiveDescriptor[] = [
  TEXT_SHIMMER_DESCRIPTOR,
  TEXT_GRADIENT_SWEEP_DESCRIPTOR,
  TEXT_SWEEP_DESCRIPTOR,
  TEXT_OUTLINE_FILL_DESCRIPTOR,
  VAR_WEIGHT_DESCRIPTOR,
  VAR_WIDTH_DESCRIPTOR,
  VAR_SLANT_DESCRIPTOR,
  VAR_AXIS_DESCRIPTOR,
  TEXT_MARQUEE_DESCRIPTOR,
  REDACTION_REVEAL_DESCRIPTOR,
  TEXT_3D_EXTRUDE_DESCRIPTOR,
]

const declare = (property: string, value: string): TrackDeclaration => ({ property, values: [{ literal: value }] })
const ends = (from: TrackDeclaration, to: TrackDeclaration): TrackStop[] => [
  { at: 'from', declarations: [from] },
  { at: 'to', declarations: [to] },
]
const reads = (property: string, param: string, ...lead: string[]): TrackDeclaration => ({
  property,
  values: [...lead.map((literal) => ({ literal })), { param }],
})

export const GRADIENT_SHIMMER_TRACK: TrackDescriptor = {
  id: 'kui-gradient-shimmer',
  stops: ends(declare('background-position', '200% 0'), declare('background-position', '-200% 0')),
}

/** The start and end read the fill variant's custom properties, falling back to the soft sweep's own travel. */
export const GRADIENT_SWEEP_TRACK: TrackDescriptor = {
  id: 'kui-gradient-sweep',
  stops: ends(
    { property: 'background-position', values: [{ param: 'fill-start', fallback: '220%' }, { literal: '0' }] },
    { property: 'background-position', values: [{ param: 'fill-end', fallback: '-60%' }, { literal: '0' }] },
  ),
}
export const HIGHLIGHT_SWEEP_TRACK: TrackDescriptor = {
  id: 'kui-highlight-sweep',
  stops: [{ at: 'to', declarations: [declare('background-size', '100% 100%')] }],
}
export const UNDERLINE_DRAW_TRACK: TrackDescriptor = {
  id: 'kui-underline-draw',
  stops: [{ at: 'to', declarations: [declare('background-size', '100% 2px')] }],
}
/** Only the fill animates, so the stroke keeps reading a stable `currentColor`. */
export const TEXT_OUTLINE_FILL_TRACK: TrackDescriptor = {
  id: 'kui-text-outline-fill',
  stops: [{ at: 'to', declarations: [declare('-webkit-text-fill-color', 'currentColor')] }],
}
export const VAR_WEIGHT_TRACK: TrackDescriptor = {
  id: 'kui-var-weight',
  stops: ends(reads('font-weight', 'from'), reads('font-weight', 'to')),
}
export const VAR_WIDTH_TRACK: TrackDescriptor = {
  id: 'kui-var-width',
  stops: ends(reads('font-stretch', 'from'), reads('font-stretch', 'to')),
}
/** `oblique <angle>` leans right for positive angles, the opposite of the `slnt` axis. */
export const VAR_SLANT_TRACK: TrackDescriptor = {
  id: 'kui-var-slant',
  stops: ends(reads('font-style', 'from', 'oblique'), reads('font-style', 'to', 'oblique')),
}
/** The tag is read from `axis` WITH its quotes, because CSS cannot add them around a substitution. */
export const VAR_AXIS_TRACK: TrackDescriptor = {
  id: 'kui-var-axis',
  stops: ends(
    { property: 'font-variation-settings', values: [{ param: 'axis' }, { param: 'from' }] },
    { property: 'font-variation-settings', values: [{ param: 'axis' }, { param: 'to' }] },
  ),
}
export const MARQUEE_TRACK: TrackDescriptor = {
  id: 'kui-marquee',
  stops: [{ at: 'to', declarations: [declare('translate', '-50% 0')] }],
}
/** Animates a registered custom property the bar's `::before` reads back, since a pseudo-element cannot be targeted. */
export const REDACTION_REVEAL_TRACK: TrackDescriptor = {
  id: 'kui-redaction-reveal',
  stops: [{ at: 'to', declarations: [declare('--kui-redaction-x', '100%')] }],
}
export const TEXT_3D_EXTRUDE_TRACK: TrackDescriptor = {
  id: 'kui-text-3d-extrude',
  stops: [
    {
      at: 'from',
      declarations: [
        { property: 'rotate', values: [{ param: 'angle' }] },
        reads('translate', 'distance', '0'),
      ],
    },
    { at: 'to', declarations: [declare('rotate', '0deg'), declare('translate', '0 0')] },
  ],
}

/** The keyframe reads fill-variant properties no declared parameter owns, so it renders against a superset. */
const GRADIENT_SWEEP_RENDER_DESCRIPTOR: PrimitiveDescriptor = {
  ...TEXT_GRADIENT_SWEEP_DESCRIPTOR,
  parameters: { ...gradientSweepParams, ...GRADIENT_SWEEP_FILL_SCHEMA },
}

/** Every text-styling track, rendered against the primitive that plays it. */
export const TEXT_TRACK_SETS: readonly TrackSet[] = [
  { primitive: TEXT_SHIMMER_DESCRIPTOR, tracks: [GRADIENT_SHIMMER_TRACK] },
  { primitive: GRADIENT_SWEEP_RENDER_DESCRIPTOR, tracks: [GRADIENT_SWEEP_TRACK] },
  { primitive: TEXT_SWEEP_DESCRIPTOR, tracks: [HIGHLIGHT_SWEEP_TRACK, UNDERLINE_DRAW_TRACK] },
  { primitive: TEXT_OUTLINE_FILL_DESCRIPTOR, tracks: [TEXT_OUTLINE_FILL_TRACK] },
  { primitive: VAR_WEIGHT_DESCRIPTOR, tracks: [VAR_WEIGHT_TRACK] },
  { primitive: VAR_WIDTH_DESCRIPTOR, tracks: [VAR_WIDTH_TRACK] },
  { primitive: VAR_SLANT_DESCRIPTOR, tracks: [VAR_SLANT_TRACK] },
  { primitive: VAR_AXIS_DESCRIPTOR, tracks: [VAR_AXIS_TRACK] },
  { primitive: TEXT_MARQUEE_DESCRIPTOR, tracks: [MARQUEE_TRACK] },
  { primitive: REDACTION_REVEAL_DESCRIPTOR, tracks: [REDACTION_REVEAL_TRACK] },
  { primitive: TEXT_3D_EXTRUDE_DESCRIPTOR, tracks: [TEXT_3D_EXTRUDE_TRACK] },
]

/** The thirteen CSS-tier names in catalog order. Linear `marquee-scroll-linked`: scroll position is already the clock. */
export const TEXT_PRESET_DESCRIPTORS: readonly PresetDescriptor[] = [
  { name: 'gradient-shimmer', phase: 'idle', primitive: 'text-shimmer', track: GRADIENT_SHIMMER_TRACK.id },
  { name: 'gradient-sweep', primitive: 'text-gradient-sweep', track: GRADIENT_SWEEP_TRACK.id },
  { name: 'highlight-sweep', primitive: 'text-sweep', track: HIGHLIGHT_SWEEP_TRACK.id, params: { color: 'gold' } },
  { name: 'underline-draw', primitive: 'text-sweep', track: UNDERLINE_DRAW_TRACK.id },
  { name: 'text-outline-fill', primitive: 'text-outline-fill', track: TEXT_OUTLINE_FILL_TRACK.id },
  { name: 'var-weight', primitive: 'var-weight', track: VAR_WEIGHT_TRACK.id },
  { name: 'var-width', primitive: 'var-width', track: VAR_WIDTH_TRACK.id },
  { name: 'var-slant', primitive: 'var-slant', track: VAR_SLANT_TRACK.id },
  { name: 'var-axis', primitive: 'var-axis', track: VAR_AXIS_TRACK.id },
  { name: 'marquee', phase: 'idle', primitive: 'text-marquee', track: MARQUEE_TRACK.id },
  { name: 'marquee-scroll-linked', primitive: 'text-marquee', track: MARQUEE_TRACK.id, params: { ease: 'linear' } },
  { name: 'redaction-reveal', primitive: 'redaction-reveal', track: REDACTION_REVEAL_TRACK.id },
  { name: 'text-3d-extrude', primitive: 'text-3d-extrude', track: TEXT_3D_EXTRUDE_TRACK.id, cloak: true },
]
