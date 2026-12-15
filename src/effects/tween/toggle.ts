import type { PrepareContext } from '../../core/effect-context.js'
import type { Cleanup } from '../../core/types.js'
import { TWEEN_PROPERTIES } from './properties.js'
import type { TweenGroup } from './properties.js'

export function toggleProperty(group: TweenGroup): string {
  return group === 'background' ? 'background-color' : group
}

/** Build the same grouped destination as tween.css; O(p) time and space. */
function destination(group: TweenGroup): string {
  const value = (key: string): string => `var(--kui-tween-${key}, ${TWEEN_PROPERTIES[key]!.spec.default})`
  if (group === 'translate') return ['x', 'y', 'z'].map(value).join(' ')
  if (group === 'scale') return ['scale-x', 'scale-y'].map((key) => `var(--kui-tween-${key}, ${value('scale')})`).join(' ')
  if (group === 'filter') return Object.entries(TWEEN_PROPERTIES).filter(([, p]) => p.group === group)
    .map(([key]) => `${key}(${value(key)})`).join(' ')
  return value(toggleProperty(group))
}

interface ToggleDestination {
  property: string
  to: string
}

/** Clicks write the available destinations or release to the current stylesheet. */
export function prepareToggle(
  el: Element,
  groups: readonly TweenGroup[],
  ctx: PrepareContext,
  { properties, blocked }: { properties: ToggleDestination[]; blocked?: () => ReadonlySet<string> },
): Cleanup {
  const states = groups.map((group) => {
    const property = toggleProperty(group)
    return { property, to: destination(group) }
  })
  states.push(...properties)
  let active: ToggleDestination[] = []
  const toggle = (): void => {
    if (active.length > 0) {
      for (const { property } of active) ctx.style.set(property, ctx.style.peek(property)!)
      active = []
      return
    }
    const skip = blocked?.()
    active = states.filter(({ property }) => !skip?.has(property))
    for (const { property, to } of active) ctx.style.set(property, to)
  }
  el.addEventListener('click', toggle)
  return () => el.removeEventListener('click', toggle)
}
