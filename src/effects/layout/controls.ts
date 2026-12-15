import type { PrepareContext } from '../../core/effect-context.js'
import { createAttributeLedger } from '../../core/owned-styles.js'
import type { Cleanup, EffectParams, EffectSpec } from '../../core/types.js'
import { shuffledOrder } from '../../shared/layout/flip.js'
import { bindControl, delegateControls, queryDeckControls } from '../step-index.js'

export type FlipControlMode = 'flip-filter' | 'flip-sort' | 'flip-shuffle'

export function flipControlMode(spec: EffectSpec): FlipControlMode | undefined {
  if (!spec.params.controls?.trim()) return
  const name = spec.name
  if (name === 'flip-filter' || name === 'flip-sort' || name === 'flip-shuffle') return name
}

export function shuffleChildren(el: Element): void {
  const children = [...el.children]
  if (children.length < 2) return
  for (const index of shuffledOrder(children.length, Math.random)) el.appendChild(children[index]!)
}

function numericKey(el: Element, by: string): number {
  const value = el.getAttribute(by)?.trim()
  return value ? Number(value) : NaN
}

function compareKeys(a: number, b: number, direction: number): number {
  if (!Number.isFinite(a)) return Number.isFinite(b) ? 1 : 0
  if (!Number.isFinite(b)) return -1
  return direction * (a - b)
}

function sortChildren(el: Element, by: string, value: string): void {
  if (value !== 'asc' && value !== 'desc') return
  const direction = value === 'asc' ? 1 : -1
  const children = [...el.children]
  const sorted = children.map((child) => ({ child, key: numericKey(child, by) }))
    .sort((a, b) => compareKeys(a.key, b.key, direction))
  if (sorted.every(({ child }, index) => child === children[index])) return
  for (const { child } of sorted) el.appendChild(child)
}

function attributesFor(el: Element, ledgers: Map<Element, ReturnType<typeof createAttributeLedger>>) {
  const existing = ledgers.get(el)
  if (existing) return existing
  const ledger = createAttributeLedger(el)
  ledgers.set(el, ledger)
  return ledger
}

function filterChildren(
  el: Element,
  by: string,
  value: string,
  hidden: Map<Element, ReturnType<typeof createAttributeLedger>>,
): void {
  const children = new Set(el.children)
  const excludes = (child: Element): boolean => value !== '' && child.getAttribute(by) !== value
  for (const [child, ledger] of hidden) {
    if (children.has(child) && excludes(child)) continue
    ledger.restore()
    hidden.delete(child)
  }
  for (const child of children) {
    if (!excludes(child) || child.matches('[hidden]:not([hidden="until-found" i])')) continue
    const attrs = attributesFor(child, hidden)
    attrs.set('hidden', '')
    attrs.set('data-kui-filtered', '')
  }
}

export function prepareFlipControls(el: Element, params: EffectParams, ctx: PrepareContext, mode: FlipControlMode): Cleanup {
  const by = params.text('by').trim()
  if (!by && mode !== 'flip-shuffle') {
    ctx.warn(`${mode} controls: needs by: with the item attribute to read`)
    return () => {}
  }
  const hidden = new Map<Element, ReturnType<typeof createAttributeLedger>>()
  const pressed = new Map<Element, ReturnType<typeof createAttributeLedger>>()
  const group = bindControl({ el, params, ctx, label: mode }, 'controls', (button) => {
    if (!button.matches('button:enabled')) return
    const value = button.getAttribute('value')
    if (mode === 'flip-shuffle' && value === null) {
      shuffleChildren(el)
      return
    }
    if (value === null) return
    if (mode === 'flip-sort') {
      sortChildren(el, by, value)
      return
    }
    if (!by) return
    filterChildren(el, by, value, hidden)
    for (const control of queryDeckControls(el, ctx, group!.selector)) {
      if (control.matches('button[value]')) attributesFor(control, pressed).set('aria-pressed', String(control === button))
    }
  })
  const unbind = delegateControls({ el, ctx, groups: group ? [group] : [] })
  return () => {
    unbind()
    for (const ledger of hidden.values()) ledger.restore()
    for (const ledger of pressed.values()) ledger.restore()
  }
}
