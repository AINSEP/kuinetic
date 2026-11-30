import { ATTR } from '../../core/attrs.js'
import { cssEasingValue } from '../../core/easing.js'
import { isPausedByScope, watchPauseScope } from '../../core/pause-scope.js'
import type { SplitStage } from '../../core/registry.js'
import type { Reporter } from '../../core/reporter.js'
import type {
  Cleanup,
  EffectParams,
  EffectSpec,
  EffectVariant,
  KeywordParamSpec,
  ParameterSchema,
} from '../../core/types.js'
import { captureChildren } from './subtree-capture.js'

/** How `split-text` breaks a string into decorative pieces. */
export type SplitUnit = 'chars' | 'words' | 'lines'

/** Mount the decorative pieces for a `split:` group, not for a text effect. */
export function installTextStage(host: Element, unit: 'chars' | 'words', reporter: Reporter): SplitStage | undefined {
  if (hasInteractiveDescendant(host)) {
    reporter.warn(`split:${unit} cannot animate text with interactive descendants`, host)
    return
  }
  const doc = host.ownerDocument
  const split = installSplitLayers(host, doc, true)
  split.decorative.setAttribute(ATTR.part, 'split')
  split.srOnly.setAttribute(ATTR.part, 'split')
  const cells = appendSpansFor(unit, split.decorative, doc)
  split.decorative.querySelectorAll(`[${ATTR.source}], [${ATTR.define}]`).forEach((clone) => {
    clone.removeAttribute(ATTR.source)
    clone.removeAttribute(ATTR.define)
  })
  if (cells.length === 0) {
    split.restore()
    return
  }
  return { cells, restore: split.restore }
}

const SR_ONLY_CLASS = 'kui-sr-only'
const DECORATIVE_CLASS = 'kui-split-decorative'

/**
 * Selector for the elements a content-mutating text/number effect must never remove from the DOM:
 * a link, a form control, anything focusable or already interactive. Every primitive that takes
 * over an element's text (`installSplitLayers`, `installCountLayers`, `word-cycler`) flattens
 * markup into plain text or a captured-and-replaced subtree, and a link caught inside that is gone
 * from the page for as long as the effect runs — for a one-shot effect that never settles back,
 * permanently. Losing a link costs SEO; losing a focusable control is worse, because it costs a
 * keyboard user access to it.
 */
export const INTERACTIVE_DESCENDANT =
  'a[href], button, input, select, textarea, [tabindex], [contenteditable], details, summary, iframe, audio[controls], video[controls]'

/**
 * Whether `el` contains an interactive descendant a content-mutating effect would otherwise
 * remove or flatten.
 *
 * @param el - Host element the effect is about to take over.
 * @complexity O(n) time in descendant count (native `querySelector`); O(1) space.
 * @overallScore 100
 */
export function hasInteractiveDescendant(el: Element): boolean {
  return el.querySelector(INTERACTIVE_DESCENDANT) !== null
}

export interface SplitLayers {
  /** `aria-hidden` container the caller populates with decorative markup or text. */
  decorative: HTMLElement
  /** The accessible reading copy while the decorative pieces are animating. */
  srOnly: HTMLElement
  /** The element's text at the moment splitting began, trimmed for display. */
  originalText: string
  /**
   * Remove both layers and put the authored children back exactly as they were — element nodes
   * and untrimmed whitespace included, not the trimmed text `originalText` renders.
   */
  restore: Cleanup
}

/**
 * Replace an element's text with an `aria-hidden` decorative layer plus a visually-hidden twin
 * holding the real text, so exactly one reading representation is ever exposed to assistive tech
 * — the decorative layer is free to sit mid-scramble, mid-type, or split into spans without a
 * screen reader ever seeing an incomplete or garbled read of the content.
 *
 * @param el - Element whose text is being taken over. Callers are expected to
 *   have already checked {@link hasInteractiveDescendant} and bailed out if it is true; this
 *   function itself does not guard, so a caller that skips the check still flattens a link.
 * @param doc - Document to create nodes in, rather than the ambient global, so callers can point
 *   this at a test document.
 * @returns The decorative layer to populate, the captured text, and a cleanup.
 * @param preserveMarkup - Seed the decorative layer with a trimmed copy of the authored tree
 *   for segmentation. Typing and scrambling instead start with an empty display layer.
 * @complexity O(n) time and space in subtree size when preserving markup.
 * @overallScore 100
 */
export function installSplitLayers(el: Element, doc: Document, preserveMarkup = false): SplitLayers {
  // Trimmed: authored HTML source formatting (indentation, line breaks around the text) lands in
  // `textContent` as literal leading/trailing whitespace, which is insignificant to a reader but
  // was not insignificant to `appendLineSpans` — a leading whitespace text node with no preceding
  // element produced its own empty line bucket, rendered as a stray empty line.
  // `Node.textContent` is only ever `null` for a `Document`/`DocumentType` node per the DOM spec;
  // `el: Element` can never be one, so this is always a string.
  const originalText = el.textContent!.trim()
  const restoreChildren = captureChildren(el)
  const decorative = doc.createElement('span')
  decorative.setAttribute('aria-hidden', 'true')
  decorative.className = DECORATIVE_CLASS
  if (preserveMarkup) copySplitContent(el, decorative, doc)

  const srOnly = doc.createElement('span')
  srOnly.className = SR_ONLY_CLASS
  srOnly.textContent = originalText

  el.textContent = ''
  el.append(decorative, srOnly)

  return {
    decorative,
    srOnly,
    originalText,
    restore: restoreChildren,
  }
}

/** Clone before detaching: originals (including text nodes and listeners) remain untouched. */
function copySplitContent(el: Element, decorative: Element, doc: Document): void {
  // Decide from authored nodes, before segmentation adds its own word/character elements.
  // Plain text needs one inline layer so flex/grid hosts retain inter-word whitespace.
  if (el.childElementCount > 0) decorative.classList.add('kui-split-structured')
  decorative.append(...Array.from(el.childNodes, (node) => node.cloneNode(true)))
  const nodes = textNodes(decorative, doc)
  // Trim only the outer text edges, even when indentation lives inside a wrapper. Internal
  // whitespace and all elements/attributes remain authored; cleanup restores the untrimmed nodes.
  for (const node of nodes) {
    node.data = node.data.trimStart()
    if (node.data) break
  }
  nodes.reverse()
  for (const node of nodes) {
    node.data = node.data.trimEnd()
    if (node.data) break
  }
}

function textNodes(container: Node, doc: Document): Text[] {
  const walker = doc.createTreeWalker(container, 4 /* SHOW_TEXT */)
  const nodes: Text[] = []
  while (walker.nextNode()) nodes.push(walker.currentNode as Text)
  return nodes
}

/**
 * Grapheme clusters, not UTF-16 code units — an emoji, a flag, or a base letter plus combining
 * mark stays one unit instead of being torn across two "characters".
 *
 * @complexity O(n) time in text length; O(n) space for the returned array.
 * @overallScore 100
 */
export function segmentGraphemes(text: string): string[] {
  const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' })
  return Array.from(segmenter.segment(text), (entry) => entry.segment)
}

interface WordToken {
  text: string
  isWord: boolean
}

/**
 * Word-like segments plus the whitespace/punctuation between them, via `Intl.Segmenter` — a naive
 * `split(' ')` mishandles scripts with no spaces and drops multi-space runs.
 *
 * @complexity O(n) time in text length; O(n) space.
 * @overallScore 100
 */
function segmentWords(text: string): WordToken[] {
  const segmenter = new Intl.Segmenter(undefined, { granularity: 'word' })
  return Array.from(segmenter.segment(text), (entry) => ({
    text: entry.segment,
    isWord: entry.isWordLike === true,
  }))
}

/** Index a synthetic child for the `--kui-i` / `--kui-stagger` delay formula declared in text.css. */
function markItem(el: HTMLElement, index: number, extraClass?: string): void {
  el.className = extraClass ? `kui-split-item ${extraClass}` : 'kui-split-item'
  el.style.setProperty('--kui-i', String(index))
}

/**
 * Forward validated timing params onto a synthetic container, so the `--kui-i` × `--kui-stagger`
 * delay formula in text.css can read them by inheritance.
 *
 * A JS-rendered primitive's per-primitive namespaced `cssProperty` (see `registry.ts`) only
 * governs what `resolveParams` writes onto the *authored* element for CSS-tier effects — nothing
 * here reads that. These are plain, self-chosen custom properties on a container this module
 * created and owns outright, populated straight from the validated `EffectParams` reader.
 *
 * Segment timing wins over the same-named parameters: `split-words 2s 1s linear` and
 * `split-words duration:2s delay:1s ease:linear` are two spellings of one intent, and the
 * positional one is the spelling `play()` emits, so it cannot be the one that gets dropped.
 *
 * @complexity O(1) time and space.
 * @overallScore 100
 */
export function applyStaggerVars(el: HTMLElement, params: EffectParams): void {
  const { durationMs, delayMs, easing } = params.timing
  const duration = durationMs === undefined ? params.text('duration', '500ms') : `${durationMs}ms`
  const delay = delayMs === undefined ? params.text('delay', '0ms') : `${delayMs}ms`
  el.style.setProperty('--kui-duration', duration)
  el.style.setProperty('--kui-delay', delay)
  // `cssEasingValue`, because `--kui-ease` is read straight into `animation-timing-function` by
  // `text.css`. `params.text` deliberately skips validation, so nothing else on this path turns
  // `back-out` or `spring(bounce:0.5)` into something a browser accepts.
  el.style.setProperty('--kui-ease', cssEasingValue(easing ?? params.text('ease', 'ease-out')))
  el.style.setProperty('--kui-stagger', params.text('stagger', '30ms'))
}

/**
 * Milliseconds per tick for a stepped effect.
 *
 * A `step:` parameter names one tick; an authored duration names the *whole* effect, so it divides
 * across the ticks the effect needs. That is the only reading that makes `typewriter 2s` mean the
 * same thing as `fade-up 2s` — both take two seconds — rather than two seconds per character.
 *
 * @param params - Reader carrying both the `step` parameter and the segment's timing.
 * @param ticks - How many ticks the effect will take to complete.
 * @param fallback - The primitive's own per-tick default.
 * @complexity O(1) time and space.
 * @overallScore 100
 */
export function stepMsFor(params: EffectParams, ticks: number, fallback: number): number {
  const total = params.timing.durationMs
  if (total === undefined || ticks <= 0) return params.ms('step', fallback)
  // Floored at one millisecond: a zero interval is a busy loop, and browsers clamp it anyway.
  return Math.max(1, total / ticks)
}

/** Deterministic variation stays within .75–3 steps, with pauses after punctuation. */
export function naturalTypeDelay(graphemes: string[], count: number, step: number): number {
  const grapheme = graphemes[count - 1] ?? ''
  if (/[.!?…]/u.test(grapheme)) return Math.max(1, step * 3)
  if (/[,;:]/u.test(grapheme)) return Math.max(1, step * 1.8)
  return Math.max(1, step * (.75 + (count * 7 % 5) * .12))
}

/**
 * Total time before every staggered `.kui-split-item` has finished its reveal keyframe: the last
 * item's `--kui-i * --kui-stagger` delay (text.css), plus its own duration. `prepareSplitText`
 * needs this as a plain number to know when `finished` may resolve — nothing else in this file
 * derives it, so it is expressed here once rather than re-parsed at the call site.
 *
 * @param itemCount - Staggered item count; zero when there was nothing to split, in which case
 *   nothing animates and the effect is already over.
 * @complexity O(1) time and space.
 * @overallScore 100
 */
export function splitRevealFinishMs(params: EffectParams, itemCount: number): number {
  if (itemCount === 0) return 0
  const durationMs = params.timing.durationMs ?? params.ms('duration', 500)
  const delayMs = params.timing.delayMs ?? params.ms('delay', 0)
  const staggerMs = params.ms('stagger', 30)
  return delayMs + (itemCount - 1) * staggerMs + durationMs
}

export interface StepRunOptions {
  /** Host whose pause scope suspends the timer, when supplied. */
  scope?: Element
  /** Milliseconds before the first tick. */
  delayMs: number
  /** Milliseconds between ticks. */
  stepMs: number
  nextDelay?: () => number
  /** One frame of work. Returns `true` when there is nothing left to do. */
  tick(): boolean
}

export interface StepRun {
  /**
   * Resolves once a tick reports it is done, or once `stop()` runs. A looping effect never
   * reports done, so its promise never resolves — which is exactly right, and matches what an
   * infinite CSS animation's `Animation.finished` does.
   */
  finished: Promise<void>
  stop(): void
}

/**
 * Run `tick` on an interval after an optional delay, and report when it is genuinely over.
 *
 * The delay is the whole point of the leading timeout: a JS-rendered effect had no way to honour
 * an authored delay at all, because it never participates in the CSS `animation-delay` that the
 * same attribute already means for every other effect.
 *
 * @param win - Timer source, injected so tests can drive it with fake timers.
 * @param options - Delay, interval, and the work itself.
 * @complexity O(1) time and space beyond the caller's own per-tick work.
 * @overallScore 100
 */
export function createStepRunner(win: Window, options: StepRunOptions): StepRun {
  let settle: (() => void) | undefined
  const finished = new Promise<void>((resolve) => {
    settle = resolve
  })
  let interval: number | undefined
  let timeout: number | undefined
  let remaining = options.delayMs
  let due = 0
  let next = start
  const { scope, stepMs, nextDelay, tick } = options

  function clear(): void {
    win.clearTimeout(timeout)
    if (interval !== undefined) win.clearInterval(interval)
    interval = undefined
  }

  function stop(): void {
    clear()
    unwatch?.()
    settle?.()
  }

  function schedule(): void {
    due = win.performance.now() + remaining
    timeout = win.setTimeout(next, remaining)
  }

  function fixedTick(): void {
    if (tick()) stop()
    else startInterval()
  }

  function startInterval(): void {
    due = win.performance.now() + stepMs
    interval ??= win.setInterval(fixedTick, stepMs)
  }

  function start(): void {
    if (!nextDelay) {
      next = fixedTick
      startInterval()
      return
    }
    next = () => {
      if (tick()) stop()
      else { remaining = nextDelay(); schedule() }
    }
    remaining = nextDelay()
    schedule()
  }

  const unwatch = scope && watchPauseScope(scope, scope.ownerDocument, paused => {
    if (paused) {
      remaining = Math.max(0, due - win.performance.now())
      clear()
    } else schedule()
  })
  if (!scope || !isPausedByScope(scope)) schedule()
  return { finished, stop }
}

/**
 * Split text into one span per grapheme cluster, leaving whitespace graphemes as plain text nodes.
 *
 * A `display: inline-block` span whose only content is a single space renders at zero width — the
 * lone space is both the first and last "character" of that box's own formatting context, so CSS
 * whitespace collapsing trims it away entirely. Every word ran together until this skipped
 * wrapping the space itself, the same way `appendWordSpans` already leaves inter-word whitespace
 * unwrapped.
 *
 * Per the CSS Text line-breaking spec, browsers insert a line-break opportunity between any two
 * adjacent atomic inline-level boxes, even without whitespace between them — so a bare run of
 * `.kui-split-item` spans could wrap mid-word. Each word's char-spans are nested inside a shared
 * `.kui-split-word` wrapper (itself `display: inline-block`) so the only break opportunities left
 * are between words, same as the source text.
 *
 * @complexity O(n) time and space in grapheme count.
 * @overallScore 100
 */
export function appendCharSpans(container: Element, doc: Document, text: string): HTMLElement[] {
  const spans: HTMLElement[] = []
  let index = 0
  let wordWrapper: HTMLElement | null = null
  for (const grapheme of segmentGraphemes(text)) {
    if (grapheme.trim() === '') {
      container.append(doc.createTextNode(grapheme))
      wordWrapper = null
      continue
    }
    if (!wordWrapper) {
      wordWrapper = doc.createElement('span')
      wordWrapper.className = 'kui-split-word'
      container.append(wordWrapper)
    }
    const span = doc.createElement('span')
    markItem(span, index)
    span.textContent = grapheme
    wordWrapper.append(span)
    spans.push(span)
    index++
  }
  return spans
}

interface WordSpanState {
  container: Element
  doc: Document
  spans: HTMLElement[]
  preceding: HTMLElement | null
  leading: string
}

/** Add one indexed animated item, including a punctuation-only run when needed. */
function appendWordItem(state: WordSpanState, value: string): HTMLElement {
  const span = state.doc.createElement('span')
  markItem(span, state.spans.length)
  span.textContent = value
  state.container.append(span)
  state.spans.push(span)
  return span
}

/** Route non-word graphemes to a neighboring word, an item, or bare whitespace. */
function appendNonWordToken(state: WordSpanState, value: string, graphemes: Intl.Segmenter): void {
  for (const { segment } of graphemes.segment(value)) {
    if (segment.trim() === '') {
      if (state.leading) appendWordItem(state, state.leading)
      state.leading = ''
      state.preceding = null
      state.container.append(state.doc.createTextNode(segment))
    } else if (state.leading || /^[\p{Ps}\p{Pi}¿¡]$/u.test(segment) || !state.preceding) {
      state.leading += segment
    } else {
      state.preceding.textContent += segment
    }
  }
}

/**
 * Split text into animated words. Opening punctuation joins the next word; other punctuation
 * joins the preceding word. A punctuation run without a word gets its own item. Only whitespace
 * stays outside the items, preserving natural wrapping and spacing.
 *
 * @complexity O(n) time and space in segment count.
 * @overallScore 100
 */
export function appendWordSpans(container: Element, doc: Document, text: string): HTMLElement[] {
  const state: WordSpanState = { container, doc, spans: [], preceding: null, leading: '' }
  const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' })
  for (const token of segmentWords(text)) {
    if (!token.isWord) {
      appendNonWordToken(state, token.text, graphemes)
      continue
    }
    state.preceding = appendWordItem(state, state.leading + token.text)
    state.leading = ''
  }
  if (state.leading) appendWordItem(state, state.leading)
  return state.spans
}

/**
 * Group a container's just-inserted word spans by rendered line, using layout the browser has
 * already computed rather than re-deriving wrap points.
 *
 * @complexity O(n) time in child node count; O(n) space for the buckets.
 * @overallScore 100
 */
function bucketByLine(container: Element): Node[][] {
  const buckets: Node[][] = []
  let currentTop: number | null = null
  for (const node of Array.from(container.childNodes)) {
    if (node instanceof HTMLElement) {
      const top = node.offsetTop
      if (currentTop === null || Math.abs(top - currentTop) > 1) {
        buckets.push([])
        currentTop = top
      }
    } else if (buckets.length === 0) {
      buckets.push([])
    }
    buckets.at(-1)!.push(node)
  }
  return buckets
}

/**
 * Split text into one span per visual line.
 *
 * Lines are not a text property — they only exist after wrapping — so this measures word spans
 * already laid out in the live DOM, then regroups their nodes (words and the whitespace between
 * them) into per-line containers.
 *
 * @complexity O(n) time and space in word-span count.
 * @overallScore 100
 */
function wrapMeasuredLines(container: Element, doc: Document): HTMLElement[] {
  const buckets = bucketByLine(container)
  container.replaceChildren()
  return buckets.map((nodes, index) => {
    const line = doc.createElement('span')
    markItem(line, index, 'kui-split-line')
    for (const node of nodes) {
      // `nodes` carries the word spans `appendWordSpans` marked `.kui-split-item` — needed only
      // to measure `offsetTop` for bucketing above. Left marked, they'd nest a second animated
      // `.kui-split-item` inside this line's own, and the reveal keyframe would apply to both:
      // compounding opacity (each fading 0→1 independently multiplies into the other) and two
      // conflicting `--kui-i` schedules on one word (its original per-word index, and the line's
      // per-line index it now inherits). Stripping the marking here is what makes a line reveal
      // as the one unit `text.html`'s caption promises, not six words doing their own thing
      // inside it.
      if (node instanceof HTMLElement) {
        node.removeAttribute('class')
        node.style.removeProperty('--kui-i')
      }
      line.append(node)
    }
    container.append(line)
    return line
  })
}

/**
 * Split text into measured visual lines.
 * @complexity O(n) time and space in word-span count.
 * @overallScore 100
 */
export function appendLineSpans(container: Element, doc: Document, text: string): HTMLElement[] {
  appendWordSpans(container, doc, text)
  return wrapMeasuredLines(container, doc)
}

/**
 * Put existing words and whitespace back into natural flow, measure, and wrap the new lines.
 * The offsetTop reads in wrapMeasuredLines finish before it writes any line wrappers.
 *
 * @complexity O(n) time and space in word-span count.
 * @overallScore 100
 */
export function rewrapLineSpans(container: Element, doc: Document): HTMLElement[] {
  const template = lineTemplates.get(container)
  if (template) {
    container.replaceChildren(...template.map((node) => node.cloneNode(true)))
    return splitAuthoredTree('lines', container, doc)
  }
  const nodes = Array.from(container.childNodes).flatMap((line) => Array.from(line.childNodes))
  container.replaceChildren(...nodes)
  let index = 0
  for (const node of nodes) {
    if (node instanceof HTMLElement) markItem(node, index++)
  }
  return wrapMeasuredLines(container, doc)
}

/**
 * Split text by the requested unit.
 *
 * @complexity O(n) time and space in text length, dominated by the chosen unit's own cost.
 * @overallScore 100
 */
export function appendSpansFor(
  unit: SplitUnit,
  container: Element,
  doc: Document,
  text?: string,
): HTMLElement[] {
  if (text === undefined) return splitAuthoredTree(unit, container, doc)
  if (unit === 'words') return appendWordSpans(container, doc, text)
  if (unit === 'lines') return appendLineSpans(container, doc, text)
  return appendCharSpans(container, doc, text)
}

/** A stationary clipping box around each moving item; whitespace remains in normal flow. */
export function applySplitMask(items: HTMLElement[], doc: Document, direction: string): void {
  if (direction !== 'rise-mask') return
  for (const item of items) {
    const clip = doc.createElement('span')
    clip.className = item.classList.contains('kui-split-line')
      ? 'kui-split-clip kui-split-clip-line'
      : 'kui-split-clip'
    item.replaceWith(clip)
    clip.append(item)
  }
}

// Rebuild from unsplit markup on resize: a visual line can bisect an inline wrapper. Keeping
// those fragments as the next measurement's input would accumulate empty/fragmented elements.
const lineTemplates = new WeakMap<Element, Node[]>()

/** Segment text nodes in place, retaining the author's elements and their layout attributes. */
function splitAuthoredTree(unit: SplitUnit, container: Element, doc: Document): HTMLElement[] {
  if (unit === 'lines') {
    lineTemplates.set(container, Array.from(container.childNodes, (node) => node.cloneNode(true)))
  }
  const items: HTMLElement[] = []
  for (const node of textNodes(container, doc)) {
    const fragment = doc.createElement('span')
    const split = unit === 'chars' ? appendCharSpans : appendWordSpans
    items.push(...split(fragment, doc, node.data))
    node.replaceWith(...fragment.childNodes)
  }
  if (unit === 'lines') return wrapStructuredLines(container, doc, items)
  items.forEach((item, index) => markItem(item, index))
  return items
}

/** Block boxes and explicit breaks divide line scopes, independent of their measured top. */
function lineBoundaries(container: Element, doc: Document): Set<Element> {
  const boundaries = new Set<Element>()
  for (const el of container.querySelectorAll('*')) {
    const display = doc.defaultView!.getComputedStyle(el).display
    if (el.localName !== 'br' && !/^(block|flow-root|flex|grid|list-item|table)/.test(display)) continue
    for (let parent: Element | null = el; parent && parent !== container; parent = parent.parentElement) {
      boundaries.add(parent)
    }
  }
  return boundaries
}

/** offsetTop uses offsetParent coordinates; add ancestors so nested emphasis shares a baseline. */
function lineTop(el: HTMLElement): number {
  let top = 0
  for (let node: HTMLElement | null = el; node; node = node.offsetParent as HTMLElement | null) {
    top += node.offsetTop
  }
  return top
}

/** Include the authored inline wrapper when a line starts at its first content. */
function lineStart(word: Node, container: Element): Node {
  let start = word
  while (start.parentNode !== container && start.previousSibling === null) start = start.parentNode!
  return start
}

/** Collect only generated measurement words, without scanning every word for every sibling. */
function wordsInRun(nodes: Node[], words: ReadonlySet<HTMLElement>): HTMLElement[] {
  const found: HTMLElement[] = []
  for (const node of nodes) {
    if (node.nodeType !== 1) continue
    const el = node as HTMLElement
    if (words.has(el)) found.push(el)
    else found.push(...Array.from(el.querySelectorAll<HTMLElement>('.kui-split-item'))
      .filter((word) => words.has(word)))
  }
  return found
}

/** Measure all words before inserting line boxes; Range retains inline markup across wraps. */
function wrapInlineRun(nodes: Node[], words: ReadonlySet<HTMLElement>, doc: Document): HTMLElement[] {
  const runWords = wordsInRun(nodes, words)
  if (runWords.length === 0) return []
  const tops = runWords.map(lineTop)
  const starts = runWords.filter((_, index) =>
    index === 0 || Math.abs(tops[index]! - tops[index - 1]!) > 1)
  const remaining = doc.createRange()
  remaining.setStartBefore(nodes[0]!)
  remaining.setEndAfter(nodes.at(-1)!)
  return starts.map((_, index) => {
    const range = remaining.cloneRange()
    const next = starts[index + 1]
    if (next) range.setEndBefore(lineStart(next, remaining.commonAncestorContainer as Element))
    const line = doc.createElement('span')
    line.className = 'kui-split-line'
    line.append(range.extractContents())
    range.insertNode(line)
    remaining.setStartAfter(line)
    return line
  })
}

/** Preserve block children as containers; only wrap contiguous inline runs inside each scope. */
function wrapLineScopes(
  container: Element,
  boundaries: Set<Element>,
  words: ReadonlySet<HTMLElement>,
  doc: Document,
): HTMLElement[] {
  const lines: HTMLElement[] = []
  let run: Node[] = []
  const flush = (): void => {
    lines.push(...wrapInlineRun(run, words, doc))
    run = []
  }
  for (const node of Array.from(container.childNodes)) {
    if (node.nodeType === 1 && boundaries.has(node as Element)) {
      flush()
      lines.push(...wrapLineScopes(node as Element, boundaries, words, doc))
    } else {
      run.push(node)
    }
  }
  flush()
  return lines
}

function wrapStructuredLines(container: Element, doc: Document, words: HTMLElement[]): HTMLElement[] {
  const boundaries = lineBoundaries(container, doc)
  const lines = wrapLineScopes(container, boundaries, new Set(words), doc)
  for (const word of words) {
    word.classList.remove('kui-split-item')
    word.style.removeProperty('--kui-i')
  }
  lines.forEach((line, index) => markItem(line, index, 'kui-split-line'))
  return lines
}

export interface TypeState {
  index: number
  deleting: boolean
}

export interface TypeStep extends TypeState {
  done: boolean
}

/**
 * Advance a typewriter one tick: typing forward, then — when looping — deleting back to zero
 * before typing again. Pure so the state machine is assertable without any timer or DOM.
 *
 * @param state - Current position and direction.
 * @param total - Grapheme count of the full string.
 * @param loop - Whether to reverse at the end instead of stopping.
 * @returns The next state, plus whether the effect has nothing left to do.
 * @complexity O(1) time and space.
 * @overallScore 100
 */
export function nextTypeState(state: TypeState, total: number, loop: boolean): TypeStep {
  if (!state.deleting) {
    const index = state.index + 1
    if (index < total) return { index, deleting: false, done: false }
    return loop
      ? { index: total, deleting: true, done: false }
      : { index: total, deleting: false, done: true }
  }
  const index = state.index - 1
  if (index > 0) return { index, deleting: true, done: false }
  return { index: 0, deleting: false, done: false }
}

/** Charsets the scramble family cycles through while a character is still unresolved. */
export const SCRAMBLE_CHARSETS: Record<string, string> = {
  upper: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ',
  binary: '01',
  symbols: '!<>-_\\/[]{}=+*^?#~',
}

/**
 * Render one frame of a scramble/decode/glitch resolve: graphemes before `resolved` show their
 * real value, the rest render as a random charset character. Whitespace is never scrambled, so
 * word boundaries stay legible mid-resolve.
 *
 * @param graphemes - The target text, already grapheme-segmented.
 * @param resolved - Count of graphemes (from the start) considered final.
 * @param charset - Characters to draw unresolved positions from.
 * @param random - Source of randomness, injected so the frame is reproducible in tests.
 * @param ranks - Optional per-grapheme resolve ranks; omitted keeps left-to-right resolution.
 * @complexity O(n) time and space in grapheme count.
 * @overallScore 100
 */
// The optional fifth argument preserves the existing four-argument callers without a union API.
// eslint-disable-next-line max-params
export function scrambledFrame(
  graphemes: string[],
  resolved: number,
  charset: string,
  random: () => number,
  ranks?: number[],
): string {
  return graphemes
    .map((grapheme, index) => {
      if ((ranks?.[index] ?? index) < resolved || grapheme.trim() === '') return grapheme
      return charset[Math.floor(random() * charset.length)] ?? charset[0] ?? grapheme
    })
    .join('')
}

// --- var-axis: the generic variable-font axis grammar ---
//
// Here rather than in `text.ts` for the reason everything else in this file is: `text.ts` is the
// registration table and this is a pure function with its own vocabulary. It is also the only way
// both fit — `text.ts` sits at its 400-line ceiling, and pushing the registration table over it to
// keep a validator next to the primitive that uses it would be the wrong side of the trade.

/**
 * A four-character OpenType variation axis tag, exactly as `font-variation-settings` spells it.
 *
 * **Case is significant and is never normalised.** The convention is not decoration: the five
 * *registered* axes are lowercase (`wght`, `wdth`, `slnt`, `ital`, `opsz`) and every vendor axis is
 * uppercase (`GRAD`, `CASL`, `MONO`, `CRSV`, `SOFT`, `WONK`, `XOPQ`, `FILL`, …), which is how a
 * font tells the two apart. A helpful `.toLowerCase()` here would turn every custom axis into a tag
 * no font has, and the failure is silent — `font-variation-settings` ignores an axis the font does
 * not carry, so the text simply would not move.
 *
 * Narrower than the OpenType tag grammar, which is four bytes anywhere in U+20–U+7E. That admits
 * `"` and `\` and every other character that would let an authored value escape the CSS string it
 * lands inside, and no registered or shipped vendor axis has ever used anything outside this set.
 * A tag is data going into a stylesheet, so the allowlist is drawn at what real tags need.
 */
const AXIS_TAG = /^[A-Za-z0-9]{4}$/

/** The axis tag itself, split out so {@link varAxisVariant} can re-declare it per spec. */
const varAxisTagSpec: KeywordParamSpec = {
  type: 'keyword',
  // Quoted, because that is what reaches the stylesheet: `font-variation-settings` takes a
  // `<string>`, and an unquoted `wght` is an ident that makes the whole declaration invalid.
  default: '"wght"',
  cssProperty: '--kui-axis',
  /*
   * Deliberately empty, and deliberately not a guess at the real axis list.
   *
   * The accepted set is open — any tag the author's font carries — which no closed `keywords` list
   * can express. `varAxisVariant` below synthesises a one-entry list per authored spec instead, so
   * the value `resolveParams` checks is always exactly the tag that spec asked for. This declared
   * list is only reachable if that variant did not run, which cannot happen today; empty makes that
   * unreachable path reject and fall back to the stylesheet's own `"wght"`, which is the safe
   * direction. A plausible-looking list here would be the unsafe one: it would silently become the
   * real allowlist the day the variant stopped being called.
   */
  keywords: [],
}

/**
 * The generic variable-font axis: `data-kui="var-axis axis:GRAD from:0 to:150"`.
 *
 * `var-weight`/`var-width`/`var-slant` cover the three axes CSS gave a high-level property to.
 * Everything else a real type system exposes — Fraunces' `SOFT` and `WONK`, Recursive's `CASL`,
 * `MONO` and `CRSV`, Roboto Flex's `GRAD` and `XOPQ`, `opsz` on almost everything modern — has no
 * property of its own and can only be reached through `font-variation-settings`. Three hardcoded
 * names cannot grow to meet that; a tag parameter can.
 *
 * `from`/`to` are deliberately unbounded numbers. Axis ranges are a property of the *font*, not of
 * CSS — `wght` is 1–1000, `opsz` is typically 8–144, `GRAD` runs −200 to 150, `CASL` is 0–1 — so
 * any `minimum`/`maximum` this schema could state would be wrong for most axes and would reject
 * legitimate values. The renderer already handles the out-of-range case correctly: CSS Fonts 4
 * clamps an axis value to the range the font declares, so an over-large `to:` reads as "all the way
 * to that axis's maximum" rather than as a broken declaration.
 *
 * The defaults are weight-shaped (100 → 900) because `wght` is far and away the most common axis
 * and a bare `data-kui="var-axis"` should do something recognisable. On a font with no `wght` axis
 * that is a no-op, which is also what an unsupported axis should look like.
 */
export const varAxisParams: ParameterSchema = {
  axis: varAxisTagSpec,
  from: { type: 'number', default: '100', cssProperty: '--kui-from-axis', finite: true },
  to: { type: 'number', default: '900', cssProperty: '--kui-to-axis', finite: true },
}

/**
 * Turn an authored `axis:GRAD` into the quoted CSS string the keyframe needs, and into a schema
 * that accepts exactly that one value.
 *
 * This is the whole reason `var-axis` can be generic while every parameter in the library is
 * validated against a closed grammar. `ParamSpec` has no "four-character font tag" type, and the
 * types that *are* open (`text`) are dropped before the stylesheet precisely because they are open
 * — so a tag cannot reach CSS as an ordinary parameter at all. What `variantFor` adds is the
 * ability to decide the grammar *per spec*: the tag is checked against {@link AXIS_TAG} here, then
 * declared as the sole legal keyword, so `resolveParams` still runs its full escape screen over a
 * value it can only accept if it is identical to the one already vetted. Two independent gates, and
 * neither is loosened — this narrows the accepted set to one string rather than widening it.
 *
 * The `tween` primitive uses the same mechanism for the same class of reason: one authored key
 * (`x:'0,100,40'`) expanding into parameters the primitive could not have declared statically. See
 * `EffectVariant.schema` in `core/types.ts`.
 *
 * A rejected tag is *dropped*, not substituted. Rewriting it to the default would animate the
 * wrong axis under a name the author did not write, which is the silent-wrong-behaviour outcome
 * this codebase treats as worse than doing nothing; dropping it leaves the `var()` fallback in
 * force and the warning is the only account of what happened.
 *
 * @param spec - The authored spec, untouched — `compile` recompiles the same value on every rescan.
 * @param warn - Diagnostic sink, so a mistyped tag is named rather than silently ignored.
 * @returns A variant carrying the quoted tag and its one-value schema, or an empty refinement.
 * @complexity O(p) time and space in the spec's parameter count, for the copy.
 */
export function varAxisVariant(spec: EffectSpec, warn: (message: string) => void): EffectVariant {
  const tag = spec.params['axis']
  if (tag === undefined) return {}

  // Rebuilt by filter rather than by destructuring-and-discarding, so there is no bound name
  // whose only job is to be thrown away. `spec` itself is never touched — `compile` recompiles the
  // same parsed value on every rescan, so a mutation here would be a per-rescan behaviour change.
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
