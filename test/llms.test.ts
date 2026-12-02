import { execFileSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execPath } from 'node:process'
import { fileURLToPath } from 'node:url'
import { afterAll, beforeAll, expect, it } from 'vitest'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const DOCS = ['catalog.md', 'getting-started.md']
let fixture: string

beforeAll(() => {
  // Run the real generator without writing to the repo's deploy tree.
  fixture = mkdtempSync(join(tmpdir(), 'kuinetic-llms-'))
  for (const dir of ['docs', 'demo', 'scripts']) mkdirSync(join(fixture, dir))
  for (const doc of DOCS) copyFileSync(join(ROOT, 'docs', doc), join(fixture, 'docs', doc))
  const script = 'scripts/generate-llms.mjs'
  copyFileSync(join(ROOT, script), join(fixture, script))
  execFileSync(execPath, [join(fixture, script)])
})

afterAll(() => {
  if (fixture) rmSync(fixture, { recursive: true, force: true })
})

it('llms index links to deployed documentation', () => {
  const index = readFileSync(join(fixture, 'demo', 'llms.txt'), 'utf8')
  const deployedDocs = ['/docs/getting-started.md', '/docs/catalog.md']
  expect(index).toMatch(/^# kUInetic\n\n> [^\n]+\n\n## Docs\n\n/)
  expect(Array.from(index.matchAll(/\]\(([^)]+)\)/g), (link) => link[1]))
    .toEqual([...deployedDocs, '/llms-full.txt'])
  for (const path of deployedDocs) expect(existsSync(join(ROOT, 'demo', path.slice(1)))).toBe(true)
  expect(existsSync(join(fixture, 'demo', 'llms-full.txt'))).toBe(true)
})

it('llms-full matches both canonical docs with working links', () => {
  const full = readFileSync(join(fixture, 'demo', 'llms-full.txt'), 'utf8')
  const expected = DOCS.map((doc) => readFileSync(join(ROOT, 'docs', doc), 'utf8')
    .replaceAll('](?doc=', '](/docs.html?doc=')
    .replaceAll('](getting-started.md#', '](/docs/getting-started.md#')
    .trimEnd()).join('\n\n---\n\n')
  expect(full).toBe(`${expected}\n`)
})
