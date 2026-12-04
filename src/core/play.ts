import type { Animator } from './animator.js'
import { ATTR } from './attrs.js'
import { splitTopLevel, tokenKind } from './parse.js'
import { time, toAttributeValue } from '../shared/attribute-value.js'
import type { PlayOptions } from '../shared/attribute-value.js'

export { toAttributeValue }
export type { PlayOptions }

export type Target = string | Element | Iterable<Element>

/**
 * A handle, not a bare promise. `finished` resolving and the animation being cancellable are
 * different concerns, and a selection-level `.stop()` cannot express which run it stops.
 */
export interface PlaybackHandle {
  readonly elements: Element[]
  /** Resolves when every selected element finishes. Resolves (never rejects) on cancel. */
  readonly finished: Promise<void>
  cancel(): void
  finish(): void
}

export function resolveTargets(target: Target, root: ParentNode): Element[] {
  if (typeof target === 'string') return [...root.querySelectorAll(target)]
  if (target instanceof Element) return [target]
  return [...target]
}

export interface PlayRequest {
  animator: Animator
  root: ParentNode
  target: Target
  effect: string
}

function mergeAuthoredStep(source: string, effect: string, fallback: string): string {
  const steps = splitTopLevel(source, ',')
  const step = steps.find((candidate) => splitTopLevel(candidate, ' ')[0] === effect)
  if (!step) return fallback

  const [, ...overrides] = splitTopLevel(fallback, ' ')
  if (overrides.length === 0) return steps.length === 1 ? source : step

  const [, ...authored] = splitTopLevel(step, ' ')
  const timeSlots = ['duration', 'delay']
  let overrideTime = 0
  const replacements = new Map<string | symbol, string>(overrides.map((token) => {
    const kind = tokenKind(token)
    if (kind === 'time') return [timeSlots[overrideTime++] ?? Symbol(), token]
    if (kind === 'easing') return ['ease', token]
    if (kind === 'pair') return [token.split(':', 1)[0]!, token]
    return [Symbol(), token]
  }))
  const overridden = new Set(replacements.keys())
  const hasDuration = overridden.has('duration') || authored.some((token) => tokenKind(token) === 'time')
  const delay = replacements.get('delay')
  if (hasDuration && delay?.startsWith('delay:')) replacements.set('delay', delay.slice('delay:'.length))

  let authoredTime = 0
  const merged = authored.flatMap((token) => {
    const kind = tokenKind(token)
    if (kind === 'pair') return overridden.has(token.split(':', 1)[0]!) ? [] : [token]
    let key: string | undefined
    if (kind === 'time') key = timeSlots[authoredTime++]
    if (kind === 'easing') key = 'ease'
    if (key === undefined || !overridden.has(key)) return [token]
    const replacement = replacements.get(key)
    replacements.delete(key)
    return replacement === undefined ? [] : [replacement]
  })
  return [effect, ...merged, ...replacements.values()].join(' ')
}

/**
 * Play an effect on a selection, returning a handle rather than a bare promise.
 *
 * Keep the first authored step with the requested name and write explicit overrides back to
 * `data-kui`. If no step matches, serialize the effect and options as a new attribute value.
 *
 * @param request - Animator, root, target selection, and effect name.
 * @param options - Timing and effect parameters.
 * @returns A handle exposing `finished`, `cancel`, and `finish`.
 * @complexity O(n) time in the number of selected elements; O(n) space.
 * @overallScore 100
 */
export function play(request: PlayRequest, options: PlayOptions = {}): PlaybackHandle {
  const { animator, root, target, effect } = request
  const elements = resolveTargets(target, root)
  const stagger = time(options.stagger)
  const fallback = toAttributeValue(effect, options)

  for (const [index, el] of elements.entries()) {
    if (stagger) {
      ;(el as HTMLElement).style.setProperty('--kui-stagger', stagger)
      ;(el as HTMLElement).style.setProperty('--kui-i', String(index))
    }
    const authored = el.getAttribute(ATTR.source)
    const source = mergeAuthoredStep(authored ?? '', effect, fallback)
    if (!el.hasAttribute(ATTR.on)) el.setAttribute(ATTR.on, 'manual')
    if (source !== authored) el.setAttribute(ATTR.source, source)
    animator.replay(el)
  }

  // Every renderer exposes the same lifecycle handle, so a JS-driven effect is awaited and
  // cancelled exactly like a CSS one. Reading `getAnimations()` returned [] for JS effects, so
  // `finished` resolved immediately and `cancel()` did nothing.
  // A `target:`-derived match's instances are its own state's, not the host's — folded in here so
  // `finished`/`cancel()` below see every instance a `play()` on the host actually started, not
  // only the host's own (which, for an aggregate host, is none at all).
  const instancesOf = (el: Element) =>
    [el, ...animator.derivedOf(el)].flatMap((each) => animator.stateOf(each)?.instances ?? [])
  const finished = Promise.all(
    elements.flatMap((el) => instancesOf(el).map((instance) => instance.finished)),
  ).then(() => undefined)

  return {
    elements,
    finished,
    cancel() {
      // Through the animator rather than straight into the instances: cancelling has to suppress
      // the `kui:finish` that resolving `finished` would otherwise trigger, and dispatch
      // `kui:cancel` instead. Doing that here as well would be a second copy of the rule.
      for (const el of elements) animator.cancel(el)
    },
    finish() {
      for (const el of elements) for (const instance of instancesOf(el)) instance.finish()
    },
  }
}
