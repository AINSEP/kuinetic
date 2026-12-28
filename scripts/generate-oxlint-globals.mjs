/**
 * Write `.oxlintrc.globals.json`: the `no-restricted-globals` lists for the two host-free folders.
 * `.oxlintrc.json` cannot compute them, and a hand-kept copy would fall behind the `globals` package.
 *
 *   node scripts/generate-oxlint-globals.mjs           write the file
 *   node scripts/generate-oxlint-globals.mjs --check   fail if the file is out of date
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import globals from 'globals'

const target = fileURLToPath(new URL('../.oxlintrc.globals.json', import.meta.url))

const override = (files, names, message) => {
  const entries = names.map((name) => `        ${JSON.stringify({ name, message })}`)
  return `    {
      "files": ${JSON.stringify(files)},
      "rules": { "no-restricted-globals": [
        "error",
${entries.join(',\n')}
      ] }
    }`
}

const browser = Object.keys(globals.browser)
const overrides = [
  override(['src/shared/**/*.ts'], browser, 'src/shared is host-free: take what you need as a parameter instead.'),
  override(
    ['src/native/**/*.{ts,tsx}'],
    browser.filter((name) => name !== 'console'), // React Native provides `console`.
    'src/native has no DOM: use React Native APIs, or take what you need as a parameter.',
  ),
]
const text = `{
  "overrides": [
${overrides.join(',\n')}
  ]
}
`

if (!process.argv.includes('--check')) {
  writeFileSync(target, text)
  console.log('wrote .oxlintrc.globals.json')
} else if (readFileSync(target, 'utf8').replaceAll('\r\n', '\n') !== text) {
  console.error('.oxlintrc.globals.json is out of date: run `npm run generate:lint-globals`')
  process.exit(1)
}
