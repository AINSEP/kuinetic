// Split out of `compile.test.ts` when that file crossed the 400-line budget. The seam is the
// feature: everything here exercises `compileTargets` — how one authored `data-kui` value is
// partitioned into one plan per `target:`/`scope:` group — while `compile.test.ts` keeps the
// single-plan compiler it always tested. `compile()` itself is asserted at the bottom of this
// file rather than that one, because what it now guarantees is a fact about the partition: it
// returns `targets[0]`, and `targets[0]` is always the host group.
import { beforeEach, describe, expect, it } from 'vitest'
import { compile, compileTargets, scopeHoists } from '../src/core/compile.js'
import { resolveConfig, resolveGroupConfig } from '../src/core/element-config.js'
import { mergeHostFacts } from '../src/core/host-facts.js'
import { parse } from '../src/core/parse.js'
import { Registry } from '../src/core/registry.js'
import { SUBTREE_CHANNEL } from '../src/core/types.js'
import { catalogRegistry } from './support/registry.js'

let registry: Registry

beforeEach(() => {
  registry = catalogRegistry()
})

function run(source: string) {
  return compile(parse(source), registry, 'time')
}

function runTargets(source: string) {
  return compileTargets(parse(source), registry, 'time')
}

it('finds host activation conflicts when a derived compiled target comes first', () => {
  const source = 'blur-in target:.face on:load, fade-up on:hover, card-flip-x target:.face on:enter'
  const parsed = parse(source)
  const { targets } = compileTargets(parsed, registry, 'time')
  const [host, derived] = targets
  expect(host?.selector).toBe('')
  expect(derived?.selector).toBe('.face')
  const warnings: string[] = []
  mergeHostFacts([derived!, host!], parsed.activation, warnings)
  expect(warnings).toEqual(['conflicting activations "hover" and "enter"'])
})

describe('compileTargets — split:', () => {
  it('scopes tile columns and rows to the split group', () => {
    const parsed = parse('glow-pulse cols:3, tween rows:5 on:enter cols:8 scale:0.5 order:center split:tiles cascade:120ms')
    expect(parsed.cols).toBe('3')
    expect(parsed.activation).toBeUndefined()
    expect(parsed.specs[1]).toMatchObject({ rows: '5', params: { scale: '0.5' } })
    expect(parsed.specs[1]!.params).not.toHaveProperty('rows')
    const { targets, warnings } = compileTargets(parsed, registry, 'time')
    expect(warnings).toEqual([])
    expect(targets[0]).not.toHaveProperty('rows')
    expect(targets[1]).toMatchObject({
      split: 'tiles', rows: '5', hoists: { cols: '8', cascade: '120ms', order: 'center', activation: 'enter' },
    })
    expect(targets[1]!.plan.warnings).toEqual([])
    expect(parse('fade-up rows:5 split:chars').specs[0]!.params.rows).toBe('5')
  })

  it('keeps the first grid dimensions across tile segments', () => {
    const { targets } = runTargets('tween scale:0.5 split:tiles cols:8, tween rotate:90deg split:tiles rows:5 cols:4, blur-in split:tiles rows:3')
    expect(targets).toHaveLength(1)
    expect(targets[0]).toMatchObject({ split: 'tiles', rows: '5', hoists: { cols: '8' } })
    expect(targets[0]!.plan.warnings).toEqual(expect.arrayContaining([
      expect.stringContaining('conflicting stagger column counts "8" and "4"'),
      expect.stringContaining('conflicting tile row counts "5" and "3"'),
    ]))
  })

  it('drops tile rows when target wins and rejects mixed split units', () => {
    const targeted = runTargets('tween scale:0.5 split:tiles rows:5 cols:8 target:img')
    expect(targeted.warnings).toEqual([expect.stringContaining('cannot combine "split:" with "target:"')])
    expect(targeted.targets[0]!.selector).toBe('img')
    expect(targeted.targets[0]!.specs[0]).not.toHaveProperty('rows')
    expect(targeted.targets[0]!.plan.warnings).toEqual([])

    const mixed = runTargets('tween scale:0.5 split:tiles rows:5 cols:8, fade-up split:words')
    expect(mixed.warnings).toEqual([expect.stringContaining('cannot combine "split:tiles" with "split:words"')])
    expect(mixed.targets).toHaveLength(1)
    expect(mixed.targets[0]!.plan.fxNames).toEqual(['tween'])
  })

  it('groups same-unit segments without retargeting unmarked segments', () => {
    const { targets, warnings } = runTargets('fade-up split:chars, glow-pulse, tween-from rotate:-20deg split:chars')
    expect(warnings).toEqual([])
    expect(targets).toHaveLength(2)
    expect(targets[0]!.split).toBeUndefined()
    expect(targets[0]!.plan.fxNames).toEqual(['glow-pulse'])
    expect(targets[1]!.split).toBe('chars')
    expect(targets[1]!.selector).toBe('')
    expect(targets[1]!.plan.fxNames).toEqual(['fade-up', 'tween-from'])
  })

  it('warns on invalid units and leaves the segment on the host', () => {
    const parsed = parse('fade-up split:bogus on:hover')
    const { targets, warnings } = compileTargets(parsed, registry, 'time')
    expect(warnings).toEqual([expect.stringContaining('invalid value "bogus" for "split:"')])
    expect(targets[0]!.split).toBeUndefined()
    expect(targets[0]!.specs[0]!.params).toEqual({})
    expect(parsed.activation).toBe('hover')
  })

  it('warns on mixed units and skips only the later conflicting segments', () => {
    const { targets, warnings } = runTargets('fade-up split:words, fade-left split:chars, blur-in split:words')
    expect(warnings).toEqual([expect.stringContaining('cannot combine "split:words" with "split:chars"')])
    expect(targets).toHaveLength(1)
    expect(targets[0]!.split).toBe('words')
    expect(targets[0]!.specs.map((spec) => spec.name)).toEqual(['fade-up', 'blur-in'])
  })

  it.each(['blur-in target:em', 'scroll-progress target:em'])('warns once on split with %s and preserves target:', (targeted) => {
    const source = `${targeted}, fade-up split:chars on:hover via:#play cascade:25ms, pop split:words`
    const folded = scopeHoists(parse(source), registry)
    expect(folded).toMatchObject({ activation: 'hover', via: '#play', cascade: '25ms' })
    expect(folded.specs[0]!.params.target).toBe('em')
    const { targets, warnings } = runTargets(source)
    expect(warnings).toEqual([expect.stringContaining('cannot combine "split:" with "target:"')])
    expect(targets.every((target) => !target.split)).toBe(true)
    if (targeted.startsWith('blur-in')) expect(targets[1]!.selector).toBe('em')
    else expect(targets[0]!.specs[0]!.params.target).toBe('em')
  })
})

/**
 * `compileTargets` — the `scope:page` feature, docs/plan-scope-page.md step 5.
 *
 * `fade-up`/`blur-in`/`fade-left`/`flip-reorder` here own no `target` parameter of their own, so
 * `target:`/`scope:` on any of them go through the universal lift in `resolveEntries`. The six
 * scroll-mechanics/forms primitives that *do* declare `target` (`scroll-progress`, and friends) are
 * exercised in `scroll-mechanics.test.ts`/`catalog-forms.test.ts` instead — this file's job is the
 * partitioning machinery, not any one primitive's own resolution.
 */
describe('compileTargets — lifting target:/scope:', () => {
  it('leaves an untargeted attribute as a single host group, unchanged', () => {
    const document = runTargets('fade-up')
    expect(document.targets).toHaveLength(1)
    expect(document.targets[0]!.selector).toBe('')
    expect(document.targets[0]!.plan.fxNames).toEqual(['fade-up'])
  })

  it('lifts target: into its own group when nothing untargeted remains', () => {
    const document = runTargets('fade-up target:h1')
    expect(document.targets).toHaveLength(1)
    expect(document.targets[0]!.selector).toBe('h1')
    expect(document.targets[0]!.scope).toBe('self')
    expect(document.targets[0]!.plan.fxNames).toEqual(['fade-up'])
  })

  it('defaults scope to "self" — target: always means "search inside myself"', () => {
    expect(runTargets('fade-up target:h1').targets[0]!.scope).toBe('self')
  })

  it('honours an authored scope:page', () => {
    expect(runTargets('fade-up target:h1 scope:page').targets[0]!.scope).toBe('page')
  })

  it('does not lift target: for a primitive that declares the parameter itself', () => {
    // scroll-progress is one of the six — it reads target:/scope: from its own params, unchanged.
    const document = runTargets('scroll-progress target:.step')
    expect(document.targets).toHaveLength(1)
    expect(document.targets[0]!.selector).toBe('')
  })

  it('strips target:/scope: from the compiled params so they never warn "unknown parameter"', () => {
    const document = runTargets('fade-up target:h1 scope:page')
    expect(document.targets[0]!.plan.warnings).toEqual([])
  })

  it('puts the host group first, whichever segment was authored first', () => {
    const authoredHostSecond = runTargets('blur-in target:h1, fade-up')
    expect(authoredHostSecond.targets.map((t) => t.selector)).toEqual(['', 'h1'])
    const authoredHostFirst = runTargets('fade-up, blur-in target:h1')
    expect(authoredHostFirst.targets.map((t) => t.selector)).toEqual(['', 'h1'])
  })

  it('groups by scope AND selector — the same selector under self/page is two groups', () => {
    const document = runTargets('fade-up target:.x, blur-in target:.x scope:page')
    expect(document.targets).toHaveLength(2)
    const selves = document.targets.filter((t) => t.scope === 'self')
    const pages = document.targets.filter((t) => t.scope === 'page')
    expect(selves).toHaveLength(1)
    expect(pages).toHaveLength(1)
  })
})

describe('compileTargets — conflicts are per-group', () => {
  it('composes the same effect twice when they land on different targets', () => {
    // fade-up and fade-left both own `translate` and collide inside one group (see the
    // "rejects a channel collision" test above) — but here they never share a group at all.
    const document = runTargets('fade-up target:h1, fade-left target:.other')
    const byTarget = new Map(document.targets.map((t) => [t.selector, t.plan]))
    expect(byTarget.get('h1')!.fxNames).toEqual(['fade-up'])
    expect(byTarget.get('.other')!.fxNames).toEqual(['fade-left'])
    for (const target of document.targets) expect(target.plan.warnings.join()).not.toContain('cannot compose')
  })

  it('still refuses a real collision within one group', () => {
    const document = runTargets('fade-up target:h1, fade-left target:h1')
    expect(document.targets).toHaveLength(1)
    expect(document.targets[0]!.plan.fxNames).toEqual(['fade-up'])
    expect(document.targets[0]!.plan.warnings.join()).toContain('cannot compose')
  })
})

describe('compileTargets — element-scoped facts are merged across every group', () => {
  it('folds the strictest reduced-motion policy onto every group, not just the one that declared it', () => {
    // flip-reorder declares reducedMotion: 'disable'; fade-up declares 'shorten'. Both groups must
    // see 'disable' — `rm:`/reduced-motion is the one fact still merged element-wide after D-B.4
    // (see host-facts.ts's module comment): a `disable` anywhere disables the gate everywhere,
    // whatever else has become per-group.
    const document = runTargets('flip-reorder target:.list, fade-up')
    for (const target of document.targets) expect(target.plan.reducedMotion).toBe('disable')
  })

  // Reverses the plan's D-B.4: a `target:` group is a derived host in its own right, so its
  // `channels` (and `supportedActivations`/`supportedTimelines`/`defaultActivation`) are its own
  // rather than a union/intersection across the whole document — see `host-facts.ts`'s module
  // comment and `compile.ts`'s `compileTargets`. This replaces the old "unions channels across
  // every group" test, which asserted the exact cross-group merge this phase removes.
  it('keeps channels separate per group instead of unioning them across the document', () => {
    const document = runTargets('fade-up target:h1, count-up target:.n')
    const byTarget = new Map(document.targets.map((t) => [t.selector, t.plan]))
    expect(byTarget.get('h1')!.channels).toEqual(expect.arrayContaining(['opacity', 'translate']))
    expect(byTarget.get('h1')!.channels).not.toContain('content')
    expect(byTarget.get('h1')!.channels).not.toContain(SUBTREE_CHANNEL)
    // `count-up` claims the subtree too: it rewrites its host's text node in place.
    expect(byTarget.get('.n')!.channels).toEqual(['content', SUBTREE_CHANNEL])
  })

  it('is the identity for a single, untargeted group — compile() stays byte-identical', () => {
    // The invariant steps 1-4 protect, extended: a document with exactly one group must merge to
    // exactly what that group already computed, character for character.
    const solo = run('fade-up')
    const merged = runTargets('fade-up').targets[0]!.plan
    expect(merged.reducedMotion).toBe(solo.reducedMotion)
    expect(merged.supportedActivations).toEqual(solo.supportedActivations)
    expect(merged.supportedTimelines).toEqual(solo.supportedTimelines)
    expect(merged.channels).toEqual(solo.channels)
  })
})

describe('compileTargets — at: sequences across the whole authored list, before partitioning', () => {
  it('positions a segment in a different target group against its authored neighbour', () => {
    // Same worked example sequence.test.ts asserts for the untargeted case — "start blur-in 200ms
    // before fade-up ends" — except blur-in now lands in a different group entirely.
    const document = runTargets('fade-up 600ms, blur-in target:h1 400ms at:-200ms')
    const targeted = document.targets.find((t) => t.selector === 'h1')!
    const delay = targeted.plan.declarations['animation-delay']!.replace(/^calc\(/, '').replace(/\)$/, '')
    expect(delay).toBe(
      'var(--kui-reveal-delay, 0ms) + 600ms - 200ms + var(--kui-i, 0) * var(--kui-stagger, 0ms)',
    )
  })

  it('leaves the untargeted first segment exactly as it compiled before target: existed', () => {
    const document = runTargets('fade-up 600ms, blur-in target:h1 400ms at:-200ms')
    const host = document.targets.find((t) => t.selector === '')!
    expect(host.plan.declarations['animation-delay']).toBe(
      'calc(var(--kui-reveal-delay, 0ms) + var(--kui-i, 0) * var(--kui-stagger, 0ms))',
    )
  })
})

describe('compileTargets — requiresOwnSubtree refuses relocation', () => {
  it('drops target: on a preset whose CSS reaches past itself, and keeps the effect on the host', () => {
    const document = runTargets('card-flip-x target:.face')
    expect(document.targets).toHaveLength(1)
    expect(document.targets[0]!.selector).toBe('')
    expect(document.targets[0]!.plan.fxNames).toEqual(['card-flip-x'])
  })

  it('warns by name when it drops the target', () => {
    const document = runTargets('card-flip-x target:.face')
    expect(document.warnings.join()).toContain('card-flip-x')
    expect(document.warnings.join()).toContain('cannot be retargeted')
  })

  it('reports a repeated host activation conflict once', () => {
    const { targets, warnings } = runTargets(
      'fade-up on:hover, card-flip-x target:.front on:enter, card-flip-y target:.back on:enter',
    )
    expect(targets.map(({ selector }) => selector)).toEqual([''])
    expect(warnings.filter((warning) => warning.startsWith('conflicting activations'))).toEqual([
      'conflicting activations "hover" and "enter"',
    ])
  })

  it('does not warn for a preset that may be retargeted', () => {
    expect(runTargets('fade-up target:h1').warnings.join()).not.toContain('cannot be retargeted')
  })
})

/**
 * Segment-scoped hoists (D-B) — the owner's flip-card example, reconstructed from the plan's own
 * bug-1 sentence (`docs`/the project's task list/`AI-Dev-Shop` carry no verbatim string to quote
 * instead): three groups, a `timeline:view` written only on the `target:video` segment. Before
 * this phase,
 * `timeline:view` hoisted element-wide (`parse.ts`'s old unconditional `HOISTS.timeline`) and
 * `flip-card`'s group inherited it, so `mergeHostFacts` intersected `card-toggle`'s
 * `supportedTimelines: ['time']` with `parallax-scale`'s `['view','scroll','pin']` down to `[]` and
 * every group falsely warned "does not support timeline". `scopeHoists` + per-group facts fix both
 * halves: the video group gets its own `view` timeline, the host group never sees it at all.
 */
describe('compileTargets — segment-scoped hoists (the flip-card regression)', () => {
  it('scopes timeline:view to only the target: segment that wrote it', () => {
    const document = runTargets(
      'flip-card trigger:hover, parallax-scale target:video timeline:view, pop target:.yt-play',
    )
    expect(document.targets).toHaveLength(3)
    const bySelector = new Map(document.targets.map((t) => [t.selector, t]))

    expect(bySelector.get('')!.plan.fxNames).toEqual(['flip-card'])
    // The regression this test guards: the HOST group must not see `timeline:view` at all, and
    // must not warn about a mismatch that was never really there.
    expect(bySelector.get('')!.hoists).toBeUndefined()
    expect(bySelector.get('')!.plan.warnings.join()).not.toContain('does not support timeline')

    expect(bySelector.get('video')!.hoists?.timeline).toBe('view')
    expect(bySelector.get('video')!.plan.fxNames).toEqual(['parallax-scale'])
    expect(bySelector.get('video')!.plan.warnings.join()).not.toContain('does not support timeline')

    expect(bySelector.get('.yt-play')!.plan.fxNames).toEqual(['pop'])
    expect(bySelector.get('.yt-play')!.hoists).toBeUndefined()
  })
})

it('inherits a host range, scopes an override, and drops the inherited range for a new timeline', () => {
  const source = "parallax-y timeline:view range:'cover 45% cover 80%', parallax-y target:h2, " +
    "parallax-y target:p range:'entry 0% cover 35%'"
  const parsed = parse(source)
  const base = resolveConfig({ source, on: null, threshold: null }, parsed)
  const compiled = compileTargets(parsed, registry, base.timeline)
  const [host, inherited, override] = compiled.targets
  expect(host!.hoists).toBeUndefined()
  expect(resolveGroupConfig(base, inherited!.hoists)).toMatchObject({ timeline: 'view', range: 'cover 45% cover 80%' })
  expect(resolveGroupConfig(base, override!.hoists)).toMatchObject({ timeline: 'view', range: 'entry 0% cover 35%' })
  const splitOverride = runTargets("parallax-y split:words range:'entry 10% cover 50%'").targets[0]!
  expect(resolveGroupConfig(base, splitOverride.hoists)).toMatchObject({ timeline: 'view', range: 'entry 10% cover 50%' })
  const split = runTargets("parallax-y split:words timeline:'scroll inline --row'").targets[0]!
  expect(resolveGroupConfig(base, split.hoists)).toMatchObject({
    timeline: 'scroll', timelineAxis: 'inline', timelineName: '--row', range: '',
  })
})

describe('scopeHoists — folding a declaring/unknown segment’s hoists back element-wide', () => {
  it('folds an unknown name’s scoped hoist onto the element instead of leaving it group-scoped', () => {
    // `bogus-effect` never resolves, so `staysOnHost` takes its `!resolved` branch — same as a
    // primitive that owns `target` itself (the six `scroll-mechanics`/`forms` primitives): there is
    // no group for `on:hover` to scope to, so it belongs on the element, exactly where an untargeted
    // `on:hover` would have landed.
    const folded = scopeHoists(parse('bogus-effect target:.a on:hover'), catalogRegistry())
    expect(folded.activation).toBe('hover')
    expect(folded.specs[0]!.hoists).toBeUndefined()
    expect(folded.specs[0]!.params.target).toBe('.a')
  })
})

describe('compileTargets — conflicting hoists within one target: group', () => {
  it('keeps the first-authored value and warns by name on a later disagreement', () => {
    const document = runTargets('fade-up target:.a threshold:40%, blur-in target:.a threshold:80%')
    const group = document.targets.find((t) => t.selector === '.a')!
    expect(group.hoists?.threshold).toBe('40%')
    expect(group.plan.warnings.join()).toContain(
      'conflicting thresholds "40%" and "80%" in one target: group — the first wins',
    )
  })
})

describe('compileTargets — at: across groups with different triggers', () => {
  it('warns when an at:-positioned segment’s own trigger differs from its neighbour’s', () => {
    const document = runTargets(
      'fade-up target:h1 on:enter 600ms, blur-in target:p on:hover 400ms at:-200ms',
    )
    expect(document.warnings.join()).toContain(
      "may start on a different trigger — the offset is relative to each one's own start",
    )
    expect(document.warnings.join()).toContain('"blur-in"')
    expect(document.warnings.join()).toContain('"fade-up"')
  })
})

describe('compileTargets — 9b unquoted target: selectors surface as a document warning', () => {
  it('names the stray segment and marks it as a suspect selector', () => {
    const document = runTargets('pop target:.a, .b')
    expect(document.suspectSelectors).toEqual(['.b'])
    expect(document.warnings.join()).toContain('target:.a')
    expect(document.warnings.join()).toContain('.b')
  })
})

describe('compile() — legacy single-plan contract', () => {
  it('returns the host group’s plan when a host group exists', () => {
    const plan = run('fade-up, blur-in target:h1')
    expect(plan.fxNames).toEqual(['fade-up'])
  })

  it('returns the sole group’s plan when everything was retargeted', () => {
    const plan = run('fade-up target:h1')
    expect(plan.fxNames).toEqual(['fade-up'])
  })
})

describe('shared groups with CSS step gaps', () => {
  it('keeps a safe track gap when a scoped spread or another track’s gap is invalid', () => {
    const group = runTargets("tween x:10 split:chars cascade:110ms spread:'20ms; nope', " +
      "tween rotate:20deg split:chars cascade:'30ms; nope'").targets[0]!
    const delay = group.plan.declarations['animation-delay']!
    expect(delay).toContain('var(--kui-i, 0) * (110ms)')
    expect(delay).toContain('var(--kui-i, 0) * var(--kui-stagger, 0ms)')
    expect(delay).not.toContain('nope')
  })

  it('does not treat a JavaScript step as having its own CSS track gap', () => {
    const { targets } = runTargets('tween x:10 target:li, count-up target:li cascade:90ms')
    const group = targets[0]!
    expect(group.hoists?.cascade).toBe('90ms')
    expect(group.plan.jsEffects.map(({ trackCascadeStep }) => trackCascadeStep)).toEqual([undefined])
    expect(group.plan.declarations['animation-delay']).toContain('var(--kui-i, 0) * var(--kui-stagger, 0ms)')
  })

  it.each(['split:chars', 'target:li'])('keeps track gaps and a fallback in one %s group', (selector) => {
    const source = `tween x:10 ${selector} cascade:110ms, tween rotate:20deg ${selector} cascade:180ms, tween opacity:0.5 ${selector}`
    const { targets } = runTargets(source)
    expect(targets).toHaveLength(1)
    const group = targets[0]!
    expect(group.hoists?.cascade).toBe('110ms')
    expect(group.plan.warnings).toEqual([])
    expect(group.plan.keyframeNames).toEqual(['kui-tween-to-translate', 'kui-tween-to-rotate', 'kui-tween-to-opacity'])
    expect(group.plan.declarations['animation-delay']).toContain('var(--kui-i, 0) * (110ms)')
    expect(group.plan.declarations['animation-delay']).toContain('var(--kui-i, 0) * (180ms)')
    expect(group.plan.declarations['animation-delay']).toContain('var(--kui-i, 0) * var(--kui-stagger, 0ms)')
    const pin = compileTargets(parse(source), registry, 'pin').targets[0]!.plan.declarations['animation-delay']
    expect(pin).toContain('max(')
    expect(pin).toContain('(var(--kui-stagger-count, 1) - 1) * (110ms)')
    expect(pin).toContain('(var(--kui-stagger-count, 1) - 1) * (180ms)')
  })

  it('leaves the shared spread budget in charge of every track', () => {
    const group = runTargets('tween x:10 split:chars cascade:110ms spread:360ms, tween rotate:20deg split:chars cascade:180ms').targets[0]!
    const delay = group.plan.declarations['animation-delay']!
    expect(delay).not.toContain('110ms')
    expect(delay).not.toContain('180ms')
    expect(delay.match(/--kui-stagger,/g)).toHaveLength(2)
  })
})
