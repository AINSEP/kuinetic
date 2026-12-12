import type { PrepareContext } from '../../core/effect-context.js'
import type { EffectVariant, ParameterSchema } from '../../core/types.js'
import { decimalNumber } from '../../shared/params.js'
import { splitTopLevel } from '../../shared/parse.js'
import type { TweenRead } from '../../shared/tween/model.js'
import { TWEEN_VOCABULARY, tweenValue } from '../../shared/tween/properties.js'
import type { TweenDelta, TweenGroup } from '../../shared/tween/properties.js'

interface RelativeSlot {
  key: string
  property: string
  delta: TweenDelta
}

export function relativeSlots(read: TweenRead, schema: ParameterSchema): RelativeSlot[] {
  return [...read.relative].flatMap(([key, delta]) => {
    // Apply a uniform scale offset to each current axis unless the author overrode it.
    const keys = key === 'scale'
      ? ['scale-x', 'scale-y'].filter((axis) => read.params[axis] === undefined && !read.relative.has(axis))
      : [key]
    return keys.map((key) => ({ key, delta, property: schema[key]!.cssProperty! }))
  })
}

/** Keep these tracks absent until the style read so even a from-keyframe cannot mask the base. */
export function gateRelativeTracks(variant: EffectVariant, groups: TweenGroup[], slots: RelativeSlot[]): void {
  if (slots.length === 0) return
  variant.keyframeGates = Object.fromEntries(slots.map(({ key }) => {
    const name = variant.keyframes![groups.indexOf(TWEEN_VOCABULARY[key]!.group)]!
    const gate = `--${name}-ready`
    // An inline `none` keeps a nested tween from inheriting an active ancestor's gate.
    variant.params![gate] = 'none'
    variant.schema![gate] = { type: 'keyword', keywords: ['none'], default: 'none', cssProperty: gate }
    return [name, gate]
  }))
}

function filterValue(key: string, rendered: string, identity: string): string | undefined {
  const prefix = `${key}(`
  const functions = splitTopLevel(rendered, ' ').filter((part) => part.startsWith(prefix))
  if (functions.length > 1) return undefined
  return functions[0]?.slice(prefix.length, -1) ?? identity
}

function rotateValue(rendered: string): string | undefined {
  const parts = splitTopLevel(rendered, ' ')
  const axis = parts.slice(0, -1).join(' ')
  return axis === '' || axis === 'z' || axis === '0 0 1' ? parts.at(-1) : undefined
}

function currentValue(key: string, style: CSSStyleDeclaration): string | undefined {
  const { group, identity } = TWEEN_VOCABULARY[key]!
  const rendered = style.getPropertyValue(group).trim()
  if (rendered === '' || rendered === 'none') return identity
  if (group === 'translate') return splitTopLevel(rendered, ' ')[['x', 'y', 'z'].indexOf(key)] ?? identity
  if (group === 'scale') {
    const [x, y = x] = splitTopLevel(rendered, ' ')
    return key === 'scale-y' ? y : x
  }
  if (group === 'rotate') return rotateValue(rendered)
  if (group === 'filter') return filterValue(key, rendered, identity)
  return rendered
}

function addDelta(base: string, { operator, amount }: TweenDelta): string {
  const unit = amount.replace(/^[\d.]+/, '')
  const magnitude = Number(base.slice(0, base.length - unit.length))
  if (base.toLowerCase().endsWith(unit.toLowerCase()) && Number.isFinite(magnitude)) {
    const offset = Number.parseFloat(amount)
    const sum = String(operator === '+' ? magnitude + offset : magnitude - offset)
    return `${decimalNumber(sum) ?? sum}${unit}`
  }
  // CSS can combine dimensions (e.g. percent plus pixels) in the property's own reference box.
  return `calc(${base} ${operator} ${amount})`
}

/** Read the live style before writing any endpoints, then let the existing CSS tracks play. */
export function resolveRelative(el: Element, slots: RelativeSlot[], ctx: PrepareContext): void {
  if (slots.length === 0) return
  const style = ctx.win.getComputedStyle(el)
  const values = slots.map(({ key, delta }) => {
    const current = currentValue(key, style)
    const base = current === undefined ? undefined : tweenValue(key, current, () => {})
    if (base !== undefined) return tweenValue(key, addDelta(base, delta), ctx.warn) ?? base
    ctx.warn(`parameter "${key}": cannot resolve a relative tween from the current ${TWEEN_VOCABULARY[key]!.group}`)
    return 'initial'
  })
  slots.forEach(({ property }, index) => ctx.style.set(property, values[index]!))
}
