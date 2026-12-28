import { ATTR } from '../../core/attrs.js'
import { createAttributeLedger } from '../../core/owned-styles.js'
import { inheritTimingContract } from '../../core/timing-contract.js'
import type { Primitive } from '../../core/types.js'
import { iconPose, iconSemantics } from '../../shared/svg/icons.js'
import type { IconKind } from '../../shared/svg/icons.js'

/**
 * Owned by phase 7b — the icon-toggle family's structural parts: a host with no authored
 * `.kui-bar` children gets `data-kui-part="bar"` on its positional bars, or generated bars
 * if it is an empty button. Both paths are undone on teardown.
 */

/** The drawable shapes svg.css's icon-toggle markup uses in place of `<span class="kui-bar">`
 *  when the whole control is one `<svg>`, in document order regardless of how the list orders
 *  them (`querySelectorAll` always returns document order, not selector-declaration order). */
const SVG_BAR_SELECTOR = 'line, rect, path, polyline, circle'
const HAMBURGER = `[${ATTR.normalized}~="hamburger-to-x"]`
const PLUS = `[${ATTR.normalized}~="plus-to-minus"]`
const PLAY = `[${ATTR.normalized}~="play-to-pause"]`
const ICON_BUTTON = `button:is(${HAMBURGER}, ${PLUS}, ${PLAY})`

function isIconButton(el: Element): boolean {
  return el.namespaceURI === 'http://www.w3.org/1999/xhtml' && el.matches(ICON_BUTTON)
}

function iconKind(el: Element): IconKind {
  if (el.matches(PLAY)) return 'play'
  return el.matches(PLUS) ? 'plus' : 'hamburger'
}

/**
 * One element attribute's toggle, shared by every effect instance that owns it.
 *
 * Two SVG fills with `toggle:click` inside one `<button>` used to install two independent click
 * listeners. Each read the attribute the other had just flipped, so one click toggled
 * `aria-pressed` twice and it never changed. One listener and one state ledger per
 * `(element, attribute)` makes the button's state a single fact, with each effect subscribing to
 * it instead of racing it.
 */
interface ClickToggleEntry {
  attrs: ReturnType<typeof createAttributeLedger>
  subscribers: Set<{ onChange: (on: boolean, initial: boolean) => void }>
  click: () => void
}

const CLICK_TOGGLES = new WeakMap<Element, Map<string, ClickToggleEntry>>()

/** Own the button's ARIA toggle for the lifetime of an effect. */
export function bindClickToggle(
  button: Element,
  state: 'aria-pressed' | 'aria-expanded',
  signal: AbortSignal,
  onChange: (on: boolean, initial: boolean) => void,
): void {
  // Nothing to wire, and a subscriber that can never leave would pin the shared entry forever.
  if (signal.aborted) return
  const toggles = CLICK_TOGGLES.get(button) ?? new Map<string, ClickToggleEntry>()
  CLICK_TOGGLES.set(button, toggles)
  let entry = toggles.get(state)
  if (!entry) {
    const attrs = createAttributeLedger(button)
    const created: ClickToggleEntry = {
      attrs,
      subscribers: new Set(),
      // The attribute is the state: an author or another control may have changed it between
      // clicks, and that is what the next click should invert.
      click: () => {
        const on = button.getAttribute(state) !== 'true'
        attrs.set(state, String(on))
        for (const subscriber of [...created.subscribers]) subscriber.onChange(on, false)
      },
    }
    // The initial state is written once, exactly as a single instance always did, so subscribers
    // and the attribute agree before the first click.
    attrs.set(state, String(button.getAttribute(state) === 'true'))
    toggles.set(state, created)
    button.addEventListener('click', created.click)
    entry = created
  }
  const owner = entry
  const subscriber = { onChange }
  owner.subscribers.add(subscriber)
  signal.addEventListener('abort', () => {
    owner.subscribers.delete(subscriber)
    if (owner.subscribers.size > 0) return
    // Last subscriber out: the listener and the author's original attribute go with it.
    button.removeEventListener('click', owner.click)
    owner.attrs.restore()
    toggles.delete(state)
    if (toggles.size === 0) CLICK_TOGGLES.delete(button)
  }, { once: true })
  // A subscriber bound after the first may be joining a button whose attribute changed outside
  // the library (`aria-pressed`/`aria-expanded` set by an author or another control), so it starts
  // from the attribute as it is now, not from whatever the first subscriber last saw.
  onChange(button.getAttribute(state) === 'true', true)
}

function bindIconClick(el: Element, signal: AbortSignal): void {
  if (!isIconButton(el)) return
  const play = el.matches(PLAY)
  const kind = iconKind(el)
  const { state } = iconSemantics(kind)
  const panelId = el.getAttribute('aria-controls')?.trim()
  const root = el.getRootNode() as Document | DocumentFragment
  const panel = !play && panelId ? root.getElementById?.(panelId) : null
  const buttonAttrs = createAttributeLedger(el)
  const panelAttrs = panel ? createAttributeLedger(panel) : undefined

  bindClickToggle(el, state, signal, (on) => {
    const pose = iconPose(kind, on)
    if (pose.label !== undefined) buttonAttrs.set('aria-label', pose.label)
    if (pose.panelHidden) panelAttrs?.set('hidden', '')
    else panelAttrs?.remove('hidden')
  })
  signal.addEventListener('abort', () => {
    buttonAttrs.restore()
    panelAttrs?.restore()
  }, { once: true })
}

function followExpansion(el: Element, signal: AbortSignal): void {
  if (!el.matches(PLUS) || isIconButton(el) || typeof MutationObserver === 'undefined') return
  const attrs = createAttributeLedger(el)
  let mirrored = false
  const update = (): void => {
    // Re-resolved on every mutation, not captured once: `aria-expanded` can be added to the
    // button after setup, and a nearer controller can appear or go away later too.
    const controller = el.parentElement?.closest('[aria-expanded]')
    if (!controller) {
      if (mirrored) attrs.remove('data-kui-icon-expanded')
      mirrored = false
      return
    }
    mirrored = true
    attrs.set('data-kui-icon-expanded', String(controller.getAttribute('aria-expanded') === 'true'))
  }
  const observer = new MutationObserver(update)
  // Every existing ancestor, without `subtree`: the attribute only ever lands on an ancestor
  // itself, so each one is observed directly and a mutation anywhere re-runs the same resolve.
  for (let ancestor = el.parentElement; ancestor; ancestor = ancestor.parentElement) {
    observer.observe(ancestor, { attributes: true, attributeFilter: ['aria-expanded'] })
  }
  signal.addEventListener('abort', () => {
    observer.disconnect()
    attrs.restore()
  }, { once: true })
  update()
}

/**
 * Find a host's positional bars when it authored no `.kui-bar` of its own.
 *
 * Two shapes cover every icon-toggle preset's undocumented (class-free) markup: a single `<svg>`
 * child, whose drawable children stand in for the bars, or a plain host whose direct element
 * children are the bars — except one that carries its own text, which is a label (`<span
 * aria-hidden>Menu</span>`-style), not a moving part.
 *
 * @param el - The icon-toggle host.
 * @returns The bars, in document order; empty when neither shape matches.
 * @complexity O(n) time in the host's descendants (the `<svg>` branch) or direct children
 *   (the other branch); O(n) space for the returned list.
 * @overallScore 100
 */
function findBars(el: Element): Element[] {
  const children = Array.from(el.children)
  const sole = children.length === 1 ? children[0] : undefined
  if (sole && sole.tagName.toLowerCase() === 'svg') return Array.from(sole.querySelectorAll(SVG_BAR_SELECTOR))
  // A label sibling (`<span>Menu</span>`) has text of its own; a bar never does — it is a plain
  // decorative box the CSS transitions `translate`/`rotate`/`opacity`/`clip-path`/`scale` on.
  // Always a string, never null: `Node.textContent` can be null for a document or doctype node,
  // but `children` only ever holds `Element`s, whose own `textContent` is spec'd to always return
  // one (`''` for an empty element), never `null`.
  return children.filter((child) => child.textContent!.trim() === '')
}

/**
 * Wrap an icon-toggle-family `prepare` so a host with no `.kui-bar` children gets
 * `data-kui-part="bar"` on its positional bars, and bind native buttons that opt into click state.
 *
 * Stamps eagerly, before calling `inner`: `stylesheetTimingPrepare` (the only `inner` this ever
 * wraps today) runs at install, not activation — only *its* inner mirroring is deferred — and the
 * stamp has to be in place at the same moment, or `icon-parts.css`'s `[data-kui-part='bar']` rules
 * have nothing to select yet when the browser's next paint reads them. Restored on `ctx.signal`
 * abort, which fires when the instance releases (mirrors `flip-parts.ts`'s (7a) attribute-ledger
 * cleanup one primitive over) — never on `reset()`/`destroy()` directly, since `PrepareContext`
 * hands `prepare` nothing else that fires on every teardown path.
 *
 * A host that already wrote its own `.kui-bar` markup keeps those parts: `findBars` never runs.
 *
 * @param inner - The primitive's own `prepare`, unwrapped.
 * @returns A `prepare` of the same shape, with the part-stamping layered in.
 * @complexity O(n) time in the host's children, beyond whatever `inner` itself costs; O(n)
 *   additional space held past `prepare` for the bars' ledgers, until `ctx.signal` aborts.
 * @overallScore 100
 */
export function withIconParts(inner: NonNullable<Primitive['prepare']>): NonNullable<Primitive['prepare']> {
  return inheritTimingContract<NonNullable<Primitive['prepare']>>(inner, (el, params, ctx) => {
    const dots = params.is('parts', 'dots')
    if (dots) {
      const marker = createAttributeLedger(el)
      marker.set('data-kui-icon-parts', 'dots')
      ctx.signal.addEventListener('abort', () => marker.restore(), { once: true })
    }
    if (params.is('toggle', 'click')) bindIconClick(el, ctx.signal)
    followExpansion(el, ctx.signal)
    if (!dots && !el.childElementCount && !el.textContent!.trim() && isIconButton(el)) {
      const bars = Array.from({ length: el.matches(HAMBURGER) ? 3 : 2 }, () => {
        const bar = ctx.doc.createElement('span')
        bar.className = 'kui-generated-icon-bar'
        bar.setAttribute(ATTR.part, 'bar')
        bar.setAttribute('aria-hidden', 'true')
        return bar
      })
      el.append(...bars)
      ctx.signal.addEventListener('abort', () => bars.forEach(bar => bar.remove()), { once: true })
      return inner(el, params, ctx)
    }
    if (!el.querySelector('.kui-bar')) {
      const bars = findBars(el)
      if (bars.length > 0) {
        // Stamped inside the same `map` that creates each ledger, rather than a second indexed
        // pass over `bars`/`ledgers` in lockstep — `noUncheckedIndexedAccess` types `ledgers[i]`
        // as possibly `undefined` no matter how obviously the two arrays stay in sync.
        const ledgers = bars.map((bar) => {
          const ledger = createAttributeLedger(bar)
          ledger.set(ATTR.part, 'bar')
          return ledger
        })
        ctx.signal.addEventListener(
          'abort',
          () => {
            for (const ledger of ledgers) ledger.restore()
          },
          { once: true },
        )
      }
    }
    return inner(el, params, ctx)
  })
}
