import { ATTR } from '../../core/attrs.js'
import { cssEasingValue } from '../../core/easing.js'
import { isPausedByScope, watchPauseScope } from '../../core/pause-scope.js'
import type { SplitStage } from '../../core/registry.js'
import type { Reporter } from '../../core/reporter.js'
import type { Cleanup, EffectParams } from '../../core/types.js'
import {
  bucketByLine,
  groupWordRuns,
  segmentGraphemes as segmentGraphemesWith,
  segmentWords as segmentWordsWith,
} from '../../shared/text/segments.js'
import type { SegmenterFactory, WordToken } from '../../shared/text/segments.js'
import { splitRevealFinishMs as finishMs } from '../../shared/text/reveal.js'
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
  const readingCopy = preserveMarkup ? readingNodes(el, originalText, doc) : [originalText]
  const restoreChildren = captureChildren(el)
  const decorative = doc.createElement('span')
  decorative.setAttribute('aria-hidden', 'true')
  decorative.className = DECORATIVE_CLASS
  if (preserveMarkup) copySplitContent(el, decorative, doc)

  const srOnly = doc.createElement('span')
  srOnly.className = SR_ONLY_CLASS
  srOnly.append(...readingCopy)

  el.textContent = ''
  el.append(decorative, srOnly)

  return {
    decorative,
    srOnly,
    originalText,
    restore: restoreChildren,
  }
}

/** Whether `el` ends the current visual line by itself: an explicit break or a block-level box. */
function breaksLine(el: Element, doc: Document): boolean {
  if (el.localName === 'br') return true
  return /^(block|flow-root|flex|grid|list-item|table)/.test(doc.defaultView!.getComputedStyle(el).display)
}

/** The text under `parent` in document order, with `null` wherever a line breaks. */
function* textAndBreaks(parent: Node, doc: Document): Generator<string | null> {
  for (const node of parent.childNodes) {
    if (node.nodeType === 3) yield (node as Text).data
    if (node.nodeType !== 1) continue
    const breaks = breaksLine(node as Element, doc)
    if (breaks) yield null
    yield* textAndBreaks(node, doc)
    if (breaks) yield null
  }
}

/**
 * The nodes of the reading copy: the trimmed text, with a `<br>` wherever only a break or a block
 * box separated two words. Its `textContent` stays the authored one. Must run while `el` is still
 * attached, so computed display is the authored one.
 *
 * @complexity O(n) time and space in subtree size.
 * @overallScore 100
 */
function readingNodes(el: Element, originalText: string, doc: Document): (Node | string)[] {
  const lines = ['']
  let broken = false
  for (const part of textAndBreaks(el, doc)) {
    if (part === null) {
      broken = true
      continue
    }
    if (broken && /\S$/.test(lines.at(-1)!) && /^\S/.test(part)) lines.push('')
    broken &&= part === ''
    lines[lines.length - 1] += part
  }
  if (lines.length === 1) return [originalText]
  lines[0] = lines[0]!.trimStart()
  lines.push(lines.pop()!.trimEnd())
  return lines.flatMap((line, index) => (index === 0 ? [line] : [doc.createElement('br'), line]))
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

const intlSegmenter: SegmenterFactory = (granularity) => new Intl.Segmenter(undefined, { granularity })

/**
 * Grapheme clusters, not UTF-16 code units: an emoji, a flag, or a base letter plus combining mark
 * stays one unit. The boundaries are `shared/text/segments.ts`; this binds the browser's segmenter.
 *
 * @complexity O(n) time in text length; O(n) space for the returned array.
 */
export function segmentGraphemes(text: string): string[] {
  return segmentGraphemesWith(text, intlSegmenter)
}

function segmentWords(text: string): WordToken[] {
  return segmentWordsWith(text, intlSegmenter)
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
  return finishMs(
    {
      durationMs: params.timing.durationMs ?? params.ms('duration', 500),
      delayMs: params.timing.delayMs ?? params.ms('delay', 0),
      staggerMs: params.ms('stagger', 30),
    },
    itemCount,
  )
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

// One deadline tracks whichever timer the pause scope is suspending.
function createStepClock(win: Window, stepMs: number) {
  let interval: number | undefined
  let timeout: number | undefined
  let due = 0
  return {
    clear(): void {
      win.clearTimeout(timeout)
      if (interval !== undefined) win.clearInterval(interval)
      interval = undefined
    },
    setTimeout(tick: () => void, delay: number): void {
      due = win.performance.now() + delay
      timeout = win.setTimeout(tick, delay)
    },
    setInterval(tick: () => void): void {
      due = win.performance.now() + stepMs
      interval ??= win.setInterval(tick, stepMs)
    },
    remaining: () => Math.max(0, due - win.performance.now()),
  }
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
  let remaining = options.delayMs
  let next = start
  const { scope, stepMs, nextDelay, tick } = options
  const clock = createStepClock(win, stepMs)

  function stop(): void {
    clock.clear()
    unwatch?.()
    settle?.()
  }

  function schedule(): void {
    clock.setTimeout(next, remaining)
  }

  function fixedTick(): void {
    if (tick()) stop()
    else clock.setInterval(fixedTick)
  }

  function start(): void {
    if (!nextDelay) {
      next = fixedTick
      clock.setInterval(fixedTick)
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
      remaining = clock.remaining()
      clock.clear()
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

/**
 * Split text into animated words, punctuation attached as `groupWordRuns` decides. Only whitespace
 * stays outside the items, preserving natural wrapping and spacing.
 *
 * @complexity O(n) time and space in segment count.
 * @overallScore 100
 */
export function appendWordSpans(container: Element, doc: Document, text: string): HTMLElement[] {
  const spans: HTMLElement[] = []
  for (const run of groupWordRuns(segmentWords(text), intlSegmenter)) {
    if (!run.animated) {
      container.append(doc.createTextNode(run.text))
      continue
    }
    const span = doc.createElement('span')
    markItem(span, spans.length)
    span.textContent = run.text
    container.append(span)
    spans.push(span)
  }
  return spans
}

/**
 * Group a container's just-inserted word spans by rendered line, using layout the browser has
 * already computed rather than re-deriving wrap points. Measuring is here; the grouping is shared.
 *
 * @complexity O(n) time in child node count; O(n) space for the buckets.
 * @overallScore 100
 */
function bucketLines(container: Element): Node[][] {
  const nodes = Array.from(container.childNodes)
  // Every `offsetTop` is read before anything is grouped or written.
  const tops = nodes.map((node) => (node instanceof HTMLElement ? node.offsetTop : null))
  return bucketByLine(nodes, tops)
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
  const buckets = bucketLines(container)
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
  const joined = unit === 'chars' ? items : joinSplitPunctuation(container, doc, items)
  if (unit === 'lines') return wrapStructuredLines(container, doc, joined)
  joined.forEach((item, index) => markItem(item, index))
  return joined
}

const HAS_WORD = /[\p{L}\p{N}]/u
const OPENS_WORD = /^[\p{Ps}\p{Pi}¿¡]+$/u

/**
 * The items under `parent` in document order, with `null` wherever punctuation may not reach
 * across: whitespace, a break or block edge, or a textless element such as an image.
 */
function* itemsAndGaps(parent: Node, doc: Document, items: ReadonlySet<Node>): Generator<HTMLElement | null> {
  for (const node of parent.childNodes) {
    if (node.nodeType === 1) yield* elementItemsAndGaps(node as HTMLElement, doc, items)
    else if (node.nodeType === 3 && /^\s+$/.test((node as Text).data)) yield null
  }
}

function* elementItemsAndGaps(el: HTMLElement, doc: Document, items: ReadonlySet<Node>): Generator<HTMLElement | null> {
  if (items.has(el)) {
    yield el
    return
  }
  const separates = breaksLine(el, doc) || el.textContent === ''
  if (separates) yield null
  yield* itemsAndGaps(el, doc, items)
  if (separates) yield null
}

/**
 * Items grouped into stretches with no gap between them — the only places punctuation may join a
 * word.
 *
 * @complexity O(n) time and space in subtree size.
 * @overallScore 100
 */
function touchingItems(container: Element, doc: Document, items: ReadonlySet<Node>): HTMLElement[][] {
  const groups: HTMLElement[][] = [[]]
  for (const item of itemsAndGaps(container, doc, items)) {
    if (item) groups.at(-1)!.push(item)
    else groups.push([])
  }
  return groups
}

/** The outermost wrapper below `container` that holds nothing but `item`'s text. */
function soleWrapper(item: Element, container: Element): Element {
  let node = item
  for (let parent = node.parentElement as Element; parent !== container; parent = node.parentElement as Element) {
    if (parent.textContent !== item.textContent) break
    node = parent
  }
  return node
}

/**
 * Make `word` and the adjacent `mark` one item. When their wrappers are siblings, a new item goes
 * around both, so neither picks up the other's styling. Otherwise the word sits inside a longer
 * element, and the punctuation (with its own wrapper) moves in beside it.
 *
 * @complexity O(d + s) time in wrapper depth and sibling count; O(s) space.
 * @overallScore 100
 */
function joinItems(word: HTMLElement, mark: HTMLElement, before: boolean, container: Element): HTMLElement {
  const wordBox = soleWrapper(word, container)
  const markBox = soleWrapper(mark, container)
  mark.removeAttribute('class')
  if (wordBox.parentNode !== markBox.parentNode) {
    if (before) word.prepend(markBox)
    else word.append(markBox)
    return word
  }
  const [first, last] = before ? [markBox, wordBox] : [wordBox, markBox]
  const item = word.ownerDocument.createElement('span')
  item.className = word.className
  word.removeAttribute('class')
  first.before(item)
  while (item.nextSibling !== last) item.append(item.nextSibling!)
  item.append(last)
  return item
}

/** Attach each punctuation item in one touching group to its word, opening marks forward. */
function joinGroup(group: HTMLElement[], container: Element): HTMLElement[] {
  const joined: HTMLElement[] = []
  let leading: HTMLElement[] = []
  for (const item of group) {
    const text = item.textContent!
    if (HAS_WORD.test(text)) {
      joined.push(leading.reduceRight((word, mark) => joinItems(word, mark, true, container), item))
      leading = []
    } else if (leading.length > 0 || OPENS_WORD.test(text) || joined.length === 0) {
      leading.push(item)
    } else {
      joined.push(joinItems(joined.pop()!, item, false, container))
    }
  }
  return [...joined, ...leading]
}

/**
 * Each text node is segmented alone, so punctuation just past an inline element's edge
 * (`<em>Hello</em>, world`) comes out as an item of its own. Join it to its word, by the same
 * rule `groupWordRuns` applies inside one string.
 *
 * @complexity O(n) time and space in subtree size.
 * @overallScore 100
 */
function joinSplitPunctuation(container: Element, doc: Document, items: HTMLElement[]): HTMLElement[] {
  if (items.every((item) => HAS_WORD.test(item.textContent!))) return items
  return touchingItems(container, doc, new Set(items)).flatMap((group) => joinGroup(group, container))
}

/** Block boxes and explicit breaks divide line scopes, independent of their measured top. */
function lineBoundaries(container: Element, doc: Document): Set<Element> {
  const boundaries = new Set<Element>()
  for (const el of container.querySelectorAll('*')) {
    if (!breaksLine(el, doc)) continue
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

// The typing and scrambling state machines are `shared/text/playback.ts`; re-exported here so the
// catalog and its tests keep one import site for the text helpers.
export { nextTypeState, scrambledFrame } from '../../shared/text/playback.js'
