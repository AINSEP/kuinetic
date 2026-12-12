import { mkdir, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
import { renderQaPages } from './qa-pages.mjs'

const root = fileURLToPath(new URL('..', import.meta.url))
const output = new URL('../qa/generated/', import.meta.url)
const bundle = await build({
  absWorkingDir: root, bundle: true, platform: 'node', format: 'esm', write: false,
  stdin: {
    resolveDir: root,
    contents: "export { createRegistry } from './src/effects/index.ts'; export { registerAdvanced } from './src/advanced/index.ts'",
  },
})
const { createRegistry, registerAdvanced } = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`)
const core = createRegistry()
const registry = registerAdvanced(createRegistry())
await mkdir(output, { recursive: true })
await build({
  absWorkingDir: root, bundle: true, outdir: fileURLToPath(output),
  entryPoints: { replay: 'scripts/qa-replay.mjs', kuinetic: 'src/css/index.css' },
})
for (const [file, html] of Object.entries(renderQaPages(core, registry))) {
  await writeFile(new URL(file, output), html)
}
console.log(`Wrote ${registry.names().length} preset rows under qa/generated/`)
