/**
 * Verify the `kuinetic/native` package the way an app consumes it.
 *
 * Packs the built package (`npm pack`), copies `examples/native` to a temp dir outside the repo,
 * points its `kuinetic` dependency at the tarball, installs with plain `npm install` (no --force,
 * no --legacy-peer-deps, so the peer ranges must resolve), typechecks it, then runs
 * `expo export` for iOS and Android and inspects each bundle's source map.
 *
 * What it proves: the tarball installs with the SDK 58 peer set, `kuinetic/native` types resolve
 * from the installed package, and Metro resolves `kuinetic/native` through the `exports` map and
 * bundles the emitted worklet-aware JS for both platforms.
 * What it does not prove: anything at runtime on a device or simulator. The bundled module is only
 * checked to be included; gesture and animation behaviour is covered only by the mocked jest
 * suite. Device verification is pending.
 *
 *   "verify:native": "npm run build:dist && node scripts/verify-native.mjs"
 */
import { execFileSync } from 'node:child_process'
import { cpSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const work = mkdtempSync(join(tmpdir(), 'kuinetic-native-'))
const run = (cmd, args, cwd) => execFileSync(cmd, args, { cwd, stdio: 'inherit', env: { ...process.env, CI: '1' } })

const failures = []
try {
  // `--ignore-scripts`: `build:dist` already ran, and prepack would rebuild into the same stdout.
  const packOut = execFileSync('npm', ['pack', '--json', '--ignore-scripts', '--pack-destination', work], {
    cwd: root,
    encoding: 'utf8',
  })
  const [packed] = JSON.parse(packOut)
  const tarball = join(work, packed.filename)
  const pathEmit = 'dist/native/native/path'
  const packedPaths = new Set(packed.files.map((file) => file.path))
  for (const file of ['svg-path-properties.js', 'svg-path-properties.d.ts', 'LICENSE.svg-path-properties', 'README.md']) {
    const path = `${pathEmit}/vendor/${file}`
    if (!packedPaths.has(path)) throw new Error(`native vendor file missing from the tarball: ${path}`)
  }

  const app = join(work, 'app')
  cpSync(join(root, 'examples/native'), app, {
    recursive: true,
    filter: (src) => !/[\\/](node_modules|\.expo|dist|package-lock\.json)$/.test(src),
  })
  const pkgPath = join(app, 'package.json')
  const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'))
  pkg.dependencies.kuinetic = `file:${tarball}`
  writeFileSync(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`)

  run('npm', ['install', '--no-audit', '--no-fund'], app)
  // B06's adapter is private and does not enter the Expo bundle until path travel is wired.
  await import(pathToFileURL(join(app, 'node_modules/kuinetic', pathEmit, 'geometry.js')).href)
  run('npx', ['tsc', '--noEmit'], app)

  for (const platform of ['ios', 'android']) {
    const out = join(app, `dist-${platform}`)
    // Unminified, no Hermes bytecode, with source maps: the map's `sources` names every bundled file.
    run(
      'npx',
      ['expo', 'export', '--platform', platform, '--output-dir', out, '--no-minify', '--no-bytecode', '--source-maps'],
      app,
    )
    const files = readdirSync(join(out, '_expo/static/js', platform))
    const bundle = files.find((f) => f.endsWith('.js'))
    const map = files.find((f) => f.endsWith('.map'))
    if (!bundle || !map) {
      failures.push(`${platform}: export produced no bundle/source map`)
      continue
    }
    // Metro writes an indexed map: one `sections[].map` per module group, each with its `sources`.
    const parsed = JSON.parse(readFileSync(join(out, '_expo/static/js', platform, map), 'utf8'))
    const sources = parsed.sources ?? parsed.sections.flatMap((section) => section.map.sources)
    const entry = sources.find((s) => /node_modules\/kuinetic\/dist\/native\/native\/index\.js$/.test(s))
    if (entry) console.log(`verify:native — OK: ${platform} bundle ${bundle} includes ${entry}`)
    else failures.push(`${platform}: bundle does not contain node_modules/kuinetic/dist/native/native/index.js`)
  }
} finally {
  if (process.env.KUI_KEEP_TMP) console.log(work)
  else rmSync(work, { recursive: true, force: true })
}

if (failures.length > 0) {
  for (const f of failures) console.error(`verify:native — FAIL: ${f}`)
  process.exit(1)
}
console.log('verify:native — OK: tarball installed, typechecked, and exported for iOS and Android')
