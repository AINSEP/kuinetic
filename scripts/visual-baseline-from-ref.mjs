/**
 * Write the effect-canary baselines as another commit renders them, so `test:visual:built` can then
 * compare the current build against that commit on the same machine.
 *
 *   node scripts/visual-baseline-from-ref.mjs <ref>
 *
 * Baselines are not committed because pixels differ between operating systems and font stacks, so
 * a baseline only means something on the machine that wrote it. This is what gives CI one: it checks
 * the ref out into a temporary worktree, builds its library, and photographs it with *this* tree's
 * harness and fixture, so the only thing that can differ is what the library renders.
 */
import { execFileSync } from 'node:child_process'
import { cpSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const ref = process.argv[2]
if (!ref) {
  console.error('usage: node scripts/visual-baseline-from-ref.mjs <ref>')
  process.exit(1)
}

const HARNESS = [
  'scripts/browser-harness.mjs',
  'scripts/visual-compare.mjs',
  'scripts/visual-regression.mjs',
  'test/browser/fixtures/visual-regression.html',
]
const BASELINES = 'test/browser/baselines'

const parent = mkdtempSync(join(tmpdir(), 'kuinetic-baseline-'))
const tree = join(parent, 'tree')
const run = (command, args, cwd) => execFileSync(command, args, { cwd, stdio: 'inherit' })

try {
  run('git', ['worktree', 'add', '--detach', tree, ref], root)
  run('npm', ['ci', '--no-audit', '--no-fund'], tree)
  run('npm', ['run', 'build'], tree)
  for (const file of HARNESS) cpSync(join(root, file), join(tree, file))
  run(process.execPath, ['scripts/visual-regression.mjs', '--update'], tree)
  rmSync(join(root, BASELINES), { recursive: true, force: true })
  cpSync(join(tree, BASELINES), join(root, BASELINES), { recursive: true })
} finally {
  rmSync(parent, { recursive: true, force: true })
  run('git', ['worktree', 'prune'], root)
}
