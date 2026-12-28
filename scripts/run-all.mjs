/**
 * Run several npm scripts one after another, keep going past a failure, and exit non-zero if any of
 * them failed. `a && b && c` stops at the first failure and hides what the others would have said.
 *
 *   node scripts/run-all.mjs typecheck:lib typecheck:shared
 */
import { spawnSync } from 'node:child_process'

const names = process.argv.slice(2)
if (names.length === 0) {
  console.error('run-all: name at least one npm script')
  process.exit(1)
}

// `npm_execpath` is npm's own entry point, set for every `npm run`; running it through `node` avoids
// needing a shell to find `npm.cmd` on Windows.
const npm = process.env.npm_execpath
const run = (name) =>
  npm
    ? spawnSync(process.execPath, [npm, 'run', name], { stdio: 'inherit' })
    : spawnSync('npm', ['run', name], { stdio: 'inherit' })

const failed = names.filter((name) => run(name).status !== 0)

if (failed.length > 0) {
  console.error(`\nrun-all: FAILED: ${failed.join(', ')} (${failed.length} of ${names.length})`)
  process.exit(1)
}
console.log(`\nrun-all: all ${names.length} passed`)
