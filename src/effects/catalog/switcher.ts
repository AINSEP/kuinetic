import { ATTR } from '../../core/attrs.js'
import type { PrepareContext } from '../../core/effect-context.js'
import { deferPrepare } from '../../core/instances.js'
import { createAttributeLedger } from '../../core/owned-styles.js'
import type { Registry } from '../../core/registry.js'
import type { Cleanup, EffectParams, Primitive } from '../../core/types.js'
import { withTimingContract } from '../shared.js'
import { cycleOpen } from './discrete.js'
import {
  SWITCHER_CHOICE_SELECTOR as CHOICE,
  SWITCHER_DESCRIPTOR,
  SWITCHER_PRESET_DESCRIPTORS,
  switcherAttributeChanges,
  switcherCaption,
  switcherPressed,
  switcherReplayDeclaration,
} from '../../shared/transitions/switcher.js'
import { presetFromDescriptor } from './descriptor-bindings.js'
import { resolveSwapAttribute } from './view-transitions.js'
import { cloneParameters } from '../../core/descriptor-bindings.js'

type Choices = Map<HTMLButtonElement, ReturnType<typeof createAttributeLedger>>

function mark(el: Element, choices: Choices, value: string | null, active?: HTMLButtonElement): void {
  const buttons = [...el.querySelectorAll<HTMLButtonElement>(CHOICE)]
  const pressed = switcherPressed(buttons.map(button => button.value), value, active ? buttons.indexOf(active) : undefined)
  buttons.forEach((button, index) => {
    if (!choices.has(button)) choices.set(button, createAttributeLedger(button))
    choices.get(button)!.set('aria-pressed', String(pressed[index]))
  })
}

function find(el: Element, selector: string, ctx: PrepareContext): Element | null {
  try {
    return (el.getRootNode() as ParentNode).querySelector(selector)
  } catch {
    ctx.warn(`switcher cannot use selector "${selector}"`)
    return null
  }
}

/** Finish the old discrete close before replacing its CSS and opening with the new effect. */
function reopenPanel(stage: Element, open: () => void): void {
  if (stage.hasAttribute('data-open')) cycleOpen(stage)
  stage.getBoundingClientRect()
  const closing = stage.getAnimations?.().find((animation) =>
    'transitionProperty' in animation && animation.transitionProperty === 'display',
  )
  if (closing) void closing.finished.then(open, open)
  else open()
}

function bindReplayButton(button: HTMLButtonElement, selector: string, ctx: PrepareContext): Cleanup {
  const replay = (): void => {
    if (button.disabled) return
    let stages: NodeListOf<Element>
    try {
      stages = (button.getRootNode() as ParentNode).querySelectorAll(selector)
    } catch {
      ctx.warn(`switcher cannot use selector "${selector}"`)
      return
    }
    for (const stage of stages) {
      const declaration = switcherReplayDeclaration(stage.getAttribute(ATTR.source), stage === button)
      if (declaration !== null) ctx.replay?.(stage, declaration)
    }
  }
  button.addEventListener('click', replay)
  return () => button.removeEventListener('click', replay)
}

// Only the latest choice may replay after a pending close transition.
function switcherReplay(stage: Element, ctx: PrepareContext, options: {
  reopen: boolean
  sharesRoot: () => boolean
  printValue: (value: string) => void
}) {
  const { reopen, sharesRoot, printValue } = options
  let revision = 0
  return {
    apply(value: string): void {
      if (!reopen) {
        ctx.replay?.(stage, value)
        printValue(value)
        return
      }
      const current = ++revision
      reopenPanel(stage, () => {
        if (current !== revision || !sharesRoot()) return
        ctx.replay?.(stage, value)
        stage.getBoundingClientRect()
        cycleOpen(stage)
        printValue(value)
      })
    },
    invalidate(): void { revision++ },
  }
}

function prepareSwitcher(el: Element, params: EffectParams, ctx: PrepareContext): Cleanup {
  if (el.matches('button:not([value])')) {
    return bindReplayButton(el as HTMLButtonElement, params.text('stage'), ctx)
  }
  const stage = find(el, params.text('stage'), ctx)
  if (!stage || stage === el) {
    ctx.warn('switcher needs a separate stage: selector')
    return () => {}
  }
  const attributeOnly = !!params.text('attribute')
  const attribute = attributeOnly ? resolveSwapAttribute(params, ctx) : ATTR.source
  if (!attribute) return () => {}
  const print = params.text('print')
  const caption = print ? find(el, print, ctx) : null
  const originalCaption = caption && caption.textContent
  const reopen = !attributeOnly && params.is('reopen')
  const choices: Choices = new Map()
  const sharesRoot = (): boolean => stage.getRootNode() === el.getRootNode()
  function printValue(value: string | null): void {
    const line = switcherCaption(attribute!, value)
    if (caption && line !== null) caption.textContent = line
  }

  const replay = switcherReplay(stage, ctx, { reopen, sharesRoot, printValue })
  const apply = (button: HTMLButtonElement): void => {
    const value = button.value
    mark(el, choices, value, button)
    if (attributeOnly) {
      if (switcherAttributeChanges(stage.getAttribute(attribute), value)) stage.setAttribute(attribute, value)
      printValue(value)
      return
    }
    replay.apply(value)
  }

  const choose = (event: Event): void => {
    const button = (event.target as Element | null)?.closest?.<HTMLButtonElement>(CHOICE)
    if (button && el.contains(button) && !button.disabled && sharesRoot()) apply(button)
  }
  const initial = stage.getAttribute(attribute)
  mark(el, choices, initial)
  printValue(initial)
  el.addEventListener('click', choose)
  return () => {
    replay.invalidate()
    el.removeEventListener('click', choose)
    for (const attrs of choices.values()) attrs.restore()
    if (caption) caption.textContent = originalCaption
  }
}

const SWITCHER: Primitive = {
  id: SWITCHER_DESCRIPTOR.id, renderer: 'javascript', channels: [...SWITCHER_DESCRIPTOR.channels],
  parameters: cloneParameters(SWITCHER_DESCRIPTOR.parameters),
  supportedTimelines: [...SWITCHER_DESCRIPTOR.timelines!], supportedActivations: [...SWITCHER_DESCRIPTOR.activations!], defaultActivation: 'load',
  reducedMotion: SWITCHER_DESCRIPTOR.reducedMotion!, perfClass: SWITCHER_DESCRIPTOR.perfClass!,
  prepare: withTimingContract('switcher', { because: 'it selects a declaration rather than animating' }, deferPrepare(prepareSwitcher)),
}

export function registerSwitcher(registry: Registry): Registry {
  return registry.registerPrimitive(SWITCHER).registerPresets(SWITCHER_PRESET_DESCRIPTORS.map(presetFromDescriptor))
}
