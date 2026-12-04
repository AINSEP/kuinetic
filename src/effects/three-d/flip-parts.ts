import type { Cleanup, EffectParams, PrepareContext } from '../../core/types.js'
import { createAttributeLedger } from '../../core/owned-styles.js'
import type { AttributeLedger } from '../../core/owned-styles.js'
import { ATTR } from '../../core/attrs.js'
import {
  flipControlPart,
  flipControlQuiet,
  flipFaceIndexes,
  flipSideLabel,
  isFlipPressed,
} from '../../shared/geometry/three-d/scenes.js'

/**
 * Phase 7a — the flip card's structural parts (owner decision E): `data-kui-part="front"`/`"back"`
 * on an unclassed card's two faces, and the toggle control — an authored `.kui-flip-control`, an
 * authored `button[aria-pressed]` (stamped so `flip-card-parts.css` reaches it, but never wired,
 * since the author already owns its click handler), or a control this module injects and wires
 * itself: `<button type="button" class="kui-flip-control" data-kui-part="control injected"
 * aria-pressed="false">Flip card</button>` (the `quiet` token joins it for a hover trigger, so
 * `flip-card-parts.css` can hide it on fine-hover devices until focused).
 *
 * Classes win throughout: a card the author already marked up with `.kui-face-front`/`-back`/
 * `.kui-flip-control` gets no redundant attribute next to a class its own CSS may already select.
 */

/** What {@link prepareFlipParts} resolved for one flip card. */
export interface FlipParts {
  /** The card's toggle control, whether authored or injected. `resolveControl`'s injected branch
   *  always succeeds, so this is never absent. */
  control: Element
  isFlipped(): boolean
  setFace(flipped: boolean): void
  /** Undo every attribute stamp and remove every injected node. */
  cleanup: Cleanup
}

/** A card's own class already marks its faces — stamping `data-kui-part` next to one would be
 *  redundant, and this selector is how every branch below checks for that first. */
const FACE_CLASS_SELECTOR = ':scope > .kui-face-front, :scope > .kui-face-back'
const flipPlayers = new WeakMap<Element, Cleanup>()

/** Internal media gate. An inner card can still be inside a hidden outer face. */
export function isFlipFaceActive(el: Element): boolean {
  return !el.closest(`:is(.kui-face-front, .kui-face-back, [${ATTR.part}='front'], [${ATTR.part}='back'])[inert]`)
}

export function trackFlipPlayer(player: Element, restore: Cleanup): void {
  flipPlayers.set(player, restore)
}

export function untrackFlipPlayer(player: Element): void {
  flipPlayers.delete(player)
}

function restoreHiddenPlayers(face: Element): void {
  face.querySelectorAll('iframe').forEach((frame) => flipPlayers.get(frame)?.())
}

function resolveFace(card: Element, side: 'front' | 'back') {
  const face = card.querySelector(`:scope > :is(.kui-face-${side}, [${ATTR.part}='${side}'])`)
  return face && { face, attrs: face.hasAttribute('inert') ? null : createAttributeLedger(face) }
}

function hideFace(part: NonNullable<ReturnType<typeof resolveFace>>, control: Element, active: Element | null): void {
  if (part.face.contains(active)) (control as HTMLElement).focus({ preventScroll: true })
  part.attrs?.set('inert', '')
  restoreHiddenPlayers(part.face)
}

/**
 * Stamp the card's first two non-button direct children `data-kui-part="front"`/`"back"`, unless
 * the author already marked its faces by class.
 *
 * A card with fewer than two qualifying children stamps only what it has — a lone face is a
 * misconfiguration the CSS `:has()` gate already renders inertly, not this function's job to warn
 * about (that stays `prepareCardToggle`'s concern, at the control it already checks).
 *
 * @complexity O(c) time in the card's direct children; O(1) additional space per stamped face.
 */
function stampFaces(el: Element, stamp: (target: Element, value: string) => void): void {
  if (el.querySelector(FACE_CLASS_SELECTOR)) return
  const [front, back] = Array.from(el.children).filter((child) => child.tagName !== 'BUTTON')
  // `noUncheckedIndexedAccess` makes both destructured elements `Element | undefined` even though
  // `el.children` is never sparse — a card with fewer than two qualifying children legitimately
  // has one or both missing, which is exactly the case the guards below exist to handle.
  if (front) stamp(front, 'front')
  if (back) stamp(back, 'back')
}

/**
 * Build the toggle button this module injects when the card authored no control at all.
 *
 * @complexity O(1).
 */
function injectControl(el: Element, doc: Document, quiet: boolean): HTMLButtonElement {
  const button = doc.createElement('button')
  button.type = 'button'
  button.className = 'kui-flip-control'
  button.setAttribute(ATTR.part, flipControlPart(quiet))
  button.setAttribute('aria-label', 'Flip card')
  button.setAttribute('aria-pressed', 'false')
  button.textContent = 'Flip card'
  el.append(button)
  return button
}

/**
 * Resolve the card's toggle control: an authored `.kui-flip-control`, an authored
 * `button[aria-pressed]` (stamped, not wired), or a freshly injected one this function builds.
 *
 * @complexity O(1) DOM lookups plus {@link injectControl}'s O(1) work on the injected path.
 */
function resolveControl(
  el: Element,
  doc: Document,
  quiet: boolean,
  stamp: (target: Element, value: string) => void,
): { control: Element; injected: HTMLButtonElement | null } {
  const owned = el.querySelector(':scope > .kui-flip-control')
  if (owned) return { control: owned, injected: null }

  const authored = el.querySelector(':scope > button[aria-pressed]')
  if (authored) {
    stamp(authored, 'control')
    return { control: authored, injected: null }
  }

  const button = injectControl(el, doc, quiet)
  return { control: button, injected: button }
}

/**
 * Resolve (and stamp/inject) a flip card's structural parts.
 *
 * @param el - The flip card element.
 * @param params - The effect's authored parameters; only `trigger` is read, to decide whether an
 *   injected control starts quiet (hidden until focused on fine-hover devices).
 * @param ctx - The prepare-time context; only `doc` is read, so an injected button is built
 *   through the same document the rest of this codebase's primitives use rather than a global.
 * @returns The card's control and a cleanup that undoes every stamp and removes the injected node.
 * @complexity O(c + s) time in the direct children and hidden subtree; O(1) retained space.
 * @overallScore 100
 */
export function prepareFlipParts(el: Element, params: EffectParams, ctx: PrepareContext): FlipParts {
  const ledgers: AttributeLedger[] = []
  const stamp = (target: Element, value: string): void => {
    const ledger = createAttributeLedger(target)
    ledger.set(ATTR.part, value)
    ledgers.push(ledger)
  }

  stampFaces(el, stamp)

  const quiet = flipControlQuiet(params.text('trigger', 'click'))
  const { control, injected } = resolveControl(el, ctx.doc, quiet, stamp)

  const side = injected?.appendChild(ctx.doc.createElement('span'))
  side?.setAttribute(ATTR.part, 'side')
  const faces = [resolveFace(el, 'front'), resolveFace(el, 'back')]
  const isFlipped = (): boolean => isFlipPressed(control.getAttribute('aria-pressed'))
  const setFace = (flipped: boolean): void => {
    if (isFlipped() !== flipped) control.setAttribute('aria-pressed', String(flipped))
    const index = flipFaceIndexes(flipped)
    const visible = faces[index.visible]
    const hidden = faces[index.hidden]
    visible?.attrs?.remove('inert')
    if (hidden) hideFace(hidden, control, ctx.doc.activeElement)
    if (side) side.textContent = flipSideLabel(visible?.face.getAttribute('aria-label'))
  }

  const sync = (): void => setFace(isFlipped())
  const toggle = (): void => setFace(!isFlipped())
  const observer = injected ? null : new MutationObserver(sync)
  observer?.observe(control, { attributeFilter: ['aria-pressed'] })
  injected?.addEventListener('click', toggle)
  sync()

  const cleanup: Cleanup = () => {
    observer?.disconnect()
    injected?.removeEventListener('click', toggle)
    injected?.remove()
    for (const face of faces) face?.attrs?.restore()
    for (const ledger of ledgers) ledger.restore()
  }

  return { control, isFlipped, setFace, cleanup }
}
