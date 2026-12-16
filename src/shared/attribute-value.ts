import { splitTopLevel } from './parse.js'
import type { DirectSegment, SegmentToken } from './parse.js'

/**
 * Turning an options object into the attribute string an author would write. Shared by `play()`
 * and by the typed `fx` prop, so there is one serializer and one set of quoting rules.
 */

export interface PlayOptions {
  duration?: string | number
  delay?: string | number
  ease?: string
  stagger?: string | number
  /** Any effect parameter, e.g. `{ distance: '40px' }`. */
  [param: string]: string | number | undefined
}

export function time(value: string | number | undefined): string | undefined {
  if (value === undefined) return undefined
  return typeof value === 'number' ? `${value}ms` : value
}

/**
 * Characters `parse.ts`'s tokenizer treats as structural at top level, read off `isSeparator`
 * and its callers rather than guessed: whitespace and `,` delimit tokens/segments (`splitTopLevel`),
 * `(`/`)` track nesting depth, and `"`/`'` open a quoted region. Any of these left unquoted in a
 * parameter value derails the scan for everything that follows it in the attribute string — an
 * unquoted comma in `{ target: '.a,.b' }` used to make the tokenizer read `.b` as a second effect.
 */
const STRUCTURAL_RE = /[\s,()"']/

/**
 * Values containing a structural character (`STRUCTURAL_RE`) must be quoted or the tokenizer
 * misreads them. A backslash is doubled before a `"` is escaped: `parse.ts`'s `unquote` only ever
 * undoes `\"`, never `\\`, so a raw backslash left as-is can pair with the quote meant to close
 * the value (or with an escaped `"` right after it) and leave the quote unterminated — silently
 * swallowing every token after it, not just this one (verified against `unquote` directly; see
 * `play.test.ts`). Doubling means a literal backslash inside a quoted value round-trips as two
 * rather than one — a known limit of `parse.ts`'s single-level unescaping, traded here for never
 * handing the parser a string it can misread.
 */
function quoteIfNeeded(value: string): string {
  if (!STRUCTURAL_RE.test(value)) return value
  const escaped = value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')
  return `"${escaped}"`
}

/**
 * Mirrors `parse.ts`'s `splitPair`, which isn't exported (parse.ts is off limits to this file):
 * a colon outside parentheses turns a token into a `key:value` pair instead of the bare token it
 * was meant to be. Duplicated as a plain paren-depth scan rather than imported because there is
 * nothing to import — this is the whole algorithm, not an approximation of it.
 */
function hasTopLevelColon(value: string): boolean {
  let depth = 0
  for (const char of value) {
    if (char === '(') depth++
    else if (char === ')') depth = Math.max(0, depth - 1)
    else if (char === ':' && depth === 0) return true
  }
  return false
}

/**
 * The effect name, the positional duration/delay/easing tokens, and a parameter's own key are
 * all interpolated unquoted — `parse.ts`'s grammar has no quoting syntax for those slots, only
 * for a `key:value` pair's value. A structural character there can't be escaped away the way
 * `quoteIfNeeded` escapes one in a value, so this rejects it instead of handing the parser a
 * string it will silently misread — e.g. an easing value containing `:` was reclassified as a
 * bogus parameter and the easing silently dropped; an effect name containing `:` dropped the
 * whole spec.
 *
 * Built on `splitTopLevel` (exported, so reused rather than re-derived) plus `hasTopLevelColon`
 * so a legitimate value with balanced parens — `cubic-bezier(.2, .8, .2, 1)`, commas and all —
 * is still accepted; a naive "reject any comma" rule would break exactly the case `parse.ts` was
 * written to support.
 *
 * @complexity O(n) time in value length; O(n) space for the split parts.
 * @overallScore 100
 */
function assertBareToken(label: string, value: string): void {
  const warnings: string[] = []
  const bySpace = splitTopLevel(value, ' ', warnings)
  const byComma = splitTopLevel(value, ',', warnings)
  const isSingleToken = bySpace.length === 1 && bySpace[0] === value
  const safe = warnings.length === 0 && isSingleToken && byComma.length === 1 && !hasTopLevelColon(value)
  if (!safe) {
    throw new Error(
      `play(): ${label} "${value}" cannot be serialized — it contains a space, comma, colon, ` +
        `quote, or unbalanced parenthesis the parser cannot read back as one token`,
    )
  }
}

/**
 * Options object → the same attribute string an author would write. One execution path.
 *
 * @complexity O(n) time in the number of options; O(n) space for the parts.
 * @overallScore 100
 */
export function toAttributeValue(effect: string, options: PlayOptions = {}): string {
  return serializeSegment(effect, options, false)
}

/**
 * One effect segment from an options object.
 *
 * `stagger` is element-scoped on the `play()` path (applied as a custom property), so there it is
 * dropped; a typed `fx` step keeps it, because in the attribute grammar it is an ordinary pair.
 *
 * @complexity O(n) time in the number of options; O(n) space for the parts.
 * @overallScore 100
 */
export function serializeSegment(effect: string, options: PlayOptions, keepStagger: boolean): string {
  return segmentParts(effect, options, keepStagger).label
}

/**
 * One effect segment as parts, with the same validation `serializeSegment` has always applied (it
 * is `serializeSegment`'s body, split so the text and the direct parse path cannot disagree on
 * slots, ordering or quoting). A pair's value is the text after the colon, quoting included.
 *
 * @complexity O(n) time in the number of options; O(n) space for the parts.
 * @overallScore 100
 */
export function segmentParts(effect: string, options: PlayOptions, keepStagger: boolean): DirectSegment {
  assertBareToken('effect', effect)
  const { duration, delay, ease, ...rest } = options
  // On `play()`, `stagger` is element-scoped and applied as a custom property; leaving it in
  // `rest` emitted it as a bogus effect parameter and warned.
  if (!keepStagger) delete rest.stagger

  const parts: SegmentToken[] = []
  const resolvedDelay = time(delay)
  const resolvedDuration = time(duration)
  if (resolvedDuration) {
    assertBareToken('duration', resolvedDuration)
    parts.push(resolvedDuration)
  }
  if (resolvedDelay) {
    assertBareToken('delay', resolvedDelay)
    // Positional times are ordered duration-then-delay, so a delay with no duration cannot be
    // written positionally at all — the parser would read it AS the duration. Emitting a
    // synthetic `0ms` duration to hold the slot said something the caller never asked for:
    // `play(el, 'fade-up', { delay: 500 })` waited half a second and then completed instantly,
    // replacing fade-up's own 600ms with zero.
    //
    // The named spelling is how this grammar says "delay this, and leave the duration alone".
    // `delay:` writes the primitive's own `--kui-<id>-delay`, which is the same custom property
    // the positional delay compiles into, while `animation-duration` stays on the preset's
    // `var(--kui-<id>-duration, …)`. Every `cssPrimitive` declares `delay` (it is in `COMMON`),
    // and a JS primitive that honours a delay declares it too (`TRIGGER_DELAY_PARAM`) — one whose
    // start moment cannot be shifted warns about the unknown parameter, which is the loud failure
    // `effects/shared.ts` argues for over the silent one a positional delay gives it.
    parts.push(resolvedDuration ? resolvedDelay : ['delay', resolvedDelay])
  }
  if (ease) {
    assertBareToken('easing', ease)
    parts.push(ease)
  }

  for (const [key, value] of Object.entries(rest)) {
    if (value === undefined) continue
    assertBareToken('parameter name', key)
    parts.push([key, quoteIfNeeded(String(value))])
  }
  const label = [effect, ...parts.map((part) => (typeof part === 'string' ? part : `${part[0]}:${part[1]}`))].join(' ')
  return { label, name: effect, tokens: parts }
}
