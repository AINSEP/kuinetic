import type { Cleanup } from '../../core/types.js'
import { tweenPropertySlot, tweenStops } from '../../shared/tween/tracks.js'
import type { PropertyTrack } from './css-properties.js'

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
    // A cross-origin sheet can contain a registration that CSSOM cannot expose.
    return true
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

function insertKeyframes(sheet: CSSStyleSheet, track: PropertyTrack): CSSRule {
  const frames = tweenStops(track.kind).flatMap(({ at, values }) => {
    if (values === null) return []
    const selector = typeof at === 'number' ? `${at}%` : at
    return [`${selector} { ${track.property}: var(${tweenPropertySlot(track.name, values)}); }`]
  })
  const index = sheet.insertRule(`@keyframes ${track.name} { ${frames.join(' ')} }`, sheet.cssRules.length)
  return sheet.cssRules[index]!
}

/** Keep arbitrary names on the CSS timeline through CSSOM, with one sheet per document or shadow root. */
export function adoptCustomTweenRule(el: Element, track: PropertyTrack): Cleanup | undefined {
  const root = sheetRoot(el)
  const Sheet = (el.ownerDocument.defaultView as (Window & typeof globalThis) | null)?.CSSStyleSheet
  if (!Sheet || !('adoptedStyleSheets' in root)) return

  try {
    const installed = rootSheets.get(root) ?? { sheet: new Sheet(), rules: new Map() }
    const { sheet, rules } = installed
    let entry = rules.get(track.name)
    if (!entry) {
      entry = { rule: insertKeyframes(sheet, track), users: 0 }
      rules.set(track.name, entry)
    }
    if (!rootSheets.has(root)) {
      root.adoptedStyleSheets = [...root.adoptedStyleSheets, sheet]
      rootSheets.set(root, installed)
    }
    entry.users++
    return () => releaseRule(root, installed, track.name)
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
