/**
 * Generate the default catalog's fx types and the native supplement for the opt-in tiers.
 * Both use the same registry-based renderer; native imports only the resulting types.
 */
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const outputPath = 'src/shared/fx-params.generated.ts'
const nativePath = 'src/native/fx-params.generated.ts'

function bundle(entry, outfile) {
  execFileSync('npx', ['esbuild', entry, '--bundle', '--format=esm', `--outfile=${outfile}`], { stdio: 'pipe' })
}

async function renderTypes() {
  const tmpDir = mkdtempSync(`${root}.generated-fx-`)
  const entry = `${tmpDir}/entry.ts`
  const bundled = `${tmpDir}/types.mjs`
  try {
    writeFileSync(entry, `
      import { Registry } from '../src/core/registry.ts'
      import { createRegistry } from '../src/effects/index.ts'
      import { renderEffectParamsMap } from '../src/effects/fx-types-source.ts'
      import { registerAdvanced } from '../src/advanced/index.ts'
      import { register3D } from '../src/3d/index.ts'
      const extra = new Registry()
      register3D(extra)
      registerAdvanced(extra)
      export const shared = renderEffectParamsMap(createRegistry())
      export const native = renderEffectParamsMap(extra).replace("'./fx-value.js'", "'../shared/fx-value.js'")
    `)
    bundle(entry, bundled)
    const { shared, native } = await import(bundled)
    // The renderer emits a lint directive for empty interfaces. This tier may have none.
    const supplemental = native.includes('{\n\n}') ? native : native.slice(native.indexOf('\n') + 1)
    return [[outputPath, shared], [nativePath, supplemental]]
  } finally {
    rmSync(tmpDir, { recursive: true, force: true })
  }
}

async function main() {
  for (const [path, generated] of await renderTypes()) {
    if (process.argv.includes('--check')) {
      // Preserve the web pin against HEAD. Check the native supplement in the worktree so
      // builders can verify it before committing (CI checks a clean checkout).
      const existing = path === outputPath
        ? execFileSync('git', ['show', `HEAD:${path}`], { cwd: root, encoding: 'utf8' })
        : readFileSync(`${root}${path}`, 'utf8')
      if (generated !== existing) throw new Error(`${path} is stale. Run npm run generate:fx and commit the result.`)
      console.log(`checked ${path}`)
    } else {
      writeFileSync(`${root}${path}`, generated)
      console.log(`wrote ${path}`)
    }
  }
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
