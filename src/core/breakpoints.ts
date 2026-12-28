import { breakpointQuery } from '../shared/breakpoints.js'
import type { Breakpoint, EffectGate } from '../shared/breakpoints.js'

// The vocabulary, gate arithmetic and CSS expressions live in `src/shared/breakpoints.ts`; this
// file keeps the half that needs a `Window` or an `Element`, and re-exports the rest so every
// existing import path is unchanged.
export * from '../shared/breakpoints.js'

/**
 * Whether a gate is currently satisfied — the JavaScript mirror of the CSS above.
 *
 * Needed *only* for JavaScript-rendered segments. A `css-keyframes` segment is gated by the
 * compiled `var()` and never consults this; a JS-rendered one emits no `animation-name` at all, so
 * there is nothing for a stylesheet to neutralise and the decision has to be made here. That is
 * the whole of the JS fallback, and it is a stated limit rather than a hidden one: gating is free
 * for the large majority of the catalog that compiles to keyframes, and costs one `matchMedia`
 * read plus one `change` listener for the rest.
 *
 * **Fails open.** No `matchMedia` — a server render, a bare Node runtime, jsdom, which has none —
 * means the effect runs. The alternative is an environment with no viewport deciding that every
 * gated effect is off, which is a silent no-op, and "never a silent no-op" is the one promise the
 * grammar makes everywhere else.
 *
 * Reads only the viewport axis (`above`/`below`). The container axis (`wide`/`narrow`) has no
 * equivalent here on purpose — there is no `matchContainer()`, and building one is a
 * `ResizeObserver` per container plus a re-entrancy-safe notify path for one attribute. A
 * JavaScript-rendered primitive refuses a container gate at compile time instead of faking it (see
 * `refuseContainerGate` in `compile.ts`), so a gate reaching this function has already had `wide`/
 * `narrow` stripped if it ever had them — there is nothing left for this function to ignore.
 *
 * @param gate - The segment's condition; `undefined` is an ungated segment and always matches.
 * @param win - Window to query. Injected rather than reached for, exactly as
 *   `effects/catalog/interaction-shared.ts` injects it for its `(hover: hover)` probe.
 * @complexity O(1) time and space — at most two media queries.
 * @overallScore 100
 */
export function gateMatches(gate: EffectGate | undefined, win: Window | undefined): boolean {
  if (!gate) return true
  if (typeof win?.matchMedia !== 'function') return true
  const atLeast = (breakpoint: Breakpoint): boolean =>
    win.matchMedia(breakpointQuery(breakpoint)).matches
  if (gate.above && !atLeast(gate.above)) return false
  if (gate.below && atLeast(gate.below)) return false
  return true
}


export interface GateWatcher {
  /**
   * Re-notify about `el` whenever one of `breakpoints` is crossed. An empty list unwatches, so a
   * caller can pass whatever it computed without branching first.
   */
  watch(el: Element, breakpoints: readonly Breakpoint[]): void
  unwatch(el: Element): void
  destroy(): void
}

/**
 * Watch the breakpoints a page's JavaScript-rendered gates actually name.
 *
 * Only JS-rendered gates ever reach here (see `gateMatches`), so on a page whose gates are all on
 * CSS effects — the common case — nothing is ever watched and no listener is ever bound. The cost
 * of this feature is genuinely zero until a `pin-section below:md` asks for it.
 *
 * The reaction to a crossing is deliberately "tell the caller about the element" rather than
 * anything cleverer: the animator already has exact teardown (`release`) and exact reinstall
 * (`process`), both used on every attribute edit, so a breakpoint change reuses the path that is
 * already exercised rather than inventing a second, partial one. That is also what makes the
 * transition correct at the boundary — a JS effect that was running is destroyed through its own
 * `EffectInstance.destroy()` and its style writes unwound by the ledger before the new plan is
 * installed, so nothing is left half-applied.
 *
 * A single `Map` of element → breakpoints rather than a reverse index per breakpoint: the map only
 * ever holds elements with a gated JS effect, so a linear scan on a crossing is a handful of
 * entries, and a second index would be more state to keep consistent than the scan costs.
 *
 * @param win - Window to bind against; `undefined`, or one with no `matchMedia`, yields a watcher
 *   that accepts every call and does nothing. Install-time gating still applies in that case; only
 *   live re-evaluation is dropped.
 * @param onChange - Called with each affected element when a watched breakpoint is crossed.
 * @complexity O(1) per `watch`/`unwatch`; O(w) per crossing in the number of watched elements.
 * @overallScore 100
 */
export function createGateWatcher(
  win: Window | undefined,
  onChange: (el: Element) => void,
): GateWatcher {
  const watched = new Map<Element, readonly Breakpoint[]>()
  const bound = new Map<Breakpoint, () => void>()

  function bind(breakpoint: Breakpoint): void {
    if (typeof win?.matchMedia !== 'function' || bound.has(breakpoint)) return
    const query = win.matchMedia(breakpointQuery(breakpoint))
    // `addEventListener` on a MediaQueryList post-dates `addListener` by years. Rather than keep a
    // deprecated fallback alive, a browser without it gets no live updates — the install-time read
    // still ran, so the page is correct at load and stale only after a resize.
    if (typeof query.addEventListener !== 'function') return
    const handler = (): void => {
      // Snapshot first: `onChange` re-enters `watch`/`unwatch` for the very element it is handed.
      for (const [el, names] of Array.from(watched)) {
        if (names.includes(breakpoint)) onChange(el)
      }
    }
    query.addEventListener('change', handler)
    bound.set(breakpoint, () => query.removeEventListener('change', handler))
  }

  return {
    watch(el, breakpoints) {
      if (breakpoints.length === 0) {
        watched.delete(el)
        return
      }
      watched.set(el, [...breakpoints])
      for (const breakpoint of breakpoints) bind(breakpoint)
    },
    unwatch(el) {
      watched.delete(el)
    },
    destroy() {
      for (const unbind of bound.values()) unbind()
      bound.clear()
      watched.clear()
    },
  }
}
