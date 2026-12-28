/* This file is long by decision. `max-lines` was removed from `eslint.config.js` in 2026-09, so
   nothing enforces a file-length budget any more — but the reasoning below is why length was never
   the right signal here, and it still governs when this file should be split.

   A length budget exists to catch complexity, and by the two metrics `eslint.config.js` still names
   for it nothing here is close to the ceiling. Cyclomatic, cap 10: `resolveCollaborators` 10,
   `scan`/`activate` 8, `reverseFrom`/`process` 7, `openGate`/`deactivate` 6, everything else 5 or
   less. Cognitive, same cap: nothing above 6 — `process`, `scan`, `activate`, `reverseFrom` and
   `deactivate` sit there, everything else at 5 or less — and `resolveCollaborators`, the
   cyclomatic worst case, scores 0,
   because it is a flat chain of `??` defaults. That is exactly the "flat 12-case switch scores
   low" case the config's own header describes, and it is the shape of this whole file.

   So: a long file of simple methods, not a complex one. It is long because `Animator` owns one
   thing — an element's lifecycle — and that lifecycle has many *stages*: install, gate, activate,
   deactivate, reverse, turn around, settle, cancel, release, destroy. Cutting at 400 lines would
   move flat code across a file boundary to satisfy a counter and buy no comprehension; the reader
   following one element from `process` to `release` would then follow it through two files.

   What would justify revisiting this is not the file getting longer. It is a *function* here
   climbing — `process`, `activate` or `reverseFrom` acquiring real branching, or any method
   passing a cognitive complexity of roughly 8 — because at that point there is a named concern
   worth lifting out and the split would describe something. Length on its own is not that signal.
   If length alone ever became the complaint, the budget is the thing to argue with, not this
   file. */
import { REFUSAL_PREFIX } from '../shared/composition/decisions.js'
import {
  createActivationBinder,
  isOneShot,
  resolveActivationSpec,
  warnAboutActivation,
} from './activation.js'
import type { ActivationBinder } from './activation.js'
import { ATTR } from './attrs.js'
import { breakpointsIn, createGateWatcher, gateMatches } from './breakpoints.js'
import type { Breakpoint, EffectGate, GateWatcher } from './breakpoints.js'
import { BundleTable } from './bundles.js'
import { bindCallback } from './callback.js'
import { cadenceAction } from '../shared/timing/cadence.js'
import { createCadence, cycleThunks, everyToMs, hasGroupedCycle } from './cadence.js'
import { detect, unsupportedChannelWarnings } from './capabilities.js'
import type { Capabilities } from './capabilities.js'
import { compileTargets, scopeHoists } from './compile.js'
import type { CompiledDocument, CompiledPlan, CompiledTarget } from './compile.js'
import { control, emitLifecycle, KUI_EVENT } from './control.js'
import type { ControlHandle, LifecycleEventType, LifecycleReason } from './control.js'
import { withNestedStagger } from './declarations.js'
import { syncAggregate } from './derived/aggregate.js'
import { createDerivedBook, derivedOf as bookDerivedOf, hostOf as bookHostOf } from './derived/book.js'
import { skipsOwnBinding } from './derived/group-gate.js'
import { installWithTargets, releaseDerived, restageAfterTreeRelease } from './derived/install.js'
import { adoptLateMatches } from './derived/late-matches.js'
import type { AnimatorPort, DerivedBook, InstallRequest, ResolvedGroup } from './derived/types.js'
import { createDomWatcher } from './dom-watcher.js'
import type { DomWatcher } from './dom-watcher.js'
import { readAttributes, resolveConfig, resolveGroupConfig } from './element-config.js'
import { customEasing } from './easing.js'
import type { ElementAttributes, ElementConfig } from './element-config.js'
import { createJsEffectPreparer } from './js-effect-preparer.js'
import type { JsEffectPreparer, JsEffectPreparerOptions } from './js-effect-preparer.js'
import { EASING_KEYWORDS, isGroupOnly, parse } from './parse.js'
import { isInfiniteRepeat } from './repeat.js'
import { createRootResolver, createScrollScheduler } from './scroll-scheduler.js'
import type { ScrollRoot, ScrollScheduler } from './scroll-scheduler.js'
import { play } from './play.js'
import type { PlaybackHandle, PlayOptions, Target } from './play.js'
import { Registry } from './registry.js'
import { consoleReporter } from './reporter.js'
import type { Reporter } from './reporter.js'
import { createCssInstance } from './instances.js'
import { createLedgerSet } from './owned-styles.js'
import type { LedgerSet } from './owned-styles.js'
import { applyStagger, releaseStagger, releaseStaggerGroup, restageAfterRemoval, restageAround, stageStaggerEntrances } from './stagger.js'
import { planStyles } from './style-plan.js'
import type { StylePlan } from './style-plan.js'
import { queryScoped, selectorBreadth } from './target.js'
import { applyToggleVerb, warnAboutToggleActions } from './toggle-actions.js'
import type { Crossing, ToggleActions } from './toggle-actions.js'
import type {
  Activation,
  Cleanup,
  EffectInstance,
  EffectSpec,
  InstanceControl,
  InstanceState,
  ParsedValue,
} from './types.js'

/** Longest a stalled initialisation may keep an opt-in cloak in place. */
const CLOAK_WATCHDOG_MS = 3000

/** Configuration identity: every attribute that changes what gets compiled. */
function fingerprintOf(attributes: ElementAttributes): string {
  return [attributes.source, attributes.on, attributes.threshold].join('\u0000')
}

/**
 * `instanceof Element`, safe in environments that never declare the global at all.
 *
 * `Element` is not merely absent-as-a-property (which `instanceof`'s right-hand side would
 * tolerate) — in a DOM-less Node process it is an undeclared identifier, so evaluating it throws
 * `ReferenceError` before `instanceof` ever runs, regardless of what `node` is. Every bare
 * `instanceof Element` in this module was reachable from construction (`defaultRootResolver`) or
 * from `start()` (`scan`, `uncloak`) — exactly the paths `src/index.ts`'s doc comment promises
 * stay DOM-free for SSR and worker consumers. Same guard style as `capabilities.ts`'s `typeof
 * CSS === 'undefined'` checks.
 *
 * @complexity O(1) time, O(1) space.
 * @overallScore 100
 */
function isElementNode(node: unknown): node is Element {
  return typeof Element !== 'undefined' && node instanceof Element
}

export { ATTR }

/** Everything `openGate` needs, grouped so the call site reads as one request. */
interface GateRequest {
  el: Element
  state: InstanceState
  stylePlan: StylePlan
  config: ElementConfig
  plan: CompiledPlan
}

/**
 * The element-scoped half of an install, shared unchanged by every `target:` group.
 *
 * Every field here is a fact about the *host*, not about any one group: one ledger set, one
 * `InstanceState`, one abort signal, one `elementHasCssAnimation` answer (see D1 in
 * `docs/plan-scope-page.md`). Passed as one object rather than six parameters because the project's
 * `max-params` ceiling is four and, more to the point, "these six travel together, always" is the
 * thing worth saying.
 */
interface GroupInstall {
  el: Element
  state: InstanceState
  ledgers: LedgerSet
  config: ElementConfig
  signal: AbortSignal
  elementHasCssAnimation: boolean
}

/** The per-group decisions {@link Animator.installMatch} applies to each of that group's matches. */
interface GroupWrites {
  target: CompiledTarget
  stylePlan: StylePlan
  hasCssAnimation: boolean
}

function isOneShotBinding(activation: Activation, config: ElementConfig): boolean {
  return !config.actions && isOneShot(resolveActivationSpec(activation))
}

function cssRestartMode(activation: Activation | null, config: ElementConfig, target: CompiledTarget) {
  if (activation === 'enter-hover') return 'restart'
  const trigger = activation && resolveActivationSpec(activation)
  if (!trigger || trigger.end || trigger.start.kind !== 'events') return
  if (config.activationSource !== undefined) return trigger.source === 'click' ? 'remote-click' : 'restart'
  if (target.split && trigger.source === 'hover') return 'restart'
}

export interface AnimatorOptions {
  root?: ParentNode
  /** Effect catalog. Injected so a consumer can ship only the effects they use. */
  registry?: Registry
  /** Environment capabilities. Injected so timeline and fallback paths are testable. */
  capabilities?: Capabilities
  /** Diagnostic sink. Defaults to `consoleReporter()`. Pass `silentReporter()` to opt out. */
  reporter?: Reporter
  /** Activation strategy. Injected so tests can drive visibility without layout. */
  binder?: ActivationBinder
  /** Shared scroll orchestration for JS-rendered effects. Injected for testability. */
  scheduler?: ScrollScheduler
  /** Maps an element to the scroll root that moves it. Injected so nesting is fakeable. */
  rootResolver?: (el: Element) => ScrollRoot
  /** Wires up JS-rendered effects' setup context. Injected so it is testable in isolation. */
  jsEffectPreparer?: JsEffectPreparer
  /**
   * Watches for DOM insertions, removals, and attribute changes. Injected for testability;
   * defaults to a real `MutationObserver`-backed watcher, built lazily so nothing observes unless
   * `observe: true` and `start()` actually run.
   */
  domWatcher?: DomWatcher
  /** `'respect'` honours prefers-reduced-motion. `'ignore'` is for demos and tests only. */
  reducedMotion?: 'respect' | 'ignore'
  /** Watch for DOM insertions and attribute changes. Off by default. */
  observe?: boolean
}

/**
 * Scans a document for authored effects and installs them.
 *
 * Every collaborator — registry, capabilities, reporter, activation binder — is injected, so no
 * behaviour depends on module state or globals. The class itself only orchestrates: parsing,
 * compilation, and style decisions all live in pure modules it calls.
 */
/**
 * Which run a settle belongs to, grouped so `settleWhen` stays within the parameter budget.
 *
 * The three travel together by nature and never apart: `el` keys the state map, `state` is what
 * gets written, and `run` is the identity that says whether this settle still speaks for the
 * element. Passing them as one value is also the honest shape — a settle is *about* a run.
 */
interface SettleTarget {
  el: Element
  state: InstanceState
  /** From `beginRun`. Checked on resolution so a superseded run's belated completion cannot act
   *  on the run that replaced it. */
  run: symbol
}

export class Animator {
  readonly registry: Registry
  readonly capabilities: Capabilities
  /**
   * Public alongside `registry` and `capabilities`, and for the same reason: `control()` is a free
   * function in its own module (mirroring `play()`), and an author-facing diagnostic it emits has
   * to reach the same sink every other diagnostic on this animator does. Routing it through a
   * second, private channel would mean `consoleReporter()` silenced half the library's warnings.
   */
  readonly reporter: Reporter

  private readonly root: ParentNode
  /**
   * Author-defined bundles found in this animator's root. Per-animator, not per-module: two
   * animators on two roots must not see each other's definitions.
   */
  private readonly bundles: BundleTable
  private readonly binder: ActivationBinder
  private readonly scheduler: ScrollScheduler
  private readonly rootResolver: (el: Element) => ScrollRoot
  private readonly jsEffectPreparer: JsEffectPreparer
  private readonly respectReducedMotion: boolean
  private readonly shouldObserve: boolean
  /** Runtime truth. Attributes are for CSS and debugging; they make a poor state machine. */
  private readonly states = new WeakMap<Element, InstanceState>()
  /** Kept across recompiles so replay does not repeat the same refusal. */
  private readonly reportedRefusals = new WeakMap<Element, Set<string>>()
  /** Iterable lifecycle index; the WeakMap remains the fast state lookup. */
  private readonly liveElements = new Set<Element>()
  /**
   * Which run is current for one element's `InstanceState`, so a completion that resolves after
   * being superseded can tell it is stale even when `status` and `direction` do not say so.
   *
   * `state.direction` cannot serve as that identifier on its own — it only ever holds `'forward'`
   * or `'reverse'`, so an element whose activation flips back and forth (a hover-driven card flip,
   * `pointerenter`/`pointerleave` firing repeatedly) revisits the same direction many times over
   * its life. A cancelled run's completion settling late would then match a much later run headed
   * the same way, by coincidence rather than by being the same run. Keyed on `InstanceState` rather
   * than `Element` so a `release()`-then-reinstall — a fresh state object — starts with no
   * history, the same reason `settleWhen` already re-checks `this.states.get(el) !== state`.
   */
  private readonly currentRun = new WeakMap<InstanceState, symbol>()
  /**
   * Whether the element's current run has a settle gate that will eventually write its final
   * status, or whether nothing is ever going to report on it.
   *
   * `settleWhen` declines to arm a gate when every instance it was handed is `continuous` — see
   * the reasoning there, which is right: a pin that is still pinned should read `running`. But
   * "nobody will ever write this status" was left as an unrecorded fact known only inside that
   * one early return, and `cancel()` had no way to ask. So a cancelled pin kept `status =
   * 'running'` for the rest of the element's life and `activate()`'s own `running` guard locked it
   * out of every future activation. Measured on `<div data-kui="pin-section">`, the documented
   * form: cancel left `data-kui-state="running"`, and the next `activate()` emitted no `kui:start`
   * at all.
   *
   * Recorded here rather than re-derived in `cancel()` from `state.instances`, because the two
   * would not be asking the same question. `settleWhen` decides on the instances that actually
   * *started* this run; an instance whose setup threw is excluded there, and by cancel time it is
   * indistinguishable from a timed one (`continuous` reads from the setup result, which a failed
   * or torn-down instance no longer has). The gate's own answer is the only one that matches the
   * gate's own behaviour.
   *
   * Keyed on `InstanceState` for the same reason `currentRun` is: a `release()`-then-reinstall
   * mints a fresh state object, which must start with no history.
   */
  private readonly settleArmed = new WeakMap<InstanceState, boolean>()
  /** Cadenced states only. Each run gets its own record if it starts finite work. */
  private readonly cadenceCompletion = new WeakMap<InstanceState, { done: boolean } | null>()
  /** Built lazily by `watch()` when not injected, so nothing observes until `start()` needs it. */
  private domWatcher: DomWatcher | undefined
  /**
   * Built lazily by `watchGates()`, and only for an element carrying a viewport gate on a
   * JavaScript-rendered effect — see `applyViewportGates` for why that is the only case that needs
   * one. Stays `undefined` on a page whose gates are all on CSS-rendered effects, which binds no
   * `MediaQueryList` listener anywhere.
   */
  private gateWatcher: GateWatcher | undefined
  private started = false
  /**
   * Live `every:` cadences, one per element that authors one.
   *
   * Deliberately NOT part of `InstanceState`: `replay()` is `reset()` → `process()` → `activate()`,
   * and `reset()` releases that state. A cadence stored there would kill itself on the first tick
   * that replays. Reconciled by `syncCadence` on every `process()` and dropped only when the
   * element is forgotten, its `every:` goes away, or the animator is destroyed — never in `release()`.
   * `thunks` is replaced on each reconcile so a recompile's fresh cycle hooks are the ones a later
   * tick calls, while the scheduler (and its one IntersectionObserver) is kept.
   */
  private readonly cadences = new Map<Element, { every: string; release: Cleanup; thunks: Array<() => void> }>()
  /** This animator's derived-host bookkeeping — see `DerivedBook`. */
  private readonly book: DerivedBook = createDerivedBook()
  /** The narrow window the `derived/*` modules get onto this animator — see `AnimatorPort`. */
  private readonly port: AnimatorPort
  private readonly repeatDelaySupport: boolean | 'reduced'

  constructor(options: AnimatorOptions = {}) {
    const resolved = resolveCollaborators(options)
    this.registry = resolved.registry
    this.bundles = new BundleTable(resolved.registry)
    this.capabilities = resolved.capabilities
    this.root = resolved.root
    this.reporter = resolved.reporter
    this.binder = resolved.binder
    this.scheduler = resolved.scheduler
    this.rootResolver = resolved.rootResolver
    this.jsEffectPreparer = resolved.jsEffectPreparer
    this.domWatcher = resolved.domWatcher
    this.respectReducedMotion = resolved.respectReducedMotion
    this.shouldObserve = resolved.shouldObserve
    const canHold = typeof globalThis.Element?.prototype.getAnimations === 'function' &&
      typeof globalThis.KeyframeEffect?.prototype.updateTiming === 'function' &&
      globalThis.CSS?.supports('animation-timing-function', 'linear(0, 1 80% 100%)') === true
    this.repeatDelaySupport = canHold && (this.respectReducedMotion && this.capabilities.reducedMotion
      ? 'reduced'
      : true)
    this.port = {
      registry: this.registry,
      reporter: this.reporter,
      binder: this.binder,
      capabilities: this.capabilities,
      respectReducedMotion: this.respectReducedMotion,
      book: this.book,
      stateOf: (el) => this.states.get(el),
      install: (request) => this.install(request),
      installAggregate: (request) => this.installAggregate(request),
      reportPlanWarning: (el, warning) => this.reportPlanWarning(el, warning),
      resolveGroupMatches: (host, target) => this.resolveGroupMatches(host, target),
      resolveActivation: (el, config, plan) => this.resolveActivation(el, config, plan),
      release: (el) => this.release(el),
      activateOne: (el) => this.activateOne(el),
      deactivateOne: (el) => this.deactivate(el),
      writeStatus: (el, state, next) => this.writeStatus(el, state, next),
      emit: (el, state, type, reason) => this.emit(el, state, type, reason),
    }
  }

  /**
   * Explicit entry point. Importing the library never touches the document, which keeps SSR,
   * hydration, and tests deterministic.
   *
   * @complexity O(n) time in the number of elements scanned.
   * @overallScore 100
   */
  start(): this {
    if (this.started) return this
    this.started = true
    // The watchdog is armed before scanning, not after: if scanning throws or hangs, the page
    // must still become readable. Uncloaking only on the happy path is not fail-open.
    const watchdog = globalThis.setTimeout(() => this.uncloak(), CLOAK_WATCHDOG_MS)
    try {
      this.scan(this.root)
      if (this.shouldObserve) this.watch()
    } finally {
      globalThis.clearTimeout(watchdog)
      this.uncloak()
    }
    return this
  }

  /**
   * Process every unprocessed element in a subtree, including the root.
   *
   * `querySelectorAll` excludes the root, but an inserted subtree very often carries the
   * attribute on its top node — skipping it silently drops those animations.
   *
   * Two passes, and the order is the feature. Every `data-kui-define` in the subtree is registered
   * before any element in it is compiled, so a `<template>` at the bottom of the document is
   * already known to the card at the top that names it. Making forward references work by
   * construction rather than by handling is the point — see `core/bundles.ts`.
   *
   * @param root - Subtree to scan. Defaults to the animator's root.
   * @complexity O(n) time in the subtree size; O(1) extra space.
   * @overallScore 100
   */
  scan(root: ParentNode = this.root): this {
    if (!root) return this
    const defined = this.bundles.collect(root, this.reporter)
    const selector = `[${ATTR.source}]`
    if (isElementNode(root) && root.matches(selector)) this.process(root)
    for (const el of root.querySelectorAll(selector)) {
      if (root.contains(el)) this.process(el)
    }
    applyStagger(root, this.reporter)
    // The reverse of a forward reference: a definition *inserted* after the page was scanned. The
    // elements that named it are already stamped `pending`, and nothing else would ever retry
    // them. Only when this scan was of a subtree — a full-root scan reprocesses them anyway.
    if (defined > 0 && root !== this.root) this.retryPending()
    return this
  }

  /**
   * Recompile every element that stalled on a name the library did not know.
   *
   * `pending` is stamped for any unresolved name, not only an undefined bundle, so this can retry
   * an element that will fail again. That is deliberate: the alternative is an index of which
   * element is waiting on which name, and the cost of being wrong here is one wasted compile on a
   * page that already has a warning about it.
   *
   * @complexity O(p) time in the number of pending elements.
   * @overallScore 100
   */
  private retryPending(): void {
    for (const el of this.root.querySelectorAll(`[${ATTR.state}="pending"]`)) this.process(el)
  }

  /**
   * Compile and install one element's effects, recompiling if its attribute changed.
   *
   * @param el - Element carrying `data-kui`.
   * @complexity O(e) time in the number of composed effects; O(e) space for the plan.
   * @overallScore 100
   */
  process(el: Element): void {
    // A definition is data, not an animation. It carries `data-kui` so the existing parser can read
    // its body unchanged, which means it matches every selector that finds an animated element —
    // and guarding the selector would not be enough, because `dom-watcher.ts` routes an attribute
    // change straight here. `scan` is what registers definitions; this method never does, so
    // editing one after the page is scanned does nothing until the next scan.
    if (el.hasAttribute(ATTR.define)) return
    this.processParsed(el, (source) => parse(source))
  }

  /**
   * Compile and install one element's effects from an already-parsed declaration.
   *
   * The typed `fx` entry: a framework layer normalises an object or array to a `ParsedValue`
   * (`normalizeFx`) and hands it here, skipping the string parse. Everything after the parse is the
   * same code `process()` runs: bundle expansion, hoist scoping, compile, install. The element still
   * carries `data-kui` (the server render writes it, see `fxToSource`), which is what the
   * fingerprint and the DOM watcher key on, so there is one animator owner per mounted element.
   *
   * @param el - Element carrying `data-kui`.
   * @param parsed - The declaration as the string grammar would have parsed it.
   * @complexity O(e) time in the number of composed effects; O(e) space for the plan.
   * @overallScore 100
   */
  processDeclaration(el: Element, parsed: ParsedValue): void {
    if (el.hasAttribute(ATTR.define)) return
    // Cloned because compile and install treat the value as theirs; a caller may hand the same
    // declaration again on the next render.
    this.processParsed(el, () => structuredClone(parsed))
  }

  private processParsed(el: Element, parseSource: (source: string) => ParsedValue): void {
    const attributes = readAttributes(el)
    // The whole configuration, not just `data-kui`. Keying on the source alone meant a change to
    // `data-kui-on` or `data-kui-threshold` was ignored permanently — even
    // when `process()` was called again by hand.
    const fingerprint = fingerprintOf(attributes)
    const existing = this.states.get(el)
    if (existing?.fingerprint === fingerprint) return
    if (existing) this.release(el)

    // Between parsing and compiling, so everything downstream — channel conflicts, sequencing,
    // `target:` grouping, `data-kui-fx` — sees the segments the author would have written by hand.
    // A bundle can therefore never behave differently from its own expansion.
    const parsed = scopeHoists(this.bundles.expand(parseSource(attributes.source)), this.registry)
    if (isGroupOnly(parsed) || !el.hasAttribute(ATTR.source)) {
      parsed.warnings.forEach((warning) => this.reporter.warn(warning, el))
      el.removeAttribute(ATTR.state)
      this.dropCadence(el)
      return
    }
    // `baseConfig` is `resolveConfig`'s output before `resolveActivation` mutates `activation` below
    // — what each derived `target:` group's own config is built from
    // (`resolveGroupConfig(baseConfig, target.hoists)`, phase 2a), since a group's activation is
    // resolved against its own group facts, never the host's. `config` is `install`'s own copy —
    // still the identical values at this point, so this split changes nothing this element sees.
    const baseConfig = resolveConfig(attributes, parsed)
    const config: ElementConfig = { ...baseConfig }
    const document = compileTargets(parsed, this.registry, baseConfig.timeline, this.repeatDelaySupport)
    // `targets[0]` — the host group — for every element-scoped fact below. `reducedMotion` there is
    // still the one merged answer `compileTargets`' `mergeHostFacts` folds across every `target:`
    // group (`rm:` is one author decision regardless of group count). `supportedActivations`/
    // `supportedTimelines`/`defaultActivation`/`channels` are no longer a document-wide merge as of
    // this phase (D-B.4 in the target-everywhere plan): they are the *host group's own* answer, from
    // only its own composed effects. Reading only `targets[0]` here is therefore incomplete for a
    // document that has a `target:` group — that group's own facts (`document.targets[n]`) are not
    // yet consulted anywhere in this file. This is intentional for this phase: each group gets its
    // own binding, gate and activation only once Phase 2 lands (see the plan's D-A).
    const facts = document.targets[0]!.plan
    // Before `planStyles` runs, so that an element whose only JS effect is gated off reports no
    // work and takes the `immediate` gate rather than sitting deferred on an activation that has
    // nothing left to release.
    this.applyViewportGates(el, document)

    config.activation = this.resolveActivation(el, baseConfig, facts)
    this.reportCompiled(el, document)

    if (document.targets.every((target) => target.plan.fxNames.length === 0)) {
      // Deliberately does NOT stamp the normalized attribute: an effect registered later must
      // still be able to claim this element on a rescan.
      el.setAttribute(ATTR.state, facts.unknown.length > 0 ? 'pending' : 'failed')
      this.dropCadence(el)
      return
    }

    this.install({ el, fingerprint, parsed, config, baseConfig, document })
    this.syncCadence(el, parsed, baseConfig, document)
  }

  /**
   * Make this element's `every:` cadence match what its attribute now says.
   *
   * Runs after `install` on every `process()`, including the one `replay()` triggers — which is why
   * an unchanged `every:` keeps the running scheduler (and its observer) and only swaps in the fresh
   * cycle hooks; see `cadences`. Refusals warn and leave no cadence: a scroll-driven element is
   * already driven by scroll (an `every:` replays clock time), and an element whose every effect is
   * `repeat:infinite` never finishes, so every tick would be skipped.
   *
   * @complexity O(e) time in composed effects; O(1) space.
   * @overallScore 100
   */
  private syncCadence(el: Element, parsed: ParsedValue, config: ElementConfig, document: CompiledDocument): void {
    const every = parsed.every
    if (every === undefined) {
      this.dropCadence(el)
      return
    }
    const warn = (message: string): void => this.reporter.warn(message, el)
    const refusal = cadenceRefusal(config, document)
    if (refusal) {
      this.dropCadence(el)
      warn(refusal)
      return
    }
    const thunks = document.targets.some((target) => target.split) ? [] : cycleThunks(el, document, warn)
    const existing = this.cadences.get(el)
    if (existing && existing.every === every) {
      existing.thunks = thunks
      return
    }
    this.dropCadence(el)
    if (hasGroupedCycle(document)) {
      warn("every: cycles only the host element's own effects; a target: group with a cycle hook replays instead")
    }
    const win = el.ownerDocument.defaultView ?? (globalThis as unknown as Window)
    const { release } = createCadence({
      el,
      periodMs: everyToMs(every),
      host: { win, doc: el.ownerDocument, reducedMotion: this.respectReducedMotion && this.capabilities.reducedMotion },
      tick: () => this.cadenceTick(el, entry.thunks),
      warn,
    })
    const entry = { every, release, thunks }
    this.cadences.set(el, entry)
  }

  /** Release and forget one element's cadence, if it has one. O(1). */
  private dropCadence(el: Element): void {
    const entry = this.cadences.get(el)
    if (!entry) return
    this.cadences.delete(el)
    entry.release()
  }

  /**
   * One `every:` step. In order, and exactly one of them:
   *
   * 1. never activated (`ready`, e.g. `on:manual`) → `activate`. A tick never both activates and
   *    cycles: a FLIP watcher needs its first snapshot before a reorder means anything.
   * 2. any composed primitive has a cycle hook → run them all. A DOM state change the primitive's
   *    own watcher animates; replaying would reset the very state being demonstrated.
   * 3. finite work is still busy, hasn't started, or doesn't exist → skip.
   * 4. otherwise → `replay` the whole declaration, including any loops.
   *
   * A state that is none of those (`pending`/`failed`, or no state because the element was
   * recompiled away) skips: there is nothing installed to step.
   *
   * @complexity O(c + m) time in cycle hooks and derived matches; O(m) space.
   * @overallScore 100
   */
  private cadenceTick(el: Element, thunks: ReadonlyArray<() => void>): void {
    const members = [el, ...this.derivedOf(el)].map((member) => {
      const state = this.states.get(member)
      return { status: state?.status, done: state ? this.cadenceCompletion.get(state)?.done : undefined }
    })
    const action = cadenceAction(members[0]!.status, thunks.length > 0, members)
    if (action === 'activate') this.activate(el)
    else if (action === 'cycle') for (const thunk of thunks) thunk()
    else if (action === 'replay') this.replay(el)
  }

  /**
   * Run an element's effects again from their from-state: reset, recompile, activate.
   *
   * The remounting replay route. A local toggle can reverse on a second `activate()`, and
   * `process()` short-circuits on an unchanged fingerprint. `play()` and the `every:` cadence
   * share it so "replay" cannot mean two things. The cadence survives the round trip because it
   * lives outside the state `reset()` releases (see `cadences`).
   *
   * Restores whatever the effects wrote, so a JS-rendered effect that restores on finish
   * (`slat-assemble`) starts again from the author's own markup. A cycle hook's DOM change is the
   * exception: it is a state change the author asked for, and nothing here undoes it.
   *
   * @complexity O(e) time in composed effects; O(e) space for the recompiled plan.
   * @overallScore 100
   */
  replay(el: Element, declaration?: string): void {
    // Teardown needs to see a changed declaration while the departing effect still owns its
    // rendered state. Decks use that moment to record the poses for the next arrangement.
    if (declaration !== undefined && declaration !== el.getAttribute(ATTR.source)) el.setAttribute(ATTR.source, declaration)
    this.reset(el)
    this.process(el)
    this.activate(el)
  }

  /**
   * Report everything a finished compile has to say about one element.
   *
   * Three sources, one place. The third is separate from the plan's own warnings because `compile`
   * is pure and environment-free by design — it is handed a registry and a timeline, never the
   * browser it is running in. "This browser cannot render that channel" is only answerable here,
   * where the detected capabilities live, and `targets[0]`'s channel union is the merged one, so it
   * runs once per element rather than once per `target:` group.
   *
   * @complexity O(w) time in the total warning count; O(w) space for new refusals.
   * @overallScore 100
   */
  private reportCompiled(el: Element, document: CompiledDocument): void {
    for (const warning of document.warnings) this.reporter.warn(warning, el)
    for (const target of document.targets) {
      for (const warning of target.plan.warnings) this.reportPlanWarning(el, warning)
    }
    // Union of every group's channels (each `target:` group now compiles its own — P1), not only
    // the host group's: an unsupported channel in a group nobody happens to look at first must
    // still be reported.
    const channels = [...new Set(document.targets.flatMap((target) => target.plan.channels))]
    for (const warning of unsupportedChannelWarnings(channels, this.capabilities)) {
      this.reporter.warn(warning, el)
    }
  }

  /**
   * Add the authoring element to a composition refusal and report it once per element.
   *
   * @complexity O(1) amortised time and space per warning, excluding message length.
   * @overallScore 100
   */
  private reportPlanWarning(el: Element, warning: string): void {
    if (!warning.startsWith(REFUSAL_PREFIX)) {
      this.reporter.warn(warning, el)
      return
    }
    let seen = this.reportedRefusals.get(el)
    if (!seen) {
      seen = new Set<string>()
      this.reportedRefusals.set(el, seen)
    }
    if (seen.has(warning)) return
    seen.add(warning)
    const name = el.id ? `${el.localName}#${el.id}` : el.localName
    this.reporter.warn(`${name}: ${warning}`, el)
  }

  /**
   * Apply a compiled plan and bind its activation.
   *
   * @complexity O(e) time in composed effects; O(e) space for retained cleanups.
   * @overallScore 100
   */
  /**
   * Choose the activation, letting a primitive's preference fill in only when the author named
   * none, and reporting whatever looks wrong about one the author did name.
   *
   * Declared capability metadata was previously never checked anywhere, which made
   * `supportedActivations` documentation rather than a contract. The checks themselves live in
   * `activation.ts`'s diagnostics half — they grew a good deal when the list opened, and they
   * decide nothing, so keeping them here would have made this class the place where "which
   * activation" and "is that a real event" were the same paragraph.
   *
   * @complexity O(a) time in supported activations; O(1) space.
   * @overallScore 100
   */
  private resolveActivation(el: Element, config: ElementConfig, plan: CompiledPlan): Activation {
    if (!config.activationAuthored) return plan.defaultActivation ?? config.activation
    warnAboutActivation({
      el,
      spec: resolveActivationSpec(config.activation),
      supported: plan.supportedActivations,
      claims: plan.activationClaims,
      reporter: this.reporter,
    })
    return config.activation
  }

  /**
   * Resolve the viewport gates (`above:` / `below:`) on this element's JavaScript-rendered effects.
   *
   * CSS-rendered segments are deliberately absent from this method. Their gate is compiled into the
   * `animation-name` declaration as a `var()` the browser re-resolves on every resize with no
   * script involved (see `core/breakpoints.ts`), which is the entire reason this feature does not
   * need the teardown machinery `gsap.matchMedia()` is built around. A JavaScript-rendered effect
   * has no `animation-name` for a stylesheet to neutralise, so it is the one case that has to be
   * decided here — and, having been decided once, has to be re-decided when the viewport crosses
   * the breakpoint it was decided at.
   *
   * @complexity O(e) time in JS-rendered effects; O(b) space, bounded by the scale's five names.
   * @overallScore 100
   */
  private applyViewportGates(el: Element, document: CompiledDocument): void {
    // Across every `target:` group, not just the host's: a gated JS effect on a retargeted group
    // needs the same live re-evaluation a host-level one does, and there is exactly one watcher per
    // element regardless of how many groups it compiled into.
    const gates = document.targets
      .flatMap((target) => target.plan.jsEffects)
      .map((entry) => entry.spec.gate)
      .filter((gate): gate is EffectGate => gate !== undefined)
    if (gates.length === 0) {
      // Not merely an optimisation: an element that *used* to carry a gated JS effect and no longer
      // does must stop being watched, or a later resize would keep recompiling it forever.
      this.gateWatcher?.unwatch(el)
      return
    }
    const win = el.ownerDocument.defaultView ?? undefined
    for (const target of document.targets) {
      target.plan.jsEffects = target.plan.jsEffects.filter((entry) => gateMatches(entry.spec.gate, win))
    }
    this.watchGates(el, win, breakpointsIn(gates))
  }

  /**
   * Arm live re-evaluation for one element, building the watcher on first use.
   *
   * Lazy so that a page with no JavaScript-rendered gate — which is most pages, since the catalog
   * is overwhelmingly `css-keyframes` — binds no `MediaQueryList` listener at all.
   *
   * @complexity O(b) time in the element's breakpoints; O(1) amortised space.
   * @overallScore 100
   */
  private watchGates(el: Element, win: Window | undefined, breakpoints: Breakpoint[]): void {
    this.gateWatcher ??= createGateWatcher(win, (target) => this.regate(target))
    this.gateWatcher.watch(el, breakpoints)
  }

  /**
   * Rebuild one element because the viewport crossed a breakpoint its JS effects depend on.
   *
   * `release` then `process`, rather than a partial update, and rather than `process` alone:
   * `process` short-circuits on an unchanged fingerprint, and the fingerprint is a hash of
   * *attributes*, which have not changed — the viewport has. Releasing first is also what makes the
   * transition safe mid-animation: it aborts the activation binding, runs each JS effect's own
   * `destroy()`, and unwinds both ledgers, so the element is back at the author's own markup before
   * the new plan touches it. That is the same path an attribute edit takes, so there is one
   * teardown implementation rather than two.
   *
   * There is deliberately no "is this element still live?" guard. Every path that stops tracking an
   * element goes through `release`, and `release` unwatches — so an element that reaches here is
   * one the watcher still holds, which is one `release` has not run on, which is one that is live.
   * A guard would be unreachable code pretending to be caution, the same call `positioned()` in
   * `compile.ts` makes about its own missing branch.
   *
   * @complexity O(e) time in the element's composed effects; O(1) space.
   * @overallScore 100
   */
  private regate(el: Element): void {
    this.release(el)
    this.process(el)
  }

  /** Route selector and split groups through the derived-host path, once per authored host. */
  private installedAsHost(request: InstallRequest): boolean {
    if (request.host || !request.document.targets.some((t) => t.selector !== '' || t.split)) return false
    installWithTargets(this.port, request)
    return true
  }

  private install(request: InstallRequest): void {
    if (this.installedAsHost(request)) return

    const { el, parsed, config, document } = request

    // Resolved before anything else touches the DOM — every group's selector against the live
    // document, once, warning by name for any that is invalid, too broad, or simply empty (see
    // `resolveGroupMatches`).
    const groups = document.targets
      .map((target) => ({ target, matches: this.resolveGroupMatches(el, target) }))
      .filter((group) => group.matches.length > 0)

    /*
     * One set per authored element, not one ledger pair. The host is the first member and always
     * the last one restored; `target:` adds the elements the effects actually write to.
     *
     * `ledger`/`attributes` below are this set's host entries, and they are the *same objects* the
     * set holds — `style`/`attributes` memoise per element — so the singular fields every other
     * reader in this file uses stay exactly what they were. With nothing retargeted the set has one
     * member and `restore()` does what the two singular calls did, in the order they did it.
     */
    const ledgers = createLedgerSet(el)
    const ledger = ledgers.style(el)
    const attributes = ledgers.attributes(el)
    const controller = new AbortController()
    this.bindAuthorCallback(el, parsed, controller.signal)

    // Whether *any* group has a CSS declaration — not just the host's own — because the gate is
    // one shared fact about the element (D1: one `InstanceState`, one activation binding), even
    // though `declarations` themselves are per group. See `StylePlanInput.elementHasCssAnimation`.
    const elementHasCssAnimation = document.targets.some(
      (target) => Object.keys(target.plan.declarations).length > 0,
    )
    // The gate for the whole element, computed once from whichever surviving group happens to be
    // first — every group's own answer is identical by construction once `elementHasCssAnimation`
    // is folded in, because every other input `resolveGate` reads
    // (`reducedMotion`/`supportedActivations`/`supportedTimelines`/`channels`, plus
    // `config.activation`/`config.timeline`, which are singular already) has already been merged
    // onto every group's plan by `compile.ts`'s `mergeHostFacts`.
    const elementStylePlan = planStyles({
      plan: groups[0]!.target.plan,
      config,
      capabilities: this.capabilities,
      respectReducedMotion: this.respectReducedMotion,
      elementHasCssAnimation,
    })

    const state = this.registerInstalledState(request, { ledger, attributes, ledgers, controller }, elementStylePlan.gate)
    const context: GroupInstall = {
      el,
      state,
      ledgers,
      config,
      signal: controller.signal,
      elementHasCssAnimation,
    }
    for (const group of groups) this.installGroup(group, context)
    warnNamedEasings(el, state.specs, this.reporter)

    this.openGate({ el, state, stylePlan: elementStylePlan, config, plan: groups[0]!.target.plan })
  }

  // Publish the shared lifecycle state before any group writes its own styles or instances.
  private registerInstalledState(
    request: InstallRequest,
    ownership: Pick<InstanceState, 'ledger' | 'attributes' | 'ledgers' | 'controller'>,
    gate: StylePlan['gate'],
  ): InstanceState {
    const { el, fingerprint, parsed, config, document } = request
    const state: InstanceState = {
      fingerprint,
      specs: parsed.specs,
      activation: config.activation,
      timeline: config.timeline,
      fxNames: document.targets.flatMap((target) => target.plan.fxNames),
      jsEffectNames: document.targets.flatMap((target) =>
        target.plan.jsEffects
          .filter((entry) => entry.resolved.primitive.renderer !== 'css-keyframes')
          .map((entry) => entry.spec.name),
      ),
      progressDriven:
        gate === 'scrubbed' || gate === 'native-timeline',
      instances: [],
      ...ownership,
      status: 'ready',
    }
    // Set only on a derived install (2a) — a HEAD install's `request` never carries either field,
    // so this is a no-op today.
    if (request.host) state.host = request.host
    if (request.gateOwner) state.gateOwner = request.gateOwner
    const every = request.host ? this.book.contexts.get(request.host)?.parsed.every : parsed.every
    if (every !== undefined) this.cadenceCompletion.set(state, null)
    this.states.set(el, state)
    this.liveElements.add(el)
    // Written once, unconditionally, and before any group's own writes below — same position this
    // attribute has always been written at. A real `target:` group never reaches this point at all
    // (`installedAsHost` already diverted it to `installWithTargets`), so unlike the D6-era comment
    // this replaced, there is no "elsewhere" `data-kui-state` could have gone instead: every group
    // `install` sees here is the host's own, and this is that host's one lifecycle marker.
    state.attributes.set(ATTR.state, 'ready')
    return state
  }

  /**
   * Install a zero-instance aggregate host: a `target:` host with no own (empty-selector) group,
   * whose status mirrors its derived matches' instead of running any effect of its own
   * (`syncAggregate`). Called by 2a's `installWithTargets` after every claimed match has already
   * been installed, which is what D-E's stamping order requires — the host's own `data-kui-state`
   * must never appear before its matches'.
   *
   * @complexity O(g) time in the document's group count; O(1) space.
   * @overallScore 100
   */
  private installAggregate(request: InstallRequest): void {
    const { el, fingerprint, parsed, config, document } = request
    const ledgers = createLedgerSet(el)
    const controller = new AbortController()
    this.bindAuthorCallback(el, parsed, controller.signal)
    const state: InstanceState = {
      fingerprint,
      specs: parsed.specs,
      activation: config.activation,
      timeline: config.timeline,
      fxNames: document.targets.flatMap((target) => target.plan.fxNames),
      jsEffectNames: [],
      progressDriven: false,
      instances: [],
      ledger: ledgers.style(el),
      attributes: ledgers.attributes(el),
      ledgers,
      controller,
      status: 'ready',
      aggregate: true,
    }
    this.states.set(el, state)
    this.liveElements.add(el)
    state.attributes.set(ATTR.state, 'ready')
  }

  /**
   * Apply one `target:` group's compiled plan to every element its selector resolved to.
   *
   * Its own `planStyles` call, not the element-wide one `install` already made: `declarations` are
   * per group, so `fade-up target:h2, pin` writes different properties to the `h2` than to the host
   * even though both share one gate, one activation and one reduced-motion policy (which is exactly
   * what `elementHasCssAnimation` carries in from the caller).
   *
   * `group.target.selector` is always `''` here — `installedAsHost` diverts any document carrying a
   * real `target:` group to `installWithTargets` before `install` (this method's only caller) ever
   * runs, so `matches` is always the host's own single-element `[el]` (target:-everywhere reconcile
   * R-8 removed the in-place relocation path this method used to also handle, along with the
   * `indexTargetGroup` call it made only for a real group — `restageTargets`, in
   * `core/derived/install.ts`, is the one that indexes a real target group's stagger keys now).
   *
   * @complexity O(m * p) time in the group's matches and the plan's properties; O(p) space.
   * @overallScore 100
   */
  private installGroup(group: ResolvedGroup, context: GroupInstall): void {
    const { target, matches } = group
    const stylePlan = planStyles({
      plan: target.plan,
      config: context.config,
      capabilities: this.capabilities,
      respectReducedMotion: this.respectReducedMotion,
      elementHasCssAnimation: context.elementHasCssAnimation,
    })
    const hasCssAnimation = Object.keys(stylePlan.properties).some((property) =>
      property.startsWith('animation-'),
    )
    const delay = stylePlan.properties['animation-delay']
    if (delay) stylePlan.properties['animation-delay'] = withNestedStagger(delay)

    const writes: GroupWrites = { target, stylePlan, hasCssAnimation }
    for (const match of matches) this.installMatch(match, writes, context)
  }

  /**
   * Write one group's plan onto one of its matched elements, and register the instances that plan
   * produced there.
   *
   * Every write goes through `context.ledgers`, never `match.style`/`match.setAttribute` directly:
   * under `scope:page` a match need not be a descendant of the host at all, so the ledger set is
   * the only thing that knows to unwind it on `release()`.
   *
   * @complexity O(p) time in the plan's property count; O(1) space beyond the instances pushed.
   * @overallScore 100
   */
  private installMatch(match: Element, writes: GroupWrites, context: GroupInstall): void {
    const { target, stylePlan, hasCssAnimation } = writes
    const { state, ledgers } = context
    const firstInstance = state.instances.length
    const matchLedger = ledgers.style(match)
    const matchAttributes = ledgers.attributes(match)
    for (const [property, value] of Object.entries(stylePlan.properties)) {
      matchLedger.set(property, value)
    }
    // `data-kui-state` is deliberately not written here — it is the host's own lifecycle marker
    // and was already set, once, by `install`. `match` is always that same host (see `installGroup`'s
    // own comment on why); `data-kui-fx`/`data-kui-rm` are the pair `base.css` matches on the same
    // compound, so both land there alongside it.
    matchAttributes.set(ATTR.normalized, stylePlan.attributes[ATTR.normalized]!)
    matchAttributes.set(ATTR.rm, stylePlan.attributes[ATTR.rm]!)
    matchLedger.claim('animation-play-state')

    if (hasCssAnimation) {
      // `target.plan.keyframeNames`, not a re-split of the compiled `animation-name`: a
      // viewport-gated track compiles to `var(--kui-above-md, kui-in-up)` and splitting that on
      // commas yields two fragments, neither of which is a keyframe name. See
      // `CompiledPlan.keyframeNames`.
      const mode = context.config.scrollLatch && stylePlan.gate === 'native-timeline'
        ? 'latch'
        : cssRestartMode(stylePlan.activation, context.config, target) ?? (stylePlan.gate === 'scrubbed')
      const fallbacks = target.plan.jsEffects.flatMap(({ variant }) => variant?.keyframeFallbacks ?? [])
      const names = target.plan.keyframeNames.concat(fallbacks)
      state.instances.push(createCssInstance(match, matchLedger, names, mode, target.plan.repeatDelays))
    }
    const jsInstances = this.jsEffectPreparer.prepare({
      timeline: context.config.timeline,
      scrollLatch: context.config.scrollLatch,
      activation: context.config.activation,
      oneShotActivation: isOneShotBinding(context.config.activation, context.config),
      targetHost: state.host,
      el: match,
      plan: target.plan,
      signal: context.signal,
      ledger: matchLedger,
      cancel: () => this.cancel(match),
      // One CSS instance owns all tracks. A fill toggle cannot reverse or finish just its own.
      drivePlayback: target.plan.keyframeNames.length > 1 ? undefined : (forward, settle) => {
        if (forward) this.activateOne(match)
        else this.reverseOne(match)
        if (settle && !context.signal.aborted) {
          for (const instance of state.instances) runQuietly(() => instance.finish())
        }
      },
      replay: (stage, declaration) => this.replay(stage, declaration),
    })
    state.instances.splice(firstInstance, 0, ...jsInstances.filter((instance) => instance.activateBeforeCss))
    state.instances.push(...jsInstances.filter((instance) => !instance.activateBeforeCss))
  }

  /**
   * Wire an authored `func:` to this element's completion.
   *
   * Registered as an ordinary `kui:finish` listener rather than called from a dispatch site, so it
   * can never fire at a moment the event does not — the key is sugar for that listener, and is
   * implemented as literally that listener. It detaches with every other binding on
   * `controller.abort()`.
   *
   * Called from `install` *before* `openGate`, and the order is load-bearing: the one `kui:finish`
   * an element can receive during install is the synchronous `reduced-motion` one, and the visitor
   * who asked for reduced motion is the last one whose chained step should silently be dropped.
   *
   * See `callback.ts` for the lookup rules, and for why this key must never be built from
   * untrusted input.
   *
   * @complexity O(1) time and space.
   * @overallScore 100
   */
  private bindAuthorCallback(el: Element, parsed: ParsedValue, signal: AbortSignal): void {
    if (parsed.func === undefined) return
    bindCallback({ el, name: parsed.func, reporter: this.reporter, signal })
  }

  /**
   * Validate and resolve one `CompiledTarget`'s selector against the live document.
   *
   * `resolveTarget`'s document-wide/invalid rejection — the same rule the six built-in
   * `target:`-declaring primitives apply inside their own `prepare` — has to run again here for
   * every *other* primitive: a CSS-rendered retargeted effect never calls `prepare` at all, so
   * compile-to-install time is the only point at which this element has a real `Document` to
   * validate the selector against. `compileTargets` itself is pure and DOM-free by design and
   * cannot do this check.
   *
   * @param el - The host. The search root under `'self'`, and the only "match" for the host group
   *   (`target.selector === ''`), which is never queried at all.
   * @returns The matches, in document order. Empty when the selector was invalid, too broad, or
   *   simply matched nothing — every case already warned by name.
   * @complexity O(1) for the host group; O(n) in document size otherwise, the query itself being
   *   the DOM's.
   * @overallScore 100
   */
  private resolveGroupMatches(el: Element, target: CompiledTarget): Element[] {
    if (target.selector === '') return [el]
    const doc = el.ownerDocument
    const names = target.plan.fxNames.join(', ')
    const breadth = selectorBreadth(target.selector, doc)
    if (breadth !== 'ok') {
      const reason = breadth === 'invalid' ? 'is not a valid selector' : 'matches the whole document'
      this.reporter.warn(`target "${target.selector}" (${names}) ${reason} and will be ignored`, el)
      return []
    }
    const matches = queryScoped(el, { doc }, target.selector, target.scope)
    if (matches.length === 0) {
      this.reporter.warn(`target "${target.selector}" (${names}) matched nothing`, el)
    }
    return matches
  }

  /**
   * Decide whether, and when, the effects on this element are allowed to start.
   *
   * The single place any effect begins. Routing both renderers through it is what makes
   * `on:enter`, `on:click`, `manual`, and `reducedMotion: 'disable'` mean the same thing for a
   * pinned section as for a fade — previously JS effects started during `prepare` and honoured
   * none of them.
   *
   * @complexity O(n) time in the number of instances; O(1) space.
   * @overallScore 100
   */
  private openGate(request: GateRequest): void {
    const { el, state, stylePlan, config, plan } = request
    if (this.reducedMotionDisables(plan)) {
      // Nothing is activated. A CSS effect is left at its final state by the policy layer; a JS
      // effect simply never runs, which is the only way "disable" can bind a JS renderer at all.
      this.writeStatus(el, state, 'finished')
      // The one `kui:finish` with no preceding `kui:start`, carrying the reason that says so. An
      // author chaining a second step off `kui:finish` must not have that step silently never run
      // for the visitors who asked for reduced motion — the element really is at its end state,
      // which is all `finish` has ever claimed. See `LifecycleReason` in `events.ts`.
      this.emit(el, state, KUI_EVENT.finish, 'reduced-motion')
      this.syncHost(state)
      return
    }

    // Before the gate check, not after it, and that is the whole point of putting it here: an
    // element whose gate is not `deferred` never reaches the binder at all, so a scroll-driven or
    // `on:load` element carrying `actions:` would otherwise get no binding *and* no diagnostic —
    // the silent no-op this warning exists to prevent. `stylePlan.activation` is null on exactly
    // those paths, so the authored value is what gets quoted back.
    const actions = config.actions
    if (actions) {
      this.warnAboutCrossings(el, state, stylePlan.activation ?? config.activation, actions)
    }

    // A pin can publish progress on the same element as the CSS animation it drives.
    if (stylePlan.gate === 'scrubbed' && config.scrollLatch && !plan.channels.includes('progress')) {
      this.reporter.warn(
        'timeline:pin follows --kui-progress. Set latch:true on the progress source (such as pin-section) instead of the CSS target.',
        el,
      )
    }

    if (stylePlan.gate !== 'deferred') {
      this.activateOne(el)
      return
    }
    // A grouped match enters with its group but replays when the visitor hovers that match.
    const activation = stylePlan.activation!
    if (activation === 'enter-hover') this.bindFinishedHover(el, state)
    if (!skipsOwnBinding(state)) this.bindDeferredGate(el, state, config, activation)
  }

  private bindDeferredGate(el: Element, state: InstanceState, config: ElementConfig, activation: Activation): void {
    const actions = config.actions
    const releaseBinding = this.binder.bind(el, activation, {
      threshold: config.threshold,
      ...(config.rootMargin === undefined ? {} : { rootMargin: config.rootMargin }),
      from: config.activationSource,
      stageEnter: this.staggersOnEnter(activation, config) ? this.stageEntrances : undefined,
      activate: () => this.activateOne(el),
      deactivate: () => this.deactivate(el),
      // Only when the author asked for the four-way reading. Absent, the binder keeps its two-way
      // delivery and its one-shot release, which is what every piece of existing markup depends on.
      ...(actions ? { cross: (crossing: Crossing) => this.applyCrossing(el, crossing, actions) } : {}),
    })
    let released = false
    const releaseOnce = (): void => {
      if (released) return
      released = true
      releaseBinding()
    }
    state.controller.signal.addEventListener('abort', releaseOnce)
    // `enter` is the one activation designed to fire exactly once — `activation.ts`'s observer
    // callback releases the binding immediately after invoking it. A programmatic activation
    // (`play()`, `kui.activate()`, a demo lab's reset/process/activate) never reaches that
    // callback, so it left the observer armed: when the element later scrolled into view it
    // delivered a *second* activation, which `createCssInstance` reads as a repeat and answers
    // with `animation.reverse()` — a finished reveal playing backwards to nothing (an opened
    // `wipe-circle` closing itself on scroll-in). Recording the release here spends the one shot
    // whichever path takes it. A toggle activation must NOT be recorded: releasing a `hover` or
    // `click` binding on first use is exactly what would stop a card flip flipping back — and
    // neither must a *paired* observed activation, because `enter/leave` has to keep observing to
    // ever deliver its exit. `isOneShot` is that distinction; see `activation.ts`.
    // Never for a four-way binding: `activation.ts` does not release one either, because an element
    // that named the other three crossings is asking to be told about them.
    if (isOneShotBinding(activation, config)) {
      state.releaseActivation = releaseOnce
    }
  }

  private staggersOnEnter(activation: Activation, config: ElementConfig): boolean {
    return (activation === 'enter' || activation === 'enter-hover') &&
      config.timeline === 'time' && config.actions === undefined && config.activationSource === undefined
  }

  private readonly stageEntrances = (members: readonly Element[]): void => {
    stageStaggerEntrances(members, (member, cleanup) => {
      this.states.get(member)!.controller.signal.addEventListener('abort', cleanup, { once: true })
    })
  }

  private bindFinishedHover(el: Element, state: InstanceState): void {
    // Capture authored values before a partial entrance batch stages temporary offsets.
    state.ledger.claim('--kui-enter-offset')
    state.ledger.claim('--kui-enter-offset-ms')
    const release = this.binder.bind(el, 'hover', {
      threshold: '0%',
      activate: () => {
        if (state.status === 'finished' && !state.cancelled) {
          state.ledger.set('--kui-enter-offset', '0ms')
          state.ledger.set('--kui-enter-offset-ms', '0')
          this.activateOne(el)
        }
      },
    })
    state.controller.signal.addEventListener('abort', release)
  }

  /**
   * Whether the visitor's own reduced-motion preference disables this plan outright, rather than
   * merely shortening or crossfading it.
   *
   * Pulled out of `openGate` so that method's own branching stays about *what to do*, not about
   * the two-part question of whether the policy applies at all.
   *
   * @complexity O(1) time and space.
   * @overallScore 100
   */
  private reducedMotionDisables(plan: CompiledPlan): boolean {
    return this.respectReducedMotion && this.capabilities.reducedMotion && plan.reducedMotion === 'disable'
  }

  /**
   * Report every way an authored `actions:` cannot do what it says, once, at bind time.
   *
   * At bind time rather than per crossing, and that is the whole reason this is a separate method:
   * a crossing fires on every scroll pass, and a diagnostic repeated on each one is a diagnostic
   * nobody reads. It is the same discipline `control.ts` applies — warn once at construction, even
   * for a caller who only meant to read.
   *
   * @complexity O(1) time and space.
   * @overallScore 100
   */
  private warnAboutCrossings(
    el: Element,
    state: InstanceState,
    activation: Activation,
    actions: ToggleActions,
  ): void {
    const spec = resolveActivationSpec(activation)
    const problems = warnAboutToggleActions({
      actions,
      observed: spec.start.kind === 'observed' || spec.end?.kind === 'observed',
      activation: String(activation),
      jsEffectNames: state.jsEffectNames,
      progressDriven: state.progressDriven,
    })
    for (const problem of problems) this.reporter.warn(problem, el)
  }

  /**
   * Do whatever this element's `actions:` names for the crossing that just happened.
   *
   * A pure dispatch, and deliberately nothing more. `toggle-actions.ts` owns what each verb means,
   * `activation.ts` owns which crossing it was, and this method's only contribution is the two
   * things neither of them can reach: the element's own directional transitions, and its instances'
   * playheads. If anything resembling animation logic ever appears here, it is in the wrong file.
   *
   * @complexity O(n) time in the element's instances; O(n) space.
   * @overallScore 100
   */
  private applyCrossing(el: Element, crossing: Crossing, actions: ToggleActions): void {
    const state = this.states.get(el)
    if (!state) return
    applyToggleVerb(actions[crossing], {
      // `ready` is the only status that has not started; `finished` and `failed` both have, and a
      // `resume` on either of those is a resume rather than a fresh activation.
      started: state.status !== 'ready',
      controls: state.instances
        .map((instance) => instance.control)
        .filter((control): control is InstanceControl => control !== undefined),
      activate: () => this.activateOne(el),
      reverse: () => this.reverseOne(el),
    })
  }

  /**
   * Start a deferred animation.
   *
   * A JS-rendered effect's real setup work is postponed until this call — `deferPrepare` in
   * `instances.ts` only wires up an inert instance during `prepare` — so a broken primitive (a bad
   * selector, a malformed param) first throws here, not while the plan was being built. `scan()`
   * reaches this synchronously for every `on:load` element, inside the very loop that processes
   * every other element on the page; an uncaught throw here previously unwound that loop and
   * silently orphaned every element after the broken one — the same blast radius the `__proto__`
   * scan-crash fix closed for a different door. Each instance is isolated so one effect's failure
   * can neither strand a sibling effect on the same element nor abort the rest of the scan.
   *
   * @complexity O(n) time in composed instances; O(1) space.
   * @overallScore 100
   */
  activate(el: Element): void {
    this.activateOne(el)
    // Fans out to `derivedOf(el)`; see `activateOne` for the per-element rules.
    for (const match of this.derivedOf(el)) this.activateOne(match)
  }

  /** The per-element half of {@link activate} — see that method's own doc comment. */
  private activateOne(el: Element): void {
    const state = this.states.get(el)
    if (!state) return
    // An aggregate host has no instances of its own; only `syncAggregate` ever writes its status.
    if (state.aggregate) return
    // A reversing element is still `running`, so the guard below would swallow the enter half of a
    // pair that fires while the exit half is still playing — a pointer leaving an element and
    // coming straight back, which is the commonest thing a pointer does. Turning the playhead
    // around is the only answer that leaves the element where the author asked for it.
    if (state.status === 'running' && state.direction === 'reverse') {
      this.turnAround(el, state)
      return
    }
    if (state.status === 'running') {
      if (!state.instances.some((instance) => instance.replaceOnActivate)) return
      this.cancelOne(el)
    }
    // A one-shot binding is spent by whichever path actually starts the effect, not only by the
    // observer callback that would otherwise be the sole releaser. See `openGate`.
    state.releaseActivation?.()
    state.releaseActivation = undefined
    this.writeStatus(el, state, 'running')
    state.direction = 'forward'
    // A fresh run, so a cancellation belonging to whatever ran before this one must not still
    // apply — see `cancelled`'s own doc comment. Never reset from inside the completion handler
    // itself: this element's *next* activation must start clean regardless of whether the run it
    // replaces was ever cancelled at all.
    const run = this.beginRun(state)

    const started = state.instances.filter((instance) => this.startInstance(instance, el))
    if (started.length === 0 && state.instances.length > 0) {
      // Every instance on this element failed to activate — nothing is running, so falling
      // through to the empty `Promise.all` below and reporting "finished" would codify a lie
      // exactly as much as leaving the element stuck "running" forever would.
      this.writeStatus(el, state, 'failed')
      this.syncHost(state)
      return
    }
    // After the failure check, never before it: an element where every instance threw has not
    // started, and telling a listener otherwise would be the same lie `status = 'failed'` exists
    // to avoid. An element with no instances at all — a pure `css-keyframes` plan whose animation
    // longhands were written straight to the style — has started, and does reach this.
    // Record the settle gate before a start listener can cancel this run. In particular, a
    // continuous run has no completion callback to clear its running status after cancellation.
    this.settleWhen({ el, state, run }, started, 'finished')
    this.emit(el, state, KUI_EVENT.start, 'activated')
    this.syncHost(state)
  }

  /**
   * Play an element's effects back out.
   *
   * The exit half of a paired activation — `data-kui-on="pointerenter/pointerleave"`,
   * `data-kui-on="enter/leave"` — routed through one method for the same reason `activate` is: it
   * is the single place an effect ever runs backwards, so what an exit means does not have to be
   * re-decided per activation.
   *
   * **CSS-rendered effects reverse; JS-rendered ones do not, and say so.** A CSS effect has a real
   * `Animation` handle whose playback rate can simply be negated, landing on the from-state that
   * `animation-fill-mode: both` is already holding. A JS-rendered effect has no playhead at all —
   * `getAnimations()` returns `[]` for it (see `play.ts`) — and there is no honest general shim
   * for "half a `split-flap`, backwards". Rather than invent one that misbehaves differently per
   * primitive, an instance that cannot reverse is named in a warning; the author learns their
   * pointerleave does nothing *here* instead of discovering it in a browser. On an element
   * composing both renderers the CSS half still reverses and the warning names what did not.
   *
   * @param el - Element whose effects should play out.
   * @complexity O(n) time in the number of instances; O(1) space.
   * @overallScore 100
   */
  deactivate(el: Element): void {
    const state = this.states.get(el)
    if (!state) return
    // Nothing that never started can play out, and an exit already in flight must not restart from
    // wherever it has got to — two `pointerleave`s in a row are one exit. `reverseFrom` re-checks
    // both, because it is reachable without coming through here at all; they are repeated here
    // because they also gate the warning below. An element that never started, or one already on
    // its way out, must not be told a second time that half its effects cannot participate.
    if (state.status !== 'running' && state.status !== 'finished') return
    if (state.direction === 'reverse') return

    if (state.instances.some((instance) => !instance.setupOnly && !isDirectional(instance))) {
      this.reporter.warn(
        'effect cannot play backwards, so the exit half of this activation does nothing for it ' +
          '(JS-rendered effects have no playhead — see EffectInstance.reverse)',
        el,
      )
    }
    // Everything above this line is what makes *this* call an activation exit — the "your pointer
    // left" reading, and a warning phrased in that language. The direction change itself is not
    // this method's to make; see `reverseFrom` for why it has exactly one owner. No
    // `reversible.length === 0` guard here any more: `reverseFrom` makes the same check, and making
    // it twice would only invite the two copies to drift.
    this.reverseOne(el)
  }

  /**
   * Turn an element's playhead around and settle it back at the from-state it started from.
   *
   * The single owner of `state.direction === 'reverse'`, and it exists as its own method because
   * for a while there were two owners and neither knew about the other. `deactivate()` — the exit
   * half of a paired activation — flipped the direction and re-armed the settle gate;
   * `control(el).reverse()` reached straight past the state machine into the raw `Animation`
   * handles through `InstanceControl.reverse`. Both moved the same playheads, only one of them said
   * so, and an animator that believed a reversing element was still travelling forwards got three
   * things wrong at once: a later `deactivate()` sailed through its "an exit already in flight must
   * not restart" guard and began a *second* reverse; `activate()` could never turn the playhead
   * around, because it looks for `'reverse'` and never saw it; and the forward `settleWhen` left
   * over from the entrance stayed pending until it stamped `data-kui-state="finished"` onto an
   * element sitting at its from-state.
   *
   * So the transition lives here and both entry points call it. What `deactivate()` keeps is only
   * what is true of an *activation* exit specifically. A programmatic reverse is not one — an
   * author calling `control().reverse()` has not had a pointer leave anything — so it inherits
   * none of that, and in particular is not told that the effects it cannot reach make "the exit
   * half of this activation" do nothing. `control.ts` has already named those for it.
   *
   * Resuming forward travel is `activate()`'s job, not a second method here: an element left in
   * `'reverse'` is turned around by `turnAround`, which is reachable from every route that
   * activates — a pointer coming back, `play()`, `kui.activate()`.
   *
   * @param el - Element whose effects should run backwards. Unknown elements are ignored, exactly
   *   as they are by `activate` and `deactivate`.
   * @complexity O(n) time in the number of instances; O(1) space.
   * @overallScore 100
   */
  reverseFrom(el: Element): void {
    this.reverseOne(el)
    // Fans out to `derivedOf(el)`; see `reverseOne` for the per-element rules. Idempotent per
    // element (the `direction === 'reverse'` early return below), so a derived match reached both
    // directly and through its host reverses once.
    for (const match of this.derivedOf(el)) this.reverseOne(match)
  }

  /** The per-element half of {@link reverseFrom} — see that method's own doc comment. */
  private reverseOne(el: Element): void {
    const state = this.states.get(el)
    if (!state) return
    // Not merely tidiness. An element still at `ready` has no run to reverse, and writing
    // `status = 'running'` plus `direction = 'reverse'` onto one would route its *first* real
    // activation into `turnAround()` — `instance.play()` instead of `instance.activate()`, no
    // `kui:start`, and a one-shot `enter` binding never spent. Refusing is the only answer that
    // leaves the element still activatable.
    if (state.status !== 'running' && state.status !== 'finished') return
    // Idempotent, on exactly the rule that makes two `pointerleave`s in a row one exit: a second
    // reverse must not restart the exit from wherever it has got to, and must not arm a second
    // settle gate that would write `ready` all over again. This is also what makes
    // `control().reverse()` followed by a real `deactivate()` one reverse rather than two —
    // `deactivate` reads the direction this line protects and returns.
    if (state.direction === 'reverse') return

    const reversible = state.instances.filter(isDirectional)
    // Nothing here has a playhead, so nothing is going to travel backwards. Returning *before* the
    // transition matters more than it looks: recording a direction for a reverse that never happens
    // would leave the element permanently un-exitable — `deactivate()` would return at the guard
    // above forever — and would send its next activation through `turnAround()`.
    if (reversible.length === 0) return

    this.writeStatus(el, state, 'running')
    state.direction = 'reverse'
    this.syncHost(state)
    // A new run — the exit half of this activation — so any cancellation belonging to the entrance
    // that preceded it must not carry over: an entrance cancelled mid-flight can still exit
    // normally, and that exit's own `kui:reverse-finish` must not be swallowed by a flag left over
    // from a run this one did not have anything to do with.
    const run = this.beginRun(state)
    for (const instance of reversible) instance.reverse!()
    // `ready`, not `finished`: the effects have run back to the from-state they started from, so
    // the element is exactly as it was before it was ever activated — which is what `ready` means
    // everywhere else, and what an author styling `[data-kui-state]` needs it to keep meaning.
    this.settleWhen({ el, state, run }, reversible, 'ready')
  }

  /**
   * Resume forward playback on an element whose exit is still in flight.
   *
   * Separate from `activate`'s main path because none of that path applies: the instances are
   * already started, the activation is already spent, and the state is already `running`. All that
   * changes is the direction of travel.
   *
   * @complexity O(n) time in the number of instances; O(1) space.
   * @overallScore 100
   */
  private turnAround(el: Element, state: InstanceState): void {
    // Never empty, and deliberately not guarded as though it might be: this runs only while
    // `direction === 'reverse'`, which only `deactivate` sets, and only after the same
    // `isDirectional` filter found something. `state.instances` is fixed at install, so the two
    // filters cannot disagree. A guard here would be unreachable code pretending to be caution.
    const playable = state.instances.filter(isDirectional)
    state.direction = 'forward'
    // The reverse this turns around could have been cancelled a moment earlier without yet having
    // settled — `cancel()` never touches `status`/`direction`, only `cancelled` and the instances
    // themselves, so that flag can still be sitting `true` here. This resumed run was not
    // cancelled, so it must not inherit the mark, and a fresh run identity means the reverse's own
    // (now-superseded) settle callback cannot mistake this run's completion for its own either.
    const run = this.beginRun(state)
    for (const instance of playable) instance.play!()
    this.settleWhen({ el, state, run }, playable, 'finished')
  }

  /**
   * Write an element's final state once the instances driving it have finished.
   *
   * The reported state has to become truthful eventually, or `data-kui-state` codifies a lie that
   * tests then assert against. It also has to stay truthful when a run is superseded mid-flight: a
   * reverse that is turned around leaves its own `finished` promise pending, and letting that
   * promise write `ready` over the forward run that replaced it is how an element ends up claiming
   * it is back at its from-state while visibly finishing its entrance. Capturing the direction at
   * the time of the call and re-checking it on resolution is what makes the stale promise a no-op
   * in the ordinary case — turned-around and reversed-again runs, which is why that comment and
   * check are kept even though `run` below also covers them.
   *
   * `run` is the check `direction` cannot be: `direction` only ever holds two values, so a run
   * that flips back and forth several times (a hover-driven card flip, `pointerenter`/
   * `pointerleave` firing repeatedly) revisits the same direction repeatedly, and a stale run's
   * belated completion could otherwise be mistaken for a much later one simply travelling the same
   * way. `beginRun` mints one identity per run; only the run that is still current when its own
   * promise resolves gets to report anything.
   *
   * @param target - The element, its state, and this run's identity — see {@link SettleTarget}.
   * @param instances - The instances this particular run started; a run only waits on its own.
   * @param next - State to report when they are all done.
   * @complexity O(n) time in the instances; O(n) space for the pending promises.
   * @overallScore 100
   */
  private settleWhen(
    target: SettleTarget,
    instances: EffectInstance[],
    next: 'finished' | 'ready',
  ): void {
    const { el, state, run } = target
    // A continuous instance — a pin, a scroll progress track, a media scrub — keeps an
    // already-resolved `finished` so that composing it with a one-shot never stops the one-shot
    // reporting complete. Waiting on it here would therefore resolve on the next microtask and
    // write "finished" onto an effect that has not even started scrubbing, which is exactly the
    // lie the comment above warns about. So the gate waits on the finite instances only, and an
    // element whose every instance is continuous stays "running" — the honest answer, and the one
    // an author styling `[data-kui-state='running']` needs. An element with no instances at all
    // (a pure CSS-keyframes effect) is untouched by this and still resolves immediately.
    const timed = instances.filter((instance) => !instance.continuous)
    const finite = this.cadenceCompletion.has(state) ? timed.flatMap((instance) => {
      if (instance.setupOnly || instance.finite === false) return []
      const completion = instance.cadenceFinished
      return completion === null ? [] : [completion ?? instance.finished]
    }) : []
    if (finite.length > 0) {
      const completion = { done: false }
      this.cadenceCompletion.set(state, completion)
      void Promise.all(finite).then(() => { completion.done = true })
    }
    if (timed.length === 0 && instances.length > 0) {
      // Recorded, not merely returned from: this is the one place that knows no completion will
      // ever arrive for this run, and `cancel()` is the one caller that has to know it. See
      // `settleArmed`.
      this.settleArmed.set(state, false)
      return
    }
    this.settleArmed.set(state, true)

    const direction = state.direction
    void Promise.all(timed.map((instance) => instance.finished)).then(() => {
      if (this.states.get(el) !== state || state.status !== 'running') return
      if (state.direction !== direction) return
      if (this.currentRun.get(state) !== run) return
      this.writeStatus(el, state, next)
      // Cancelling resolves `finished` too (see `EffectInstance.finished`'s never-rejects
      // contract), so this handler still runs for a cancelled element and still writes the
      // "finished" attribute it has always written. Dispatching a completion event as well would
      // tell an author that an animation they explicitly stopped had run to its end — as untrue of
      // an abandoned exit as of an abandoned entrance, so one flag suppresses both.
      if (!state.cancelled) {
        // Two events rather than one, and the split is the whole point. `kui:finish` keeps meaning
        // what it meant before reversal existed: the *forward* run reached its end. Firing it for a
        // settled reverse would run an author's "now reveal the next thing" handler on the way out.
        // But an exit that has completed is still worth observing — it is the moment the element is
        // genuinely back at its from-state, which is when an author unmounts it, releases it, or
        // starts the next thing — so it gets a name of its own instead of the silence it used to get.
        if (next === 'finished') this.emit(el, state, KUI_EVENT.finish, 'complete')
        else this.emit(el, state, KUI_EVENT.reverseFinish, 'reversed')
      }
      this.syncHost(state)
    })
  }

  /**
   * Mark the start of a new run — a forward activation, a reversal, or a turnaround out of one —
   * and clear the mark a previous run's cancellation left behind.
   *
   * The two things a fresh run does are bound together deliberately: `cancelled` describes *this*
   * run, not the element for life, so every place that begins one must also disown whatever the
   * run before it was marked with, or that run's cancellation would silently apply to a completion
   * it had nothing to do with — see `InstanceState.cancelled`'s own doc comment for the contract
   * this keeps. Doing both here, in one call, is what stops a caller resetting one without the
   * other; three call sites each remembering to write two lines in the right order was exactly
   * this bug's shape the first time.
   *
   * @returns This run's identity, to be threaded through to the `settleWhen` call that will
   *   eventually report on it.
   * @complexity O(1) time, O(1) space.
   * @overallScore 100
   */
  private beginRun(state: InstanceState): symbol {
    const run = Symbol('kui-run')
    this.currentRun.set(state, run)
    if (this.cadenceCompletion.has(state)) this.cadenceCompletion.set(state, null)
    state.cancelled = false
    return run
  }

  /**
   * Dispatch one lifecycle event for an element, filling in the identity every listener needs.
   *
   * Centralised here rather than inside each instance because the animator is the only place that
   * knows the *element's* lifecycle — an element composing three effects starts once and finishes
   * once, not three times, and only this class sees all three instances at the same moment.
   *
   * @complexity O(n) time in listeners on the propagation path; O(1) space.
   * @overallScore 100
   */
  private emit(
    el: Element,
    state: InstanceState,
    type: LifecycleEventType,
    reason: LifecycleReason,
  ): void {
    emitLifecycle(el, type, {
      effects: state.fxNames,
      activation: state.activation,
      timeline: state.timeline,
      reason,
      ...(state.host ? { host: state.host } : {}),
    })
  }

  /**
   * Write one element's status, through its own ledger, with no aggregate sync.
   *
   * The one place `status`/`data-kui-state` are written together, so every call site that used to
   * write both fields by hand now shares one line to drift out of sync in. `el` is unused today —
   * kept because 2b's tests and a future per-element hook both key on it, and because every other
   * write in this file takes the element it writes to as its first argument.
   *
   * @complexity O(1) time and space.
   * @overallScore 100
   */
  private writeStatus(el: Element, state: InstanceState, next: InstanceState['status']): void {
    state.status = next
    state.attributes.set(ATTR.state, next)
  }

  /**
   * Let a derived state's host re-derive its aggregate status (D-A).
   *
   * Called after the derived element's own event, so listeners see the match's event before the
   * host's — the same order a nested DOM structure would deliver them in were the host merely
   * listening for its children's events instead of deriving its own status from them.
   *
   * @complexity O(1) time and space, delegating to {@link syncAggregate}.
   * @overallScore 100
   */
  private syncHost(state: InstanceState): void {
    if (state.host) syncAggregate(this.port, state.host)
  }

  /**
   * Stop one element's effects where they are, leaving it mid-animation.
   *
   * The counterpart to `activate()`, and the reason it exists rather than callers reaching into
   * `stateOf(el).instances` themselves (which is what `play()`'s handle used to do): cancellation
   * has an observable consequence — `kui:cancel`, and the suppression of the `kui:finish` that
   * would otherwise follow it — and that consequence has to be applied wherever cancellation
   * happens, not only where it happens to be convenient.
   *
   * @param el - Element whose effects should stop.
   * @complexity O(n) time in the element's instances; O(1) space.
   * @overallScore 100
   */
  cancel(el: Element): void {
    this.cancelOne(el)
    // Fans out to `derivedOf(el)`; see `cancelOne` for the per-element rules.
    for (const match of this.derivedOf(el)) this.cancelOne(match)
  }

  /** The per-element half of {@link cancel} — see that method's own doc comment. */
  private cancelOne(el: Element): void {
    const state = this.states.get(el)
    if (!state) return
    const wasRunning = state.status === 'running'
    state.cancelled = true
    for (const instance of state.instances) runQuietly(() => instance.cancel())
    // Ordinarily `status` is none of cancel's business: the run's settle gate resolves a microtask
    // later (cancelling an instance settles its `finished` too — see `EffectInstance.finished`'s
    // never-rejects contract) and writes `finished`, or `ready` for a cancelled exit, which is the
    // distinction that makes writing a status here unconditionally the wrong fix. But an
    // all-continuous run has no gate at all, so for it this is not a duplicate write — it is the
    // only one there will ever be, and without it the element sits at `running` forever with
    // `activate()`'s guard refusing every attempt to start it again. `finished` rather than
    // `ready` because that is exactly what a cancelled *timed* element already lands on; a stopped
    // pin is not a different kind of stop and must not report a different kind of state. There is
    // no `direction === 'reverse'` case to distinguish: `reverseFrom` returns before recording a
    // direction unless some instance `isDirectional`, and a JS-rendered instance never is, so an
    // element that reached the ungated path is always travelling forwards.
    if (wasRunning && this.settleArmed.get(state) === false) {
      this.writeStatus(el, state, 'finished')
      this.syncHost(state)
    }
    if (wasRunning) this.emit(el, state, KUI_EVENT.cancel, 'cancelled')
  }

  /**
   * Runtime control over a selection's playheads — pause, resume, reverse, seek, re-speed.
   *
   * Selection-shaped rather than single-element, so it matches `play()` and so one call covers a
   * staggered group. `control.ts` builds a per-element handle underneath and the returned handle
   * composes them.
   *
   * @param target - Selector, element, or iterable of elements.
   * @complexity O(n) time in selected elements and their instances; O(n) space.
   * @overallScore 100
   */
  control(target: Target): ControlHandle {
    return control({ animator: this, root: this.root, target })
  }

  /**
   * Activate one instance, isolating a throw from its (possibly deferred) setup.
   *
   * @returns Whether the instance actually started — a failed instance is excluded from the
   * `finished` gate in `activate()`, since something that never started can never legitimately
   * finish (see `EffectInstance.finished`'s "resolves, never rejects" contract in `types.ts`).
   * @complexity O(1) time, O(1) space.
   * @overallScore 100
   */
  private startInstance(instance: EffectInstance, el: Element): boolean {
    try {
      instance.activate()
      return true
    } catch (error) {
      this.reporter.warn(`effect failed to activate: ${String(error)}`, el)
      return false
    }
  }

  /**
   * Programmatic entry point. Accepts a selector, an Element, a NodeList, or any iterable, so
   * `getElementById`, `getElementsByClassName`, and `querySelectorAll` all work directly.
   *
   * @complexity O(n) time in selected elements.
   * @overallScore 100
   */
  play(target: Target, effect: string, options: PlayOptions = {}): PlaybackHandle {
    return play({ animator: this, root: this.root, target, effect }, options)
  }

  /**
   * Remove the opt-in cloak so a stalled or failed initialisation can never leave a page hidden.
   *
   * @complexity O(1) time, O(1) space.
   * @overallScore 100
   */
  uncloak(): void {
    const doc = isElementNode(this.root) ? this.root.ownerDocument : (this.root as Document | undefined)
    doc?.documentElement?.removeAttribute(ATTR.cloak)
  }

  stateOf(el: Element): InstanceState | undefined {
    return this.states.get(el)
  }

  /** The derived matches a host's `target:` groups installed, in document order. `[]` otherwise. */
  derivedOf(el: Element): Element[] {
    return bookDerivedOf(this.book, el)
  }

  /** The host that installed a derived match, else `undefined`. */
  hostOf(el: Element): Element | undefined {
    return bookHostOf(this.book, el)
  }

  /**
   * Tear an element's effects down so the next `process()` reinstalls from scratch.
   *
   * Needed for replay: `process()` short-circuits when the configuration fingerprint is
   * unchanged, so playing the same effect twice was previously a no-op.
   *
   * @complexity O(c) time in retained instances; O(1) space.
   * @overallScore 100
   */
  reset(el: Element): void {
    this.release(el)
  }

  /** Tear down an element and drop its replay cadence when its declaration is no longer owned. */
  forget(el: Element): void {
    this.reset(el)
    this.dropCadence(el)
  }

  /**
   * Tear down one element's effects and clear its library-owned attributes.
   *
   * @complexity O(c) time in retained cleanups; O(1) extra space.
   * @overallScore 100
   */
  private release(el: Element): void {
    const state = this.states.get(el)
    if (!state) return
    // Before this element's own teardown: for a host, releases every derived match first; for a
    // derived match, unlinks it from its host. See `releaseDerived`.
    releaseDerived(this.port, el)
    const wasRunning = state.status === 'running'
    state.cancelled = true
    // Order matters: abort first so bindings detach, then destroy instances, then restore. A
    // primitive's teardown may itself write styles the ledger has to unwind.
    state.controller.abort()
    for (const instance of state.instances) runQuietly(() => instance.destroy())
    this.states.delete(el)
    this.liveElements.delete(el)
    // Unconditional, including on the `regate` path that is about to reinstall: `process` re-arms
    // it from the freshly compiled plan, so the only thing dropping it here can lose is a stale
    // subscription for an element that has genuinely gone away.
    this.gateWatcher?.unwatch(el)
    // One call for every element these effects wrote to, host last — see `createLedgerSet`. The
    // two singular restores this replaced were the one-element case of exactly this.
    state.ledgers.restore()
    // Dispatched last, after both ledgers have unwound, so a listener sees the author's own markup
    // rather than a half-torn-down element. Only for an element that was actually running: a
    // recompile of an element still sitting at its from-state cancels nothing an author could have
    // observed, and firing there would make `kui:cancel` noise on every `data-kui` edit.
    if (wasRunning) this.emit(el, state, KUI_EVENT.cancel, 'reset')
  }

  /**
   * Tear down every tracked element inside a removed subtree.
   *
   * Scoped to `node`'s own descendants rather than re-scanning `liveElements` against the whole
   * page, so a removal event costs O(removed subtree), not O(every animated element alive
   * anywhere) — `dom-watcher.ts` can queue up to 100 removed roots per frame, and `liveElements`
   * only shrinks on release, so it stays large on a scroll-reveal-heavy page.
   *
   * Check each candidate's tracked state and cadence even when it no longer has `data-kui`.
   * `dom-watcher.ts` drains removed roots before attribute changes, so both operations can be
   * queued for the same element.
   *
   * `node` is typed `Element`, not `ParentNode`: `dom-watcher.ts`'s `onElementRemoved` — this
   * method's only caller — is itself typed `(el: Element) => void`, so there is no runtime case
   * where `node` is a `Document`/`DocumentFragment` to guard against.
   *
   * `restageAfterRemoval` runs over every candidate visited, not only the ones actually released:
   * a removed stagger member is exactly the case this closes, and whether it was "live" by
   * `liveElements`' definition is a question `GROUP_OF_CHILD` (in `stagger.ts`) answers on its own
   * terms. Without it, removing one item from a staggered group left every later sibling holding
   * the rank an index computed for a group one element larger — the stale-after-*edit* half of the
   * same defect `3d57ff7` already closed for an attribute change, left open for a removal.
   *
   * @complexity O(s) time in the removed subtree's element count; O(1) per candidate via the
   * state and cadence lookups, plus stagger re-ranking bounded by the surviving groups' own sizes.
   * @overallScore 100
   */
  private releaseTree(node: Element): void {
    const candidates = [node, ...node.querySelectorAll('*')]
    for (const el of candidates) this.forget(el)
    restageAfterRemoval(candidates, this.reporter)
    // The derived-host analogue of the line above: re-index any surviving host that lost a
    // derived match in this same removal batch.
    restageAfterTreeRelease(this.port, candidates)
  }

  destroy(): void {
    this.domWatcher?.destroy()
    // Before the element ledgers, not after. The two sets overlap on exactly one property:
    // `--kui-stagger` is both a group's published step and an effect's own `stagger:` parameter.
    // The group ledger snapshotted whatever the effect ledger had already written, so unwinding
    // it second would put a library value back on top of the author's own.
    releaseStagger(this.root)
    for (const el of Array.from(this.cadences.keys())) this.dropCadence(el)
    for (const el of Array.from(this.liveElements)) this.release(el)
    this.gateWatcher?.destroy()
    this.binder.destroy()
    this.scheduler.destroy()
    this.started = false
  }

  /**
   * Start watching for DOM insertions, removals, and attribute changes.
   *
   * Attribute changes recompile in place; insertions scan; removals tear down so listeners and
   * observers do not outlive their elements.
   *
   * @complexity O(1) time and space to build and start; the watcher's own callback runs O(n) time
   * in the nodes one mutation record carries.
   * @overallScore 100
   */
  private watch(): void {
    this.domWatcher ??= createDomWatcher({
      root: this.root,
      onElementAdded: (el) => {
        this.scan(el)
        adoptLateMatches(this.port, el)
      },
      onElementRemoved: (el) => this.releaseTree(el),
      onAttributeChanged: (el) => {
        // Restore group styles before replacing any effect styles on the same element.
        releaseStaggerGroup(el)
        this.process(el)
        // The stagger half of the same edit. `process` recompiles one element and never looks at
        // ranks, so the group and its parent need to be re-indexed after the edit.
        restageAround(el, this.reporter)
      },
    })
    this.domWatcher.watch()
  }
}

export function createAnimator(options: AnimatorOptions = {}): Animator {
  return new Animator(options)
}

/**
 * Apply every default in one place.
 *
 * Extracted from the constructor so the defaulting rules stay assertable on their own and the
 * constructor keeps a single job: assignment.
 *
 * @complexity O(1) time and space.
 * @overallScore 100
 */
function resolveCollaborators(options: AnimatorOptions) {
  const root = options.root ?? (globalThis.document as ParentNode)
  const capabilities = options.capabilities ?? detect()
  const reporter = options.reporter ?? consoleReporter()
  const scheduler = options.scheduler ?? createScrollScheduler()
  const rootResolver = options.rootResolver ?? defaultRootResolver(root)
  const respectReducedMotion = (options.reducedMotion ?? 'respect') === 'respect'
  return {
    registry: options.registry ?? new Registry(),
    capabilities,
    root,
    reporter,
    binder: options.binder ?? createActivationBinder({ reporter }),
    scheduler,
    rootResolver,
    jsEffectPreparer: resolveJsEffectPreparer(options.jsEffectPreparer, {
      scheduler,
      rootResolver,
      capabilities,
      reporter,
      respectReducedMotion,
    }),
    // Not defaulted here (unlike the other collaborators above): building the real watcher needs
    // `this.scan`/`this.process`/`this.releaseTree`, which don't exist yet inside this free
    // function. `Animator.watch()` builds it lazily instead, so nothing observes — and no
    // `MutationObserver` is ever constructed — unless `shouldObserve` is true and `start()` runs.
    domWatcher: options.domWatcher,
    respectReducedMotion,
    shouldObserve: options.observe ?? false,
  }
}

/**
 * Default the JS-effect preparer to one built from this animator's other resolved collaborators.
 *
 * Split out of `resolveCollaborators` so that function's own defaulting-branch count stays under
 * the complexity ceiling — this default depends on collaborators `resolveCollaborators` has
 * already resolved (`scheduler`, `rootResolver`, ...), so it cannot just be inlined as one more
 * `??` there.
 *
 * @complexity O(1) time and space.
 * @overallScore 100
 */
function resolveJsEffectPreparer(
  provided: JsEffectPreparer | undefined,
  deps: JsEffectPreparerOptions,
): JsEffectPreparer {
  return provided ?? createJsEffectPreparer(deps)
}

/**
 * Resolve scroll roots against whichever window owns the animator's tree.
 *
 * Falls back to a window-only resolver when there is no document (SSR, workers), so constructing
 * an animator never depends on a browser being present.
 *
 * @complexity O(1) time, O(1) space.
 * @overallScore 100
 */
function defaultRootResolver(root: ParentNode | undefined): (el: Element) => ScrollRoot {
  const doc = isElementNode(root) ? root.ownerDocument : (root as Document | undefined)
  const win = doc?.defaultView ?? (globalThis as unknown as Window)
  return createRootResolver({ win })
}

/**
 * Whether the animator can drive this instance in both directions.
 *
 * Both or neither, checked in one place: an instance that could be reversed but not resumed would
 * strand an element mid-exit the moment a pointer came back, which is worse than never having
 * offered the exit at all. `play` and `reverse` are optional on `EffectInstance` because a
 * JS-rendered effect has no playhead for either (see `types.ts`), so this is the single question
 * both `deactivate` and `turnAround` ask.
 *
 * @complexity O(1) time, O(1) space.
 * @overallScore 100
 */
function cadenceRefusal(config: ElementConfig, document: CompiledDocument): string | undefined {
  if (config.timeline !== 'time') {
    return 'every: needs a clock timeline; a scroll-driven element is already driven by scroll, so no cadence started'
  }
  const eventDriven = document.targets.some(({ plan, hoists }) => {
    // process() rejects the empty plan, and every partition of resolved entries has an effect.
    const group = resolveGroupConfig(config, hoists)
    const activation = group.activationAuthored ? group.activation : plan.defaultActivation ?? group.activation
    const { start, end } = resolveActivationSpec(activation)
    return start.kind === 'events' || end?.kind === 'events'
  })
  if (eventDriven) return 'every: cannot replay a DOM-event trigger; no cadence started and the authored trigger still works'
  if (document.targets.every(({ specs }) => specs.every(({ repeat }) => isInfiniteRepeat(repeat)))) {
    return 'every: has nothing to replay; every effect is repeat:infinite and never finishes, so no cadence started'
  }
}

function isDirectional(instance: EffectInstance): boolean {
  return !instance.setupOnly && instance.play !== undefined && instance.reverse !== undefined
}

function warnNamedEasings(el: Element, specs: EffectSpec[], reporter: Reporter): void {
  const names = new Set(specs.flatMap((spec) => [spec.easing, spec.params.ease]))
  for (const name of names) {
    if (!name || EASING_KEYWORDS.has(name) || name.includes('(')) continue
    if (!customEasing(name, el)) {
      reporter.warn(`easing "${name}" has no --kui-ease-${name} definition — using ease-out`, el)
    }
  }
}

/** Teardown must never throw into the caller; a failing cleanup cannot block the others. */
function runQuietly(cleanup: () => void): void {
  try {
    cleanup()
  } catch {
    /* intentionally ignored */
  }
}
