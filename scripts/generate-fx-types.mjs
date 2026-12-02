/**
 * Generate `src/shared/fx-params.generated.ts`, the per-effect parameter types behind the typed
 * `fx` object. The text comes from `src/effects/fx-types-source.ts`, bundled here the way
 * `generate-preset-css.mjs` bundles the catalog, so the registry is the one source of truth.
 */
import { execFileSync } from 'node:child_process'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const tmpDir = `${root}.generated-fx-tmp`
const catalogBundle = `${tmpDir}/effects.mjs`
const sourceBundle = `${tmpDir}/fx-types-source.mjs`
const outFile = `${root}src/shared/fx-params.generated.ts`

function bundle(entry, outfile) {
  execFileSync('npx', ['esbuild', entry, '--bundle', '--format=esm', `--outfile=${outfile}`], { stdio: 'pipe' })
}

async function main() {
  mkdirSync(tmpDir, { recursive: true })
  bundle(`${root}src/effects/index.ts`, catalogBundle)
  bundle(`${root}src/effects/fx-types-source.ts`, sourceBundle)
  const { createRegistry } = await import(catalogBundle)
  const { renderEffectParamsMap } = await import(sourceBundle)
  writeFileSync(outFile, renderEffectParamsMap(createRegistry()))
  rmSync(tmpDir, { recursive: true, force: true })
  console.log('wrote src/shared/fx-params.generated.ts')
}

main().catch((error) => {
  rmSync(tmpDir, { recursive: true, force: true })
  console.error(error)
  process.exit(1)
})
