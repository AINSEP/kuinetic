import type { ParameterSchema } from '../types.js'
import type { PresetDescriptor, PrimitiveDescriptor } from './descriptors.js'

/**
 * Static transform descriptors (catalog section R): `rotate-static`, a fixed rotation written once
 * and left in place. It animates nothing, so it has no track; the web keeps the one inline
 * `rotate` write and its teardown ledger.
 */

/**
 * The `angle` default, meaning *the author wrote no `angle:` at all*.
 *
 * It has to be a sentinel rather than a real angle because nothing downstream can tell the two
 * apart otherwise: `readParams` (`core/js-params.ts`) prefills every declared parameter with its
 * `default` before it looks at what the author wrote, so with a `'0deg'` default
 * `params.text('angle')` reads `'0deg'` identically for a bare `rotate-static` and for an explicit
 * `rotate-static angle:0deg`. Those are different instructions — the second is "flatten this",
 * which must still be honoured — and only the schema default can distinguish them.
 *
 * The empty string is chosen over a word like `none` precisely because it is not a value: `none` is
 * real CSS for the `rotate` property and would invite the reading "write `rotate: none`", which is
 * the clobber this exists to prevent. Nothing validates a default (`validate` is only ever called
 * on authored text) and nothing reads it from a stylesheet (`resolveParams` emits authored
 * parameters only, never defaults), so an unvalidatable sentinel is safe in both directions.
 *
 * It doubles as the fallback for a *rejected* angle: `reject` in `core/params.ts` returns
 * `spec.default`, so `angle:banana` now warns and leaves the element alone instead of warning and
 * flattening it.
 */
export const ANGLE_UNSET = ''

export const ROTATE_STATIC_PARAMETERS: ParameterSchema = {
  /**
   * Same `type: 'angle'` as `rotate-in`'s own `angle:` (`core.ts`), deliberately — an author who
   * already knows `rotate-in angle:180deg` reaches for the identical spelling here, and both go
   * through the one `angle` grammar in `core/params.ts` (`45`, `45d`, and `45deg` all mean the
   * same thing; `rad`/`grad`/`turn` are accepted too).
   *
   * `cssProperty` is declared for schema-shape consistency — `ParamSpec.cssProperty` is a required
   * field — even though no stylesheet ever reads `--kui-static-angle`. `prepareRotateStatic` below
   * reads the validated value straight off `params.text()` and writes it through `ctx.style.set()`,
   * the same indirection `background-media`'s `src`/`focus`/`overlay` already use for a value that
   * is consumed entirely in JavaScript and never substituted into a `var()`.
   *
   * Defaults to *nothing written* rather than some small nonzero nudge (`rotate-in`'s `-8deg`,
   * `orbit`'s `360deg`): those defaults exist because the *bare* name is meant to look like
   * something on its own (an entrance nudge, a full spin). A bare `rotate-static` with no authored
   * angle has no canonical look to default to — any nonzero value would be an arbitrary visual
   * surprise for an author who typed the name to see what it does — so the honest default is a
   * no-op until `angle:` is written.
   *
   * This slot previously read `default: '0deg'` and called that "a documented no-op", which it was
   * not: `prepareRotateStatic` wrote it unconditionally, so `<div class="tilted"
   * data-kui="rotate-static">` on a stylesheet rule of `rotate: 12deg` visibly *un*-rotated the
   * moment the library started. An inline `rotate: 0deg` is not the element's rest state; it is an
   * override of it. See {@link ANGLE_UNSET} for why the fix is a sentinel and not a comparison.
   */
  angle: { type: 'angle', default: ANGLE_UNSET, cssProperty: '--kui-static-angle' },
}

export const ROTATE_STATIC_DESCRIPTOR: PrimitiveDescriptor = {
  id: 'rotate-static',
  channels: ['rotate'],
  parameters: ROTATE_STATIC_PARAMETERS,
  // An abstention: the primitive never reads `Timeline`, so it does not narrow a neighbour's.
  timelines: ['time', 'view', 'scroll', 'pin'],
  activations: ['load', 'enter', 'manual'],
  // Not `'disable'`, which would silence every composed neighbour on the host.
  reducedMotion: 'shorten',
  // Only the individual `rotate` property: compositor-only.
  perfClass: 'compositor',
}

export const ROTATE_STATIC_PRESET: PresetDescriptor = { name: 'rotate-static', primitive: 'rotate-static' }
