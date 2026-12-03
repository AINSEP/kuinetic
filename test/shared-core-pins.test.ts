// Parity pins for the 0.5.0 shared-core extraction (docs/plans/shared-core-0.5.0.md).
//
// The refactor moves platform-free code from `src/core` into `src/shared` behind re-export shims,
// and the web library must not notice. Three things are pinned here, from the pre-refactor tree:
//
// 1. The public export surface of every entry point.
// 2. The bytes of every shipped stylesheet and generated preset block.
// 3. What `compileTargets` produces for the whole catalog plus the multi-segment shapes that pin
//    its order (resolve -> gate/playback filtering -> sequence the unpartitioned list ->
//    partition by target) and its hoist scoping.
//
// If one of these fails after an intentional change, regenerate `fixtures/shared-core-pins.json`
// and say why in the commit. If it fails after a "pure move", the move was not pure.
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import * as advanced from '../src/advanced/index.js'
import * as core from '../src/core/index.js'
import * as effects from '../src/effects/index.js'
import * as root from '../src/index.js'
import * as notes from '../src/notes/index.js'
import * as react from '../src/react/index.js'
import { compileTargets } from '../src/core/compile.js'
import { parse } from '../src/core/parse.js'
import { compileFingerprint } from './support/compile-fingerprint.js'
import { catalogRegistry } from './support/registry.js'

interface Pins {
  exports: Record<string, string[]>
  css: Record<string, string>
  compileFingerprint: string
}

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url))
const pins = JSON.parse(readFileSync(here('./fixtures/shared-core-pins.json'), 'utf8')) as Pins

describe('shared-core pins — export surface', () => {
  const entries: Record<string, object> = {
    'src/index.ts': root,
    'src/core/index.ts': core,
    'src/effects/index.ts': effects,
    'src/advanced/index.ts': advanced,
    'src/notes/index.ts': notes,
    'src/react/index.ts': react,
  }
  for (const [label, namespace] of Object.entries(entries)) {
    it(`${label} exports exactly the pinned names`, () => {
      expect(new Set(Object.keys(namespace))).toEqual(new Set(pins.exports[label]))
    })
  }

  it('kuinetic/react publishes exactly Kui at runtime', async () => {
    // CI runs build:dist before this suite, so the package export resolves to the built module.
    const namespace = await import('kuinetic/react')
    expect(Object.keys(namespace)).toEqual(['Kui'])
  })
})

describe('shared-core pins — stylesheet bytes', () => {
  for (const [file, digest] of Object.entries(pins.css)) {
    it(`${file} is byte-identical`, () => {
      const bytes = readFileSync(here(`../${file}`))
      expect(createHash('sha256').update(bytes).digest('hex')).toBe(digest)
    })
  }
})

describe('shared-core pins — compiler behaviour', () => {
  it('compiles the catalog and the order-sensitive shapes to the pinned plans', () => {
    expect(compileFingerprint(catalogRegistry())).toBe(pins.compileFingerprint)
  })

  it('sequences after the playback filter, so at:after measures the whole surviving repeat', () => {
    // Order pin: `refusePlayback` runs before `resolveSequence`, so the follower waits for the
    // repeat that survived (400ms * 3), not the one iteration that was authored.
    const document = compileTargets(parse('fade-up 400ms repeat:3, blur-in at:after'), catalogRegistry(), 'time')
    const delays = (document.targets[0]!.plan.declarations['animation-delay'] ?? '').split('), calc(')
    expect(delays[1]).toContain('+ 400ms * 3 +')
  })

  it('sequences across the unpartitioned list, then partitions by target', () => {
    const document = compileTargets(parse('fade-up 600ms, blur-in target:h1 400ms at:-200ms'), catalogRegistry(), 'time')
    expect(document.targets.map((target) => target.selector)).toEqual(['', 'h1'])
    const delay = document.targets[1]!.plan.declarations['animation-delay']!
    expect(delay).toContain('600ms - 200ms')
  })

  it('keeps a segment hoist scoped to its own target group', () => {
    const document = compileTargets(
      parse('flip-card trigger:hover, parallax-scale target:video timeline:view'),
      catalogRegistry(),
      'time',
    )
    const byName = new Map(document.targets.map((target) => [target.selector, target]))
    expect(byName.get('')!.hoists).toBeUndefined()
    expect(byName.get('video')!.hoists?.timeline).toBe('view')
  })
})
