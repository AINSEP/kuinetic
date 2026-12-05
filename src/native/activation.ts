import { useCallback, useEffect, useMemo, useRef } from 'react'
import { PAIR_SEPARATOR, resolveActivationSpec } from '../shared/activation.js'
import type { ActivationSpec, ActivationTrigger } from '../shared/activation.js'
import { REVEAL_ONCE } from '../shared/motion/entrances.js'
import { applyToggleVerb, parseToggleActions } from '../shared/toggle-actions.js'
import type { ToggleActions } from '../shared/toggle-actions.js'
import type { InstanceControl } from '../shared/types.js'
import type { KuiDeclaration } from './context.js'
import { cadenceState, playbackForward, releaseHoverLoop } from './playhead/index.js'
import type { KuiController } from './playhead/index.js'

type InputEdge = 'pressIn' | 'pressOut' | 'press' | 'focus' | 'blur' | 'hoverIn' | 'hoverOut'
type VisibilityEdge = 'enter' | 'leave'
export type Edge = InputEdge | VisibilityEdge

/**
 * The shared (web) event names each native edge stands for, so shared's own vocabulary decides what
 * an authored `on:` means: `click` is a completed press, `hover` reaches focus through its `focusin`.
 * React Native reports a cancelled press (finger slid away) as `onPressOut` without `onPress`, so
 * release and cancel are the same edge here.
 */
const EDGE_EVENTS: Readonly<Record<InputEdge, readonly string[]>> = {
  pressIn: ['pointerdown', 'mousedown', 'touchstart'],
  pressOut: ['pointerup', 'mouseup', 'touchend', 'pointercancel', 'touchcancel'],
  press: ['click'],
  focus: ['focusin', 'focus'],
  blur: ['focusout', 'blur'],
  hoverIn: ['pointerenter', 'mouseenter'],
  hoverOut: ['pointerleave', 'mouseleave'],
}

/** Native spellings that are not shared names: `press` is the finger going down, `release` coming up, `tap` a completed press. */
const ALIASES: Readonly<Record<string, string>> = { press: 'pointerdown', release: 'pointerup', tap: 'click' }

/** Resolves an authored `on:` through the aliases and then shared; `undefined` when there is none. */
export function resolveNativeActivation(on: string | undefined): ActivationSpec | undefined {
  if (on === undefined) return undefined
  const aliased = on.split(PAIR_SEPARATOR).map((name) => (Object.hasOwn(ALIASES, name) ? ALIASES[name]! : name))
  return resolveActivationSpec(aliased.join(PAIR_SEPARATOR))
}

export function activationOf(declaration: KuiDeclaration | undefined, toggle: boolean, fallback?: string): ActivationSpec | undefined {
  const parsed = declaration?.parsed
  const manual = fallback === 'manual' ? fallback : undefined
  const on = parsed?.activation ?? (toggle ? 'tap' : manual)
    ?? (parsed?.specs.some(({ name }) => name === REVEAL_ONCE.name) ? 'enter' : fallback)
  return resolveNativeActivation(on)
}

export function observedActivation(spec: ActivationSpec | undefined): ActivationSpec | undefined {
  if (spec?.start.kind === 'observed' || spec?.end?.kind === 'observed') return spec
}

/**
 * Whether the declaration plays on mount: with no `on:`, or `on:load`. Everything else waits for
 * its edge (`manual` waits for the controller).
 */
export function startsOnMount(spec: ActivationSpec | undefined): boolean {
  return spec === undefined || spec.start.kind === 'immediate'
}

/** A shared `InstanceControl` over one playhead, so shared's toggle verbs drive it. */
export function instanceControl(playhead: KuiController, reverse: () => void): InstanceControl {
  return {
    pause: () => playhead.pause(),
    resume: () => playhead.play(),
    reverse,
    seek: (progress) => playhead.seek(progress),
    rate: (speed) => playhead.rate(speed),
    get progress() {
      return playhead.progress.value ?? 0
    },
    get playState() {
      return playhead.state.value
    },
  }
}

/** Whether the playhead has anything to reverse: it has moved off 0, or a run is going (or paused). */
const hasStarted = (playhead: KuiController) =>
  playhead.elapsed.value > 0 || ['running', 'paused'].includes(playhead.state.value)

function hit(trigger: ActivationTrigger | undefined, edge: Edge) {
  if (edge === 'enter' || edge === 'leave') return trigger?.kind === 'observed' && trigger.when === edge
  return trigger?.kind === 'events' && trigger.types.some((type) => EDGE_EVENTS[edge].includes(type))
}

export function startsOnEdge(spec: ActivationSpec | undefined, edge: Edge): boolean {
  return hit(spec?.start, edge)
}

export function pointerActivation(spec: ActivationSpec | undefined): boolean {
  return [spec?.start, spec?.end].some((trigger) => hit(trigger, 'hoverIn') || hit(trigger, 'hoverOut'))
}

function startVerb(toggle: boolean | undefined, edge: Edge, run: { started: boolean; forward: boolean }): 'play' | 'reverse' {
  return toggle && edge === 'press' && run.forward && run.started ? 'reverse' : 'play'
}

export interface Director {
  /** Deliver a native edge: the start half plays, the end half of a pair reverses (or the `actions:` verbs run). */
  edge(edge: Edge): void
  /** Start, or turn a reversing playhead around. */
  forward(): void
  /** Restart in the forward direction from the beginning. */
  restart(): void
  /** Play back out to the start. Returns `false`, doing nothing, when nothing has started and there is nothing to reverse. */
  backward(): boolean
}

/** Drives one playhead from native edges, with shared's pair and toggle-verb semantics. */
export function useDirector(declaration: KuiDeclaration | undefined, spec: ActivationSpec | undefined, playhead: KuiController,
  { toggle, hoverPair }: { toggle?: boolean; hoverPair?: boolean } = {},
): Director {
  const actions = useMemo(
    (): ToggleActions | undefined =>
      declaration?.parsed.actions === undefined ? undefined : parseToggleActions(declaration.parsed.actions),
    [declaration],
  )
  const started = useRef(false)
  // A new playhead starts over; one that autoplays on mount has already started.
  useEffect(() => {
    started.current = declaration !== undefined && startsOnMount(spec)
  }, [playhead, declaration, spec])

  const forward = useCallback(() => {
    if (!playbackForward(playhead)) playhead.reverse()
    started.current = true
    playhead.play()
  }, [playhead])
  const backward = useCallback(() => {
    if (!started.current && !hasStarted(playhead)) return false
    if (playbackForward(playhead)) {
      playhead.reverse()
      playhead.play()
    } else if (cadenceState(playhead) === 'paused') playhead.play()
    return true
  }, [playhead])
  const restart = useCallback(() => {
    started.current = true
    playhead.restart()
  }, [playhead])

  const reverse = useCallback(() => {
    backward()
  }, [backward])
  const edge = useCallback((which: Edge) => {
    const target = { started: started.current, controls: [instanceControl(playhead, reverse)], activate: forward, reverse }
    if (hit(spec?.start, which)) applyToggleVerb(actions?.enter ?? startVerb(toggle, which, {
      started: started.current, forward: playbackForward(playhead),
    }), target)
    else if (hit(spec?.end, which)) applyToggleVerb(actions?.leave ?? 'reverse', {
      ...target,
      reverse: () => { if (!hoverPair || !releaseHoverLoop(playhead)) reverse() },
    })
  }, [spec, actions, playhead, forward, reverse, toggle, hoverPair])
  return useMemo(() => ({ edge, forward, restart, backward }), [edge, forward, restart, backward])
}
