import { CHANNEL, SUBTREE_CHANNEL } from '../../core/types.js'
import type { EffectParams, ParameterSchema, Preset, Primitive } from '../../core/types.js'
import type { PrepareContext } from '../../core/effect-context.js'
import type { Registry } from '../../core/registry.js'
import { deferPrepare } from '../../core/instances.js'
import type { ContinuousSetup, SetupResult, TimedSetup } from '../../core/instances.js'
import { timeScaleOf } from '../../core/time-scale.js'
import { waapiEasingValue } from '../../core/easing.js'
import { effectDurationMs } from '../../core/js-params.js'
import { parentStaggerDelayMs } from '../../core/stagger.js'
import { cssPrimitive, TRIGGER_DELAY_PARAM } from './shared.js'
import { effectDelayMs, effectEasing, strokeGeometry } from '../shared.js'
import { hasInteractiveDescendant } from './text-shared.js'
import {
  formatCount,
  groupDigits,
  installCountLayers,
  odometerTokens,
  paddedDigits,
  resolveEasing,
  tweenValue,
} from './numbers-shared.js'
import type { CountFormat, CountFormatOptions, CountLayers } from './numbers-shared.js'
import { prepareNumberTokens } from './number-tokens.js'

/**
 * Numbers and data-viz effects (catalog section F).
 *
 * Six names tween a value over time and need JavaScript (`count`, `count-odometer`); the other
 * seven are draw-in reveals expressible as a single CSS keyframe, the same `stroke-dashoffset` and
 * `scale` techniques `scroll-progress-ring`/`scroll-progress-bar` already use. Every counter is
 * built on the same accessible two-layer pattern as `split-text`: an `aria-hidden` display that
 * ticks every frame, and a visually-hidden twin that is written exactly once, on completion, so
 * assistive tech is told the final value and is never spammed mid-count.
 *
 * Phase (see `EffectPhase`, `core/channels.ts`): **all thirteen presets in this file are
 * deliberately left unphased.** Neither group is a blanket call — each was checked against its own
 * mechanism, and both land the same way for different reasons:
 *
 * - **The six counters** (`count-up`/`count-down`/`count-currency`/`count-percent`/
 *   `count-compact`/`odometer-roll`) tick a value once and then simply *stop* — `tweenNumber`'s
 *   `finish`/last `tick` calls `onTick` a final time and the interval is cleared; nothing "yields"
 *   the `content` channel afterward the way a released CSS channel would. The final digits are the
 *   whole point and must not revert to whatever the cascade would otherwise show — there is no
 *   cascade fallback for text content at all, unlike `opacity`/`translate`, so `entrance`'s "hands
 *   the channel back" story does not apply even loosely. It is not `state` either: nothing
 *   re-derives the count from an ongoing condition the way `strength-meter` re-derives its level
 *   from live input — a counter runs once and holds its own JS-computed answer, full stop. Not
 *   `idle` (bounded, and `repeat:infinite` is handled generically by `compile.ts`'s `phaseOf`
 *   before a preset's own declaration is even consulted). Not `exit` (nothing departs). Leaving
 *   these unphased is not a gap papered over: `catalog/text.ts`'s `word-cycler` claims the same
 *   `content` channel, and two JS effects racing to own one element's text content is a genuine
 *   collision that should keep refusing, not a false positive this axis exists to rescue.
 * - **The seven meters** (`progress-ring`, `gauge-sweep`, `donut-sweep`, `sparkline-draw`,
 *   `progress-bar`, `progress-segments`, `star-rating-fill`) look like `entrance`s — a single CSS
 *   keyframe drawing once on activation — and are exactly the shape `EffectPhase`'s own doc warns
 *   about: every one of their keyframe blocks (`numbers.css`) closes with an explicit `to`
 *   (`stroke-dashoffset: 0`, `scale: 1 1`, `opacity: 1`, a `clip-path` at `--kui-fill`) rather than
 *   from-only, so `animation-fill-mode: both` pins the drawn/filled value for good — which is the
 *   entire point of a persistent gauge, not an oversight. Declaring `entrance` here would be the
 *   silent-clobber failure mode the phase axis exists to prevent, and `test
 *   /composition-phase.test.ts` asserts catalog-wide that no `phase: 'entrance'` preset closes its
 *   block — the same reasoning that keeps `progress-bar` (`cloak: true`) out of the entrance list
 *   today. `progress-bar` in particular is one of the test's own named `cloak: true` exceptions;
 *   leaving it alongside its six siblings here is applying the existing rule, not inventing one.
 *   None of the seven is `state` (nothing is CSS-condition-driven; they draw once on whatever
 *   activation the author names) or `exit` (nothing departs).
 */

// --- JS-tier: count, count-odometer ---

const COUNT_STEP_MS = 16
/** Floor applied to a tween's duration under reduced motion — near-instant, never truly 0ms. */
const REDUCED_MOTION_DURATION_MS = 1

const countParams: ParameterSchema = {
  duration: { type: 'time', default: '1600ms', cssProperty: '--kui-duration' },
  ...TRIGGER_DELAY_PARAM,
  from: { type: 'number', default: '0', cssProperty: '--kui-from' },
  to: { type: 'number', default: '100', cssProperty: '--kui-to' },
  decimals: {
    type: 'number',
    default: '0',
    cssProperty: '--kui-decimals',
    integer: true,
    minimum: 0,
    maximum: 6,
  },
  format: {
    type: 'keyword',
    default: 'number',
    cssProperty: '--kui-format',
    keywords: ['number', 'currency', 'percent', 'compact'],
  },
  currency: { type: 'text', default: 'USD', cssProperty: '--kui-currency' },
}

const odometerParams: ParameterSchema = {
  attribute: { type: 'text', default: '', cssProperty: '--kui-odometer-attribute' },
  duration: { type: 'time', default: '1600ms', cssProperty: '--kui-duration' },
  ...TRIGGER_DELAY_PARAM,
  from: { type: 'number', default: '0', cssProperty: '--kui-from' },
  to: { type: 'number', default: '100', cssProperty: '--kui-to' },
}

function countPrimitive(id: string, parameters: ParameterSchema, prepare: Primitive['prepare']): Primitive {
  return {
    id,
    renderer: 'javascript',
    // The subtree too: both counters rebuild the host's children (the number, or the odometer's
    // digit columns), so a deck or a widget beside one would lose what it put there.
    channels: ['content', SUBTREE_CHANNEL],
    parameters,
    supportedTimelines: ['time'],
    supportedActivations: ['load', 'enter', 'hover', 'focus', 'click', 'manual'],
    defaultActivation: 'enter',
    perfClass: 'dom-transform',
    // Not 'disable': the animator would then skip activation entirely under reduced motion,
    // leaving the counter permanently blank. `prepareTween` reads `ctx.reducedMotion` itself and
    // collapses the ramp to one effectively-instant tick instead, so the final value still lands.
    reducedMotion: 'shorten',
    prepare,
  }
}

/**
 * Read the reduced-motion-aware duration for a tween.
 *
 * @complexity O(1) time and space.
 * @overallScore 100
 */
function tweenDurationMs(params: EffectParams, ctx: PrepareContext): number {
  return ctx.reducedMotion ? REDUCED_MOTION_DURATION_MS : Math.max(0, effectDurationMs(params, 1600))
}

export interface NumberTween {
  from: number
  to: number
  durationMs: number
  /** Time before the ramp starts. Author `delay`, same as every other timed JS primitive. */
  delayMs: number
  staggerDelayMs?: () => number
  /** Author `easing`, already resolved to a JS evaluator — `resolveEasing`'s fallback if none. */
  easing: (t: number) => number
  onTick: (value: number, done: boolean) => void
}

/**
 * Resolve the timing `tweenNumber` needs from an effect's validated params: duration (already
 * reduced-motion aware), the authored delay, the staged cascade offset, and positional easing.
 *
 * @complexity O(1) time and space beyond `resolveEasing`'s own bounded solve.
 * @overallScore 100
 */
function tweenTimingFor(
  el: Element,
  params: EffectParams,
  ctx: PrepareContext,
): Pick<NumberTween, 'durationMs' | 'delayMs' | 'staggerDelayMs' | 'easing'> {
  return {
    durationMs: tweenDurationMs(params, ctx),
    delayMs: Math.max(0, effectDelayMs(params)),
    staggerDelayMs: () => parentStaggerDelayMs(ctx.targetHost ?? el, ctx.win),
    easing: resolveEasing(params.timing.easing, ctx.warn),
  }
}

/**
 * Drive a numeric ramp from `from` to `to` on a fixed-step timer, easing each step and calling
 * back with the eased value and whether this is the final step.
 *
 * A fixed-step `setInterval` rather than a `requestAnimationFrame` loop, matching every other
 * timed JS primitive in this catalog (`typewriter`, `scramble-text`) — one timing mechanism, one
 * thing to reason about for reduced-motion and test-environment substitution. The leading
 * `setTimeout` before the interval starts is the same delay-then-tick shape `createStepRunner`
 * uses for the text-tier primitives, so an authored `delay:` means the same thing everywhere.
 *
 * Reports its own completion: a counter is one-shot with a knowable end, so resolving `finished`
 * at activation the way a continuous effect does would stamp `data-kui-state="finished"` while the
 * digits were still climbing, and resolve `play()` on a count that had barely started.
 *
 * @param ctx - Owning effect context; only `win` is read, for its timers.
 * @param tween - Start/end values, timing, and the per-tick callback.
 * @complexity O(1) work per tick; total ticks bounded by `durationMs / COUNT_STEP_MS`.
 * @overallScore 100
 */
function tweenNumber(ctx: PrepareContext, tween: NumberTween): TimedSetup {
  const { from, to, durationMs, delayMs, easing, onTick } = tween
  let elapsed = 0
  let handle: number | undefined
  // A `Promise` executor runs synchronously, so `settle` is always assigned before `tick` or
  // `finish` (the only callers, both later closures) can ever run — no placeholder needed.
  let settle!: () => void
  const finished = new Promise<void>((resolve) => {
    settle = resolve
  })

  const stop = (): void => {
    ctx.win.clearTimeout(start)
    if (handle !== undefined) ctx.win.clearInterval(handle)
  }
  const tick = (): void => {
    elapsed += COUNT_STEP_MS
    const ratio = durationMs <= 0 ? 1 : Math.min(elapsed / durationMs, 1)
    const done = ratio >= 1
    onTick(tweenValue(easing(ratio), from, to), done)
    if (done) {
      stop()
      settle()
    }
  }
  const begin = (): void => { handle = ctx.win.setInterval(tick, COUNT_STEP_MS) }
  const startAfterStagger = (baseDelay: number): void => {
    const delay = baseDelay + (tween.staggerDelayMs?.() ?? 0)
    if (delay > 0) start = ctx.win.setTimeout(begin, delay)
    else begin()
  }
  // Load can run before ranks are staged. Direct counts can read the rank in their delay timer.
  let start = ctx.targetHost
    ? ctx.win.setTimeout(() => startAfterStagger(delayMs), 0)
    : ctx.win.setTimeout(() => startAfterStagger(0), delayMs)

  return {
    cleanup: stop,
    finished,
    finish: () => {
      stop()
      onTick(to, true)
      settle()
    },
  }
}

/**
 * Install a counter's two-layer DOM, run `populate` to fill it in and build its tween, and
 * guarantee the author's original children come back if `populate` throws instead of leaving the
 * two (now permanently empty) layers stranded in the DOM.
 *
 * `deferredInstance` (instances.ts) only assigns its `running` setup once a JS primitive's whole
 * setup function returns *normally* — a throw partway through leaves nothing registered, so
 * whatever `destroy()` would have called to undo `installCountLayers` is lost with it. This is the
 * one place both `count` and `count-odometer` install those layers, so the restore-on-throw lives
 * here once rather than being a second thing each `prepare*` has to remember.
 *
 * This does not replace validating early where that is possible (see `prepareCount`, which builds
 * — and thereby validates — its `Intl.NumberFormat` options before calling this at all, so the
 * common bad-parameter case never reaches here needing a restore). It is the backstop for whatever
 * still slips through: today nothing in `populate` throws besides that formatter, but the whole
 * point of catching here instead of trusting each caller is that this guarantee does not depend on
 * that staying true.
 *
 * @param el - Element being taken over.
 * @param doc - Document to create nodes in.
 * @param populate - Builds the ticking display and tween from the installed layers, returning the
 *   effect's own teardown *without* `layers.restore()` — this adds it to whichever path runs.
 * @complexity O(1) beyond `populate`'s own cost.
 * @overallScore 100
 */
function withCountLayers(
  el: Element,
  doc: Document,
  populate: (layers: CountLayers) => TimedSetup | ContinuousSetup,
): TimedSetup | ContinuousSetup {
  const layers = installCountLayers(el, doc)
  try {
    const setup = populate(layers)
    return {
      ...setup,
      cleanup: () => {
        setup.cleanup()
        layers.restore()
      },
    }
  } catch (err) {
    layers.restore()
    throw err
  }
}

/**
 * Warn when the element's authored text doesn't carry the number this counter is about to settle
 * on. A no-JS crawler, and a visitor in the instant before JS runs, only ever sees the authored
 * text — if that text names a different number, or none at all, the fallback reading and the
 * animated one permanently disagree and nothing else catches it (the repo's own
 * docs/getting-started.md used to author `to:237">0<`, which is exactly this bug).
 *
 * Compared digit-only (`replace(/\D/g, '')`), not exact-string equal: `formattedTo` carries
 * currency symbols, a `%` sign, and locale group/decimal punctuation an author's own plain-number
 * markup never needs to reproduce — `<span data-kui="count-currency to:4820">$4,820</span>` is a
 * match, `<span ...>4820</span>` is too. This only warns; it deliberately never reads `to` back
 * out of the authored text (see Task 6's decision in the SEO audit plan) — that would make a
 * preset's meaning depend on markup the compiler never validated.
 *
 * @param el - Host element, read before `installCountLayers`/`withCountLayers` overwrites it.
 * @param name - Preset family name for the warning ("count" or "count-odometer").
 * @param formattedTo - The value the counter will display/announce once it settles.
 * @complexity O(n) time in authored text length; O(1) space.
 * @overallScore 100
 */
function warnOnNumberMismatch(
  el: Element,
  name: string,
  formattedTo: string,
  ctx: PrepareContext,
): void {
  // Always a string, never null: `Node.textContent` can be null for a document or doctype node,
  // but `el` here is always an `Element`, whose own `textContent` is spec'd to always return one
  // (`''` for an empty element), never `null`.
  const authoredText = el.textContent!
  const authoredDigits = authoredText.replace(/\D/g, '')
  const toDigits = formattedTo.replace(/\D/g, '')
  if (authoredDigits === toDigits) return
  ctx.warn(
    `${name}: authored text "${authoredText}" doesn't match the value it will count to ` +
      `(${formattedTo}) — author the final value as the element's text so crawlers and no-JS ` +
      `readers see it`,
  )
}

/**
 * Tick a formatted number from `from` to `to`, powering `count-up`, `count-down`,
 * `count-currency`, `count-percent`, and `count-compact` — one primitive, four presets that only
 * differ in default parameters, the same "48 names from 4 primitives" shape as the entrance matrix.
 *
 * @complexity O(1) work per tick; O(1) space beyond the two accessible layers.
 * @overallScore 100
 */
function prepareCount(el: Element, params: EffectParams, ctx: PrepareContext): SetupResult {
  if (hasInteractiveDescendant(el)) {
    ctx.warn(
      'count would remove the link or control inside this element — apply it to a leaf element instead',
    )
    return () => {}
  }
  const doc = el.ownerDocument
  const from = params.num('from', 0)
  const to = params.num('to', 100)
  const decimals = Math.max(0, Math.round(params.num('decimals', 0)))
  const format = params.text('format', 'number') as CountFormat
  const currency = params.text('currency', 'USD')
  const options: CountFormatOptions = { format, decimals, currency }

  // `formatCount` constructs an `Intl.NumberFormat`, which throws synchronously on a malformed
  // `currency` (`currency:US` is not ISO 4217 — `USD`, `US`'s actual currency code, is three
  // letters). Doing that construction here, before `installCountLayers` has touched the DOM at
  // all, means a bad parameter is rejected while the author's children are still their own —
  // there is nothing to restore, because nothing has been taken yet.
  const fromText = formatCount(from, options)
  const toText = formatCount(to, options)
  // Read before `withCountLayers` below wipes `el`'s children — the authored text is only ever
  // `el.textContent` up to that point.
  warnOnNumberMismatch(el, 'count', toText, ctx)

  return withCountLayers(el, doc, (layers) => {
    layers.decorative.textContent = fromText
    // The SR twin is written once, here, with the value the tween will settle on — never mid-
    // tick. The number is content, not a status update (see `CountLayers.srOnly`'s doc comment).
    layers.srOnly.textContent = toText

    const tween = tweenNumber(ctx, {
      from,
      to,
      ...tweenTimingFor(el, params, ctx),
      onTick: (value) => {
        layers.decorative.textContent = formatCount(value, options)
      },
    })

    return { cleanup: tween.cleanup, finished: tween.finished, finish: tween.finish }
  })
}

/**
 * Build the digit-column DOM once: one `.kui-odometer-col` per digit position, each containing a
 * ten-row strip translated into view by `--kui-o`, plus a plain text node for each separator.
 *
 * @returns The strip elements to update, one per digit position, in left-to-right order.
 * @complexity O(w) time and space in digit-string width.
 * @overallScore 100
 */
function buildOdometerColumns(container: Element, doc: Document, grouped: string): HTMLElement[] {
  const strips: HTMLElement[] = []
  for (const token of odometerTokens(grouped)) {
    if (!token.digit) {
      container.append(doc.createTextNode(token.char))
      continue
    }
    const column = doc.createElement('span')
    column.className = 'kui-odometer-col'
    const strip = doc.createElement('span')
    strip.className = 'kui-odometer-strip'
    for (let digit = 0; digit <= 9; digit++) {
      const row = doc.createElement('span')
      row.textContent = String(digit)
      strip.append(row)
    }
    strip.style.setProperty('--kui-o', token.char)
    column.append(strip)
    container.append(column)
    strips.push(strip)
  }
  return strips
}

/** Move each column's strip to the digit at its position in `grouped`, skipping separators. */
function updateOdometerColumns(strips: HTMLElement[], grouped: string): void {
  let index = 0
  for (const token of odometerTokens(grouped)) {
    if (!token.digit) continue
    strips[index]?.style.setProperty('--kui-o', token.char)
    index++
  }
}

/** Read a safe rounded integer; malformed live input retains the last value. */
function liveValue(el: Element, attribute: string, fallback: number, warn: PrepareContext['warn']): number {
  const raw = el.getAttribute(attribute)
  const value = Math.round(Number(raw))
  if (raw !== null && raw.trim() && Number.isSafeInteger(value)) return value
  warn(`odometer-roll attribute "${attribute}" needs a safe number; keeping ${fallback}`)
  return fallback
}

/** Normalize a displayed strip offset into the middle of three repeated digit cycles. */
function displayedDigit(strip: HTMLElement, ctx: PrepareContext): number {
  const computed = ctx.win.getComputedStyle(strip)
  const offset = -Number.parseFloat(computed.translate.split(' ').at(-1)!) / Number.parseFloat(computed.fontSize)
  const current = Number.isFinite(offset) ? offset : Number(strip.style.getPropertyValue('--kui-o'))
  return 10 + ((current % 10) + 10) % 10
}

/** Attribute-driven rolls; O(d) DOM work and reads per change, no per-frame JS. */
function prepareLiveOdometer(
  el: Element,
  params: EffectParams,
  ctx: PrepareContext,
  layers: CountLayers,
): ContinuousSetup {
  const { decorative, srOnly } = layers
  decorative.classList.add('kui-odometer-live')
  const attribute = params.text('attribute')
  const timing = { duration: effectDurationMs(params, 1600), delay: effectDelayMs(params),
    easing: waapiEasingValue(effectEasing(params, 'ease-out'), el, ctx.warn), fill: 'backwards' as const }
  let value: number | undefined
  let strips: HTMLElement[] = []
  let runs: Animation[] = []
  const cancel = (): void => {
    for (const run of runs) run.cancel()
    runs = []
  }
  const play = (node: HTMLElement, frames: Keyframe[]): void => {
    if (ctx.reducedMotion || typeof node.animate !== 'function') return
    const run = node.animate(frames, timing)
    run.playbackRate = timeScaleOf(el)
    runs.push(run)
  }
  const update = (): void => {
    const next = liveValue(el, attribute, value ?? 0, ctx.warn)
    if (next === value) return
    const direction = value === undefined ? 0 : Math.sign(next - value)
    const fromWidth = decorative.getBoundingClientRect().width
    const starts = strips.map((strip) => displayedDigit(strip, ctx)).reverse()
    cancel()
    decorative.replaceChildren()
    const grouped = `${next < 0 ? '-' : ''}${groupDigits(String(Math.abs(next)))}`
    srOnly.textContent = grouped
    strips = buildOdometerColumns(decorative, el.ownerDocument, grouped)
    for (const [index, strip] of strips.entries()) {
      const rows = Array.from(strip.children)
      strip.append(...rows.map((row) => row.cloneNode(true)), ...rows.map((row) => row.cloneNode(true)))
      const digit = Number(strip.style.getPropertyValue('--kui-o'))
      strip.style.setProperty('--kui-o', String(10 + digit))
      if (!direction) continue
      const from = starts[strips.length - index - 1] ?? 10
      const delta = direction > 0 ? ((digit - from) % 10 + 10) % 10 : -((from - digit) % 10 + 10) % 10
      play(strip, [{ translate: `0 ${-from}em` }, { translate: `0 ${-(from + delta)}em` }])
    }
    if (direction) play(decorative, [{ width: `${fromWidth}px` }, { width: `${decorative.getBoundingClientRect().width}px` }])
    value = next
  }
  update()
  if (typeof MutationObserver === 'undefined') return { continuous: true, cleanup: cancel }
  const observer = new MutationObserver(update)
  observer.observe(el, { attributes: true, attributeFilter: [attribute] })
  return { continuous: true, cleanup: () => { observer.disconnect(); cancel() } }
}

/**
 * Roll a fixed-width digit odometer from `from` to `to`. Digit count is fixed at install time from
 * whichever of `from`/`to` is wider, so the column layout never reflows mid-count — only the
 * digits inside each column change, each via its own CSS transition on `--kui-o`.
 *
 * @complexity O(w) time and space in digit-string width, both to build and per tick.
 * @overallScore 100
 */
function prepareOdometer(el: Element, params: EffectParams, ctx: PrepareContext): SetupResult {
  if (hasInteractiveDescendant(el)) {
    ctx.warn(
      'count-odometer would remove the link or control inside this element — apply it to a leaf element instead',
    )
    return () => {}
  }
  const doc = el.ownerDocument
  if (params.text('attribute')) return withCountLayers(el, doc, (layers) =>
    prepareLiveOdometer(el, params, ctx, layers))
  const from = Math.max(0, params.num('from', 0))
  const to = Math.max(0, params.num('to', 100))
  const width = Math.max(String(Math.round(from)).length, String(Math.round(to)).length)
  const fromGrouped = groupDigits(paddedDigits(from, width))
  // Not zero-padded, unlike the decorative columns: the column layout needs a fixed digit width so
  // it never reflows mid-count, but an SR announcement of "125" reading "005" would be wrong — the
  // padding is a display detail of the rolling strips, not part of the number.
  const toGrouped = groupDigits(String(Math.round(to)))
  // Read before `withCountLayers` below wipes `el`'s children — the authored text is only ever
  // `el.textContent` up to that point.
  warnOnNumberMismatch(el, 'count-odometer', toGrouped, ctx)

  // Nothing between `installCountLayers` and the return below throws today — `groupDigits` and
  // `paddedDigits` are pure string ops on numbers `Math.max(0, ...)` already made finite and
  // non-negative. Going through `withCountLayers` anyway, rather than only `prepareCount`, is what
  // keeps that true by construction instead of by nobody having broken it yet.
  return withCountLayers(el, doc, (layers) => {
    layers.srOnly.textContent = toGrouped
    const strips = buildOdometerColumns(layers.decorative, doc, fromGrouped)

    const tween = tweenNumber(ctx, {
      from,
      to,
      ...tweenTimingFor(el, params, ctx),
      onTick: (value) => {
        updateOdometerColumns(strips, groupDigits(paddedDigits(value, width)))
      },
    })

    return { cleanup: tween.cleanup, finished: tween.finished, finish: tween.finish }
  })
}

export const COUNT_PRIMITIVES: Primitive[] = [
  { ...countPrimitive('count', countParams, deferPrepare(prepareCount)), repeatable: true },
  { ...countPrimitive('count-odometer', odometerParams, deferPrepare(prepareOdometer)), perfClass: 'layout', repeatable: true },
  { ...countPrimitive('number-tokens', {
    attribute: { type: 'text', default: 'data-value', cssProperty: '--kui-number-attribute' },
    duration: { type: 'time', default: '400ms', cssProperty: '--kui-duration' },
    ...TRIGGER_DELAY_PARAM,
    ease: { type: 'easing', default: 'ease-out', cssProperty: '--kui-ease' },
  }, deferPrepare(prepareNumberTokens)), defaultActivation: 'load', perfClass: 'layout' },
]

export const COUNT_PRESETS: Preset[] = [
  { name: 'number-formatting', primitive: 'number-tokens' },
  { name: 'count-up', primitive: 'count', params: { from: '0', to: '100' }, cloak: true },
  { name: 'count-down', primitive: 'count', params: { from: '100', to: '0' }, cloak: true },
  {
    name: 'count-currency',
    primitive: 'count',
    params: { from: '0', to: '4820', format: 'currency', currency: 'USD', decimals: '0' },
    cloak: true,
  },
  {
    name: 'count-percent',
    primitive: 'count',
    params: { from: '0', to: '0.82', format: 'percent', decimals: '0' },
    cloak: true,
  },
  {
    name: 'count-compact',
    primitive: 'count',
    params: { from: '0', to: '128400', format: 'compact' },
    cloak: true,
  },
  { name: 'odometer-roll', primitive: 'count-odometer', params: { from: '0', to: '4820' }, cloak: true },
]

// --- CSS-tier: stroke draws, bar scale, segment stagger, star clip ---

export const METER_PRIMITIVES: Primitive[] = [
  { ...cssPrimitive('stroke-sweep', [CHANNEL.stroke]), variantFor: () => strokeGeometry },
  // `from` gives `progress-bar` a real knob on its start scale — it had none before. `--kui-bar-from`
  // is also what the `[data-kui-fx~='progress-bar'][data-kui-state='ready']` gate in numbers.css
  // neutralizes; see that rule's comment for the on:enter fix this parameter doubles as.
  // `transform-origin: left center` pins the bar's growth edge on the same unconditional rule —
  // undeclared until channel-properties.ts gained an entry for it.
  cssPrimitive('meter-bar', [CHANNEL.scale, 'transform-origin'], {
    parameters: { from: { type: 'number', default: '0', cssProperty: '--kui-bar-from' } },
  }),
  cssPrimitive('meter-segments', [CHANNEL.opacity]),
  cssPrimitive('meter-stars', [CHANNEL.clip]),
]

export const METER_PRESETS: Preset[] = [
  { name: 'progress-ring', primitive: 'stroke-sweep', keyframes: 'kui-progress-ring', cloak: true },
  { name: 'gauge-sweep', primitive: 'stroke-sweep', keyframes: 'kui-gauge-sweep', cloak: true },
  { name: 'donut-sweep', primitive: 'stroke-sweep', keyframes: 'kui-donut-sweep', cloak: true },
  { name: 'sparkline-draw', primitive: 'stroke-sweep', keyframes: 'kui-sparkline-draw', cloak: true },
  // `cloak: true`: `kui-progress-bar`'s `from { scale: 0 1 }` (numbers.css) is a zero-width box
  // while paused, not just an invisible one — so while it waits it occupies no space in layout at
  // all. Not, despite the tidier story, because an observer refuses to fire on it: Chromium was
  // measured resolving a zero-area target's `intersectionRatio` to `1`. See numbers.css's
  // `[data-kui-fx~='progress-bar'][data-kui-state='ready']` rule for the geometry half of the fix;
  // `cloak` keeps the pre-JS and post-JS "waiting" look the same (invisible) either side of it.
  { name: 'progress-bar', primitive: 'meter-bar', keyframes: 'kui-progress-bar', cloak: true },
  { name: 'progress-segments', primitive: 'meter-segments', keyframes: 'kui-progress-segments' },
  { name: 'star-rating-fill', primitive: 'meter-stars', keyframes: 'kui-star-rating-fill', cloak: true },
]

export const NUMBERS_PRIMITIVES: Primitive[] = [...COUNT_PRIMITIVES, ...METER_PRIMITIVES]
export const NUMBERS_PRESETS: Preset[] = [...COUNT_PRESETS, ...METER_PRESETS]

/**
 * Register the numbers and data-viz catalog (section F).
 *
 * A standalone top-level registration, the same shape as `registerGestures`/`registerThreeD`,
 * rather than folded into `registerCatalog` — that keeps this module wireable into
 * `createRegistry()` without touching the shared `catalog/index.ts` aggregator.
 *
 * @param registry - Registry to populate.
 * @returns The same registry, for chaining.
 * @complexity O(n) time in registered primitives and presets.
 * @overallScore 100
 */
export function registerNumbers(registry: Registry): Registry {
  return registry.registerPrimitives(NUMBERS_PRIMITIVES).registerPresets(NUMBERS_PRESETS)
}
