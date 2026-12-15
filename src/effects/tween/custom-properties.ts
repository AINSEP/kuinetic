import type { Cleanup } from '../../core/types.js'
import { tweenNumeric } from '../../shared/tween/properties.js'
import type { PropertyTrack } from './css-properties.js'
import type { TweenKeyframeRule } from './css.js'

type SheetRoot = Document | ShadowRoot

function sheetRoot(el: Element): SheetRoot {
  const root = el.getRootNode()
  return 'host' in root ? root as ShadowRoot : el.ownerDocument
}

// A page may already declare @property. JS registration would take precedence over it.
function declaresProperty(rules: CSSRuleList, name: string): boolean {
  return Array.from(rules).some((rule) => {
    if ('syntax' in rule) return (rule as CSSPropertyRule).name === name
    if ('cssRules' in rule) return declaresProperty((rule as CSSGroupingRule).cssRules, name)
    if ('styleSheet' in rule) return hasRegistration((rule as CSSImportRule).styleSheet, name)
    return false
  })
}

function hasRegistration(sheet: CSSStyleSheet | null, name: string): boolean {
  try {
    return sheet !== null && declaresProperty(sheet.cssRules, name)
  } catch {
    // Skip unreadable sheets so other sheets can still supply an author registration.
    return false
  }
}

function authorRegistered(root: SheetRoot, name: string): boolean {
  return [...Array.from(root.styleSheets ?? []), ...(root.adoptedStyleSheets ?? [])]
    .some((sheet) => hasRegistration(sheet, name))
}

const attempted = new WeakMap<Document, Set<string>>()

function propertyDefinition(values: string[], css: typeof CSS): Omit<PropertyDefinition, 'name' | 'inherits'> {
  const number = /^[-+]?(?:\d*\.\d+|\d+)(?:e[-+]?\d+)?$/i
  if (values.every((value) => number.test(value))) return { syntax: '<number>', initialValue: '0' }
  if (values.every((value) => /^[-+.\d]/.test(value) && css.supports?.('left', value))) {
    return { syntax: '<length-percentage>', initialValue: '0px' }
  }
  // Both probes also accept non-scalar values such as axis rotations and delay lists.
  if (values.every((value) => tweenNumeric(value)?.unit)) {
    if (values.every((value) => css.supports?.('rotate', value))) return { syntax: '<angle>', initialValue: '0deg' }
    if (values.every((value) => css.supports?.('animation-delay', value))) return { syntax: '<time>', initialValue: '0s' }
  }
  if (values.every((value) => !value.includes('var(') && css.supports?.('color', value))) {
    return { syntax: '<color>', initialValue: 'transparent' }
  }
  return { syntax: '*' }
}

/** Preserve author registrations and use a discrete token stream when a type cannot be inferred. */
export function registerCustomTweenProperty(el: Element, { property, values }: PropertyTrack): void {
  const doc = el.ownerDocument
  const css = (doc.defaultView as (Window & typeof globalThis) | null)?.CSS
  if (typeof css?.registerProperty !== 'function') return

  let names = attempted.get(doc)
  if (!names) {
    names = new Set()
    attempted.set(doc, names)
  }
  if (names.has(property)) return
  names.add(property)
  const root = sheetRoot(el)
  if (authorRegistered(doc, property) || (root !== doc && authorRegistered(root, property))) return

  try {
    css.registerProperty({ name: property, inherits: true, ...propertyDefinition(values, css) })
  } catch {
    // The page may have registered it through JS already. CSS still supplies playback.
  }
}

interface RuleSheet {
  sheet: CSSStyleSheet
  rules: Map<string, { rule: CSSRule; users: number }>
}

const rootSheets = new WeakMap<SheetRoot, RuleSheet>()

/** Install runtime keyframes through CSSOM, with one sheet per document or shadow root. */
export function adoptTweenRule(el: Element, { name, css }: TweenKeyframeRule): Cleanup | undefined {
  const root = sheetRoot(el)
  const Sheet = (el.ownerDocument.defaultView as (Window & typeof globalThis) | null)?.CSSStyleSheet
  if (!Sheet || !('adoptedStyleSheets' in root)) return

  try {
    const installed = rootSheets.get(root) ?? { sheet: new Sheet(), rules: new Map() }
    const { sheet, rules } = installed
    let entry = rules.get(name)
    if (!entry) {
      const index = sheet.insertRule(css, sheet.cssRules.length)
      entry = { rule: sheet.cssRules[index]!, users: 0 }
      rules.set(name, entry)
    }
    if (!rootSheets.has(root)) {
      root.adoptedStyleSheets = [...root.adoptedStyleSheets, sheet]
      rootSheets.set(root, installed)
    }
    entry.users++
    return () => releaseRule(root, installed, name)
  } catch {
    // Old engines and stylesheet polyfills may expose the APIs without supporting construction.
    return undefined
  }
}

function releaseRule(root: SheetRoot, { sheet, rules }: RuleSheet, name: string): void {
  const entry = rules.get(name)!
  if (--entry.users !== 0) return
  const index = Array.from(sheet.cssRules).indexOf(entry.rule)
  if (index >= 0) sheet.deleteRule(index)
  rules.delete(name)
  if (rules.size !== 0) return
  root.adoptedStyleSheets = root.adoptedStyleSheets.filter((adopted) => adopted !== sheet)
  rootSheets.delete(root)
}
