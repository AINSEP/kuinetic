/**
 * Generate the LLM docs at the site root (`demo/`), alongside the deployed Markdown
 * copies produced by `sync-demo-docs.mjs`. The source of truth stays in `docs/`.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const SOURCE_DIR = join(ROOT, 'docs')
const TARGET_DIR = join(ROOT, 'demo')

const index = `# kUInetic

> kUInetic is a declarative web animation library that adds effects through HTML attributes.

## Docs

- [Getting Started](/docs/getting-started.md)
- [Effect Catalog](/docs/catalog.md)
- [Full documentation](/llms-full.txt)
`

function readDoc(file) {
  const markdown = readFileSync(join(SOURCE_DIR, file), 'utf8')

  // Tab queries are relative to the docs viewer; sibling Markdown is relative to /docs/.
  // Keep any fragments and leave same-document anchors and absolute URLs alone.
  return markdown
    .replaceAll('](?doc=', '](/docs.html?doc=')
    .replace(/\]\((?:\.\/)?([\w-]+\.md)(?=[)#\s])/g, '](/docs/$1')
    .trimEnd()
}

const full = ['catalog.md', 'getting-started.md']
  .map(readDoc)
  .join('\n\n---\n\n')

writeFileSync(join(TARGET_DIR, 'llms.txt'), index)
writeFileSync(join(TARGET_DIR, 'llms-full.txt'), `${full}\n`)

console.log('generate-llms: wrote demo/llms.txt and demo/llms-full.txt')
