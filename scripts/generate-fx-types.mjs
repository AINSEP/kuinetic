/**
 * Generate `src/shared/fx-params.generated.ts`, the per-effect parameter types behind the typed
 * `fx` object. The text comes from `src/effects/fx-types-source.ts`, bundled here the way
 * `generate-preset-css.mjs` bundles the catalog, so the registry is the one source of truth.
 */
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const outputPath = 'src/shared/fx-params.generated.ts'

function bundle(entry, outfile) {
  execFileSync('npx', ['esbuild', entry, '--bundle', '--format=esm', `--outfile=${outfile}`], { stdio: 'pipe' })
}

async function renderTypes() {
  const tmpDir = mkdtempSync(`${root}.generated-fx-`)
  const catalogBundle = `${tmpDir}/effects.mjs`
  const sourceBundle = `${tmpDir}/fx-types-source.mjs`
  try {
    bundle(`${root}src/effects/index.ts`, catalogBundle)
    bundle(`${root}src/effects/fx-types-source.ts`, sourceBundle)
    const { createRegistry } = await import(catalogBundle)
    const { renderEffectParamsMap } = await import(sourceBundle)
    return renderEffectParamsMap(createRegistry())
  } finally {
    rmSync(tmpDir, { recursive: true, force: true })
  }
}

async function main() {
  const generated = await renderTypes()
  if (process.argv.includes('--check')) {
    const committed = execFileSync('git', ['show', `HEAD:${outputPath}`], { cwd: root, encoding: 'utf8' })
    if (generated !== committed) {
      throw new Error(`${outputPath} is stale in HEAD. Run npm run generate:fx and commit the result.`)
    }
    console.log(`checked ${outputPath}`)
    return
  }

  writeFileSync(`${root}${outputPath}`, generated)
  console.log(`wrote ${outputPath}`)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
