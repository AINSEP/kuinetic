import type { ParameterSchema } from '../types.js'
import type { PresetDescriptor, PrimitiveDescriptor } from './descriptors.js'

/**
 * Material descriptors (catalog section S): `glass`, a resting translucent surface. Nothing here
 * animates, so there is no track; the descriptor is the schema, the channel claim and the facts a
 * host needs to schedule it. `glass.css` and the `backdrop-filter` rendering stay with the web.
 */

/**
 * The unset sentinel, meaning *the author wrote no value at all*.
 *
 * Identical in purpose to `COLOR_PARAMS`' empty defaults in `interaction-shared.ts` and to
 * `ANGLE_UNSET` in `transforms.ts`, and load-bearing for the same reason: `resolveParams` emits
 * only authored parameters, so an empty default guarantees *no declaration is written*, and
 * `glass.css`'s own `var(--kui-glass-rim, rgb(255 255 255 / 0.22))` fallback chain decides. A real
 * default here would seize the value from every author who never asked for one, and — worse for
 * `radius:` — would put an inline custom property in front of a page's own `border-radius`.
 */
const UNSET = ''

/**
 * `glass`'s knobs. Every literal in `glass.css` appears here with the same value as its
 * `var()` fallback, so the rules keep working untouched when nothing is authored.
 *
 * The design requirement this schema answers is total parameter control from the attribute —
 * `data-kui="glass opacity:0.8 blur:20px rim:silver"` has to work, and `0.8` and `80%`
 * have to mean the same thing. That is what `'number|percentage'` is for: it normalises the
 * percentage spelling to the number *before* validation, so `minimum`/`maximum` still bound the
 * parameter whichever way it was written (see `BOUNDED_TYPES` in `core/params.ts`).
 */
export const GLASS_PARAMETERS: ParameterSchema = {
  /**
   * Backdrop blur radius.
   *
   * `length`, not `'length|percentage'`: a percentage in `blur()` is not valid CSS at all, so
   * declaring the union would advertise a spelling the browser drops on the floor.
   *
   * **Unbounded, knowingly.** `blur:400px` is accepted, and on a large panel it is genuinely
   * expensive — see this primitive's `perfClass` note. There is no way to bound it in the schema:
   * `maximum` applies only to `BOUNDED_TYPES` (`number` and `number|percentage`), because a length
   * has no single scale to compare against, and re-typing this as a unitless number to gain the
   * bound would break the one spelling every author already knows. Documented in
   * `docs/catalog.md` instead, which is where the cost belongs anyway.
   */
  blur: { type: 'length', default: '16px', cssProperty: '--kui-glass-blur' },
  /**
   * Backdrop saturation multiplier. `1` leaves the backdrop's colour alone; the `1.6` default
   * pushes it back up because the blur above has just averaged it toward grey.
   *
   * `minimum: 0` and no maximum: `saturate()` is defined for any non-negative value and the
   * over-driven look (`saturate:3`) is a legitimate one. Negative is not — CSS clamps it silently,
   * which is exactly the kind of accepted-then-ignored value the schema exists to name out loud.
   */
  saturate: {
    type: 'number|percentage',
    default: '1.6',
    cssProperty: '--kui-glass-saturate',
    finite: true,
    minimum: 0,
  },
  /**
   * How opaque the tint is. Bounded to 0..1 because it is an alpha, and `glass.css` spends it as
   * the mix percentage in a `color-mix()` — a value outside the range would clamp there anyway,
   * silently, which is worse than a warning naming the parameter.
   */
  opacity: {
    type: 'number|percentage',
    default: '0.12',
    cssProperty: '--kui-glass-opacity',
    finite: true,
    minimum: 0,
    maximum: 1,
  },
  /**
   * The colour the tint is mixed from — the glass itself, before {@link GLASS_PARAMETERS.opacity}
   * decides how much of it shows. White on a dark page, near-black on a light one.
   */
  tint: { type: 'color', default: UNSET, cssProperty: '--kui-glass-tint' },
  /**
   * The hairline rim colour, which is also the sheen's colour by fallback — one light source lights
   * both, so `rim:silver` recolours the edge and the highlight together. `glass.css`'s
   * `--kui-glass-sheen-color` is the hand-set property for anyone who wants them to disagree.
   *
   * Its own `var()` fallback carries an alpha (`rgb(255 255 255 / 0.22)`), so an author writing a
   * bare keyword — `rim:silver` — gets a fully opaque hairline. That is the literal request and is
   * left alone rather than second-guessed with a `color-mix`; an author who wants it faint writes
   * the alpha themselves, which the `color` type accepts in every CSS spelling.
   */
  rim: { type: 'color', default: UNSET, cssProperty: '--kui-glass-rim' },
  /** Hairline thickness. Its own parameter rather than folded into `rim:`, because there is no
   *  colour type that carries a width and inventing one would mean parsing the `border` grammar. */
  'rim-width': { type: 'length', default: '1px', cssProperty: '--kui-glass-rim-width' },
  /**
   * Strength of the top-weighted sheen gradient, as an alpha on the rim colour. `0` removes it and
   * leaves a flat tinted panel, which is the right base for a surface that composes `shine-sweep`
   * for its highlight instead.
   */
  sheen: {
    type: 'number|percentage',
    default: '0.16',
    cssProperty: '--kui-glass-sheen',
    finite: true,
    minimum: 0,
    maximum: 1,
  },
  /**
   * Corner radius. `'length|percentage'` because both are real readings here and neither can be
   * normalised into the other — `radius:50%` resolves against a box this code has not measured.
   *
   * This is what makes one primitive cover both halves of the reference: `glass` is a
   * panel, and `glass radius:999px` is a pill. A second preset for the pill would be a
   * near-duplicate name for a one-value difference, which is the thing this catalog's
   * one-primitive-many-names shape exists to avoid.
   *
   * {@link UNSET} rather than `'16px'` for the reason that constant documents: an authored value
   * becomes an *inline* custom property, and defaulting it would put the library's opinion in
   * front of a page that already set its own `border-radius`. Unauthored, `glass.css`'s own 16px
   * fallback applies from inside `@layer kui.effects`, which any unlayered page rule beats.
   */
  radius: { type: 'length|percentage', default: UNSET, cssProperty: '--kui-glass-radius' },
}

/** Paint class `paint`: a backdrop filter costs when anything behind the element changes. */
export const GLASS_DESCRIPTOR: PrimitiveDescriptor = {
  id: 'glass',
  channels: ['background', 'backdrop'],
  parameters: GLASS_PARAMETERS,
  // An abstention: the primitive never reads `Timeline`, so it does not narrow a neighbour's.
  timelines: ['time', 'view', 'scroll', 'pin'],
  activations: ['load', 'enter', 'manual'],
  reducedMotion: 'shorten',
  perfClass: 'paint',
}

/** Preset and primitive share the id `glass`; the registry keeps them in separate maps. No phase. */
export const GLASS_PRESET: PresetDescriptor = { name: 'glass', primitive: 'glass' }
