import type { PrepareContext } from '../../core/effect-context.js'
import { watchElementSize } from '../../core/element-size.js'
import { deferPrepare } from '../../core/instances.js'
import { effectDurationMs } from '../../core/js-params.js'
import { createAttributeLedger, createStyleLedger } from '../../core/owned-styles.js'
import type { Registry } from '../../core/registry.js'
import type { Cleanup, EffectParams, Primitive } from '../../core/types.js'
import { withTimingContract } from '../shared.js'
import {
  CURTAIN_DESCRIPTOR,
  CURTAIN_PRESET_DESCRIPTORS,
  curtainDestination,
  curtainNextUnderfilled,
  curtainOrigin,
  curtainPixelGrid,
} from '../../shared/transitions/curtain.js'
import { presetFromDescriptor } from './descriptor-bindings.js'
import { reserveSwap, swapOwners, resolveSwapAttribute, resolveSwapTarget, resolveSwapValues } from './view-transitions.js'
import { cloneParameters } from '../../core/descriptor-bindings.js'

interface Request {
  owner: object
  attribute: string
  value: string | null
  color: string
  cover: string
  reveal: string
  scope: boolean
  x: number
  y: number
  duration: number
  committed: boolean
  onCommit: () => void
}

const coordinators = new WeakMap<Element, ReturnType<typeof coordinator>>()

function prepareScenes(target: Element, selector: string, values: string[], ctx: PrepareContext) {
  let children: Element[]
  try {
    children = [...target.children].filter(child => child.matches(selector))
  } catch {
    ctx.warn(`curtain scenes:"${selector}" is not a valid selector`)
    return
  }
  if (!children.length || children.length !== values.length || new Set(values).size !== values.length) {
    ctx.warn('curtain scenes: needs one direct child per distinct values: entry')
    return
  }
  const scenes = children.map(createAttributeLedger)
  return {
    update(value: string | null) {
      const selected = values.indexOf(value ?? '')
      if (selected < 0) return
      scenes.forEach((scene, index) => index === selected ? scene.remove('hidden') : scene.set('hidden', ''))
    },
    restore: () => scenes.forEach(scene => scene.restore()),
  }
}

function pixelGrid(panel: HTMLElement, rect: { width: number; height: number }, ctx: PrepareContext): void {
  const grid = panel.appendChild(ctx.doc.createElement('div'))
  grid.className = 'kui-curtain-pixels'
  const { columns, rows, delays } = curtainPixelGrid(rect.width, rect.height)
  grid.style.gridTemplateColumns = `repeat(${columns}, 1fr)`
  grid.style.gridTemplateRows = `repeat(${rows}, 1fr)`
  for (const delay of delays) {
    const tile = grid.appendChild(ctx.doc.createElement('span'))
    tile.style.setProperty('--kui-pixel-delay', String(delay))
  }
}

function createCurtainPanel(target: Element, ctx: PrepareContext) {
  const panel = ctx.doc.createElement('div')
  panel.className = 'kui-curtain-panel'
  panel.setAttribute('inert', '')
  panel.setAttribute('aria-hidden', 'true')
  for (let i = 0; i < 12; i++) {
    const piece = panel.appendChild(ctx.doc.createElement('i'))
    piece.style.setProperty('--kui-piece', String(i))
  }
  const styles = createStyleLedger(target)

  function mountPanel(scope: boolean): void {
    if (scope && ctx.win.getComputedStyle(target).position === 'static') styles.set('position', 'relative')
    panel.dataset.scope = String(scope)
    if (scope) panel.removeAttribute('popover')
    else panel.setAttribute('popover', 'manual')
    const container = scope ? target : ctx.doc.body
    container.appendChild(panel)
    if (!scope && typeof panel.showPopover === 'function') panel.showPopover()
  }

  function geometry(request: Request, finish: Cleanup): Cleanup | undefined {
    const rect = request.scope ? target.getBoundingClientRect() : { left: 0, top: 0, width: ctx.win.innerWidth, height: ctx.win.innerHeight }
    const origin = curtainOrigin({ x: request.x, y: request.y }, rect)
    panel.style.setProperty('--kui-curtain-x', `${origin.x * 100}%`)
    panel.style.setProperty('--kui-curtain-y', `${origin.y * 100}%`)
    panel.style.setProperty('--kui-curtain-radius', `${origin.radius}%`)
    if (request.cover === 'pixels' || request.reveal === 'pixels') {
      pixelGrid(panel, rect, ctx)
      const size = () => request.scope ? [target.clientWidth, target.clientHeight] : [ctx.win.innerWidth, ctx.win.innerHeight]
      const [width, height] = size()
      const watch = watchElementSize(ctx.win, () => {
        const [nextWidth, nextHeight] = size()
        if (nextWidth !== width || nextHeight !== height) finish()
      })
      if (request.scope) watch.observe(target)
      return watch.disconnect
    }
  }
  return { panel, styles, mountPanel, geometry }
}

type SceneBindings = Map<string, NonNullable<ReturnType<typeof prepareScenes>>>

function applyCurtainRequest(target: Element, request: Request, sceneBindings: SceneBindings): void {
  if (request.value === null) target.removeAttribute(request.attribute)
  else target.setAttribute(request.attribute, request.value)
  sceneBindings.get(request.attribute)?.update(request.value)
  request.onCommit()
}

// The phase callbacks share this target's owned node and cancellation state.
function curtainPhases(target: Element, ctx: PrepareContext, owned: ReturnType<typeof createCurtainPanel>, sceneBindings: SceneBindings) {
  const { panel } = owned
  let active: Request | undefined
  let timer = 0
  let stopSize: Cleanup | undefined
  const observer = new MutationObserver(() => cancel())

  function cancel(): void {
    ctx.win.clearTimeout(timer)
    stopSize?.()
    stopSize = undefined
    panel.querySelector('.kui-curtain-pixels')?.remove()
    observer.disconnect()
    active = undefined
    panel.remove()
  }
  function commit(request: Request): void {
    if (request.committed) return
    request.committed = true
    applyCurtainRequest(target, request, sceneBindings)
    observer.takeRecords()
  }
  function finish(): void {
    if (active) commit(active)
    cancel()
  }
  function phase(request: Request, name: 'cover' | 'reveal'): void {
    panel.dataset.shape = request[name]
    panel.dataset.phase = name
    timer = ctx.win.setTimeout(() => {
      if (name === 'reveal') { cancel(); return }
      stopSize?.()
      commit(request)
      phase(request, 'reveal')
    }, request.duration + 34)
  }
  function start(request: Request): void {
    active = request
    if (ctx.doc.hidden || ctx.reducedMotion || request.duration === 0) { finish(); return }
    owned.mountPanel(request.scope)
    panel.style.setProperty('--kui-curtain-color', request.color)
    panel.style.setProperty('--kui-curtain-duration', `${request.duration}ms`)
    const stopWatching = owned.geometry(request, finish)
    if (stopWatching) stopSize = stopWatching
    observer.observe(target, { attributes: true, attributeFilter: [request.attribute] })
    phase(request, 'cover')
  }
  return { pending: () => active, start, finish, cancel }
}

// One panel per target; controls own registrations, never one another's requests.
function coordinator(target: Element, ctx: PrepareContext) {
  const owned = createCurtainPanel(target, ctx)
  const sceneBindings: SceneBindings = new Map()
  const phases = curtainPhases(target, ctx, owned, sceneBindings)
  let users = 0
  swapOwners.set(target, { version: 0, cancel: phases.cancel })
  const quiet = (): void => {
    if (ctx.doc.hidden) phases.finish()
  }
  ctx.doc.addEventListener('visibilitychange', quiet)
  return {
    pending: phases.pending,
    start: phases.start,
    registerScenes(attribute: string, selector: string, values: string[]) {
      if (!selector || sceneBindings.has(attribute)) return
      const binding = prepareScenes(target, selector, values, ctx)
      if (!binding) return
      binding.update(target.getAttribute(attribute))
      sceneBindings.set(attribute, binding)
    },
    register() {
      users++
      const owner = {}
      return { owner, release() {
        if (phases.pending()?.owner === owner) phases.cancel()
        if (--users > 0) return
        phases.cancel()
        owned.styles.restore()
        sceneBindings.forEach(binding => binding.restore())
        ctx.doc.removeEventListener('visibilitychange', quiet)
        swapOwners.delete(target)
        coordinators.delete(target)
      } }
    },
  }
}

function prepareCurtain(el: Element, params: EffectParams, ctx: PrepareContext): Cleanup {
  const target = resolveSwapTarget(el, params, ctx)
  const attribute = resolveSwapAttribute(params, ctx)
  const keyed = resolveSwapValues(params, ctx, true)
  if (!target || !attribute || !keyed) return () => {}
  if (curtainNextUnderfilled(keyed)) {
    ctx.warn('curtain value:next needs at least two values')
    return () => {}
  }
  const colors = new Map(params.text('colors', '').split(/\s+/).filter(Boolean).map(pair => {
    const at = pair.indexOf('=')
    return [pair.slice(0, at), pair.slice(at + 1)]
  }))
  let shared = coordinators.get(target)
  if (!shared) { shared = coordinator(target, ctx); coordinators.set(target, shared) }
  shared.registerScenes(attribute, params.text('scenes').trim(), keyed.values)
  const control = shared.register()
  const onClick = (event: MouseEvent): void => {
    if (!target.isConnected) return
    const pending = shared.pending()
    const current = pending?.attribute === attribute ? pending.value : target.getAttribute(attribute)
    const value = curtainDestination(keyed, current)
    if (keyed.value && value === current) return
    reserveSwap(target)
    const point = params.is('origin', 'click') && event.detail > 0 ? event : { clientX: -1, clientY: -1 }
    shared.start({ owner: control.owner, attribute, value,
      onCommit: () => { if (!keyed.value && el.hasAttribute('aria-expanded')) el.setAttribute('aria-expanded', String(value !== null)) },
      color: colors.get(value ?? '') ?? params.text('color', 'var(--accent)'),
      cover: params.text('cover', 'wipe'), reveal: params.text('reveal', 'wipe'),
      scope: params.is('scope'), duration: effectDurationMs(params, 450), committed: false,
      x: point.clientX, y: point.clientY,
    })
  }
  el.addEventListener('click', onClick as EventListener)
  return () => { el.removeEventListener('click', onClick as EventListener); control.release() }
}

const CURTAIN: Primitive = {
  id: CURTAIN_DESCRIPTOR.id, renderer: 'javascript', channels: [...CURTAIN_DESCRIPTOR.channels],
  parameters: cloneParameters(CURTAIN_DESCRIPTOR.parameters),
  supportedTimelines: [...CURTAIN_DESCRIPTOR.timelines!], supportedActivations: [...CURTAIN_DESCRIPTOR.activations!], defaultActivation: 'load',
  perfClass: CURTAIN_DESCRIPTOR.perfClass!, reducedMotion: CURTAIN_DESCRIPTOR.reducedMotion!,
  prepare: withTimingContract('curtain', { honours: ['duration'], because: 'each CSS cover and reveal phase uses duration' }, deferPrepare(prepareCurtain)),
}

export function registerCurtains(registry: Registry): Registry {
  return registry.registerPrimitive(CURTAIN).registerPresets(CURTAIN_PRESET_DESCRIPTORS.map(presetFromDescriptor))
}
