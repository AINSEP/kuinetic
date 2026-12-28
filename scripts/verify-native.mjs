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
 * bundles the emitted worklet-aware JS and the example routes for both platforms, without
 * pulling in the web renderer or GPU shader runtime. The same tarball also works in a web-only
 * install with no native peers.
 * What it does not prove: anything at runtime on a device or simulator. The bundled module is only
 * checked to be included; gesture and animation behaviour is covered only by the mocked jest
 * suite. Device verification is pending.
 *
 *   "verify:native": "npm run build:dist && node scripts/verify-native.mjs"
 */
import { execFileSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const work = mkdtempSync(join(tmpdir(), 'kuinetic-native-'))
const run = (cmd, args, cwd) => execFileSync(cmd, args, { cwd, stdio: 'inherit', env: { ...process.env, CI: '1' } })

const nativeEntry = 'dist/native/native/index.js'
const pathEmit = 'dist/native/native/path'
const pathVendor = `${pathEmit}/vendor/svg-path-properties.js`
// Pin the required route set independently of Metro's require.context and the files on disk.
const routes = [
  'Ambient', 'Audio', 'Basics', 'Carousel', 'Catalog', 'Feedback', 'Forms', 'Gestures',
  'Interaction', 'Layout', 'Lists', 'Media', 'MediaDecks', 'Meters', 'Navigation', 'Numbers',
  'Pages', 'Path', 'Scenes', 'Scroll', 'ShowcaseControls', 'Simulation', 'Spatial', 'Svg',
  'Text', 'Tween', 'Visibility', 'Widgets',
].map((name) => `screens/${name}.tsx`)

function requirePaths(required, contains, label) {
  const missing = required.filter((path) => !contains(path))
  if (missing.length) throw new Error(`${label} missing: ${missing.join(', ')}`)
}

function verifyWeb(tarball) {
  const web = join(work, 'web')
  mkdirSync(web)
  run('npm', ['install', '--ignore-scripts', '--no-audit', '--no-fund', tarball], web)
  run(process.execPath, ['--input-type=module', '--eval', `
    import assert from 'node:assert/strict'
    import { readdirSync } from 'node:fs'
    assert.deepEqual(readdirSync('node_modules').filter((name) => /^react-native(?:$|-)/.test(name)), [])
    assert.match(import.meta.resolve('kuinetic'), /\\/node_modules\\/kuinetic\\/dist\\/esm\\/index\\.mjs$/)
    const { kuinetic } = await import('kuinetic')
    assert.equal(typeof kuinetic().start, 'function')
  `], web)
  console.log('verify:native — OK: web entry resolves and imports without React Native peers')
}

function verifyBundle(app, platform) {
  const out = join(app, `dist-${platform}`)
  // No bytecode, with source maps so the assertion inspects the actual dependency graph.
  run('npx', ['expo', 'export', '--platform', platform, '--output-dir', out,
    '--no-minify', '--no-bytecode', '--source-maps'], app)
  const output = join(out, '_expo/static/js', platform)
  const files = readdirSync(output)
  const bundle = files.find((file) => file.endsWith('.js'))
  if (!bundle || !files.includes(`${bundle}.map`)) throw new Error(`${platform}: export produced no bundle/source map`)
  const parsed = JSON.parse(readFileSync(join(output, `${bundle}.map`), 'utf8'))
  const sources = parsed.sources ?? parsed.sections.flatMap((section) => section.map.sources)
  const paths = sources.map((source) => source.replaceAll('\\', '/'))
  const contains = (path) => paths.some((source) => source === path || source.endsWith(`/${path}`))
  requirePaths([nativeEntry, pathVendor].map((path) => `node_modules/kuinetic/${path}`), contains, `${platform} package modules`)
  requirePaths(['App.tsx', ...routes], contains, `${platform} example routes`)

  const kuineticPaths = paths.filter((path) => path.includes('node_modules/kuinetic/'))
    .map((path) => path.split('node_modules/kuinetic/').at(-1))
  // The shared shader options describe unsupported names, but no shader renderer should ship.
  const forbidden = kuineticPaths.filter((path) => !/^dist\/native\/(native|shared)\//.test(path)
    || (path.startsWith('dist/native/shared/shader/') && path !== 'dist/native/shared/shader/options.js'))
  const gl = paths.find((path) => path.includes('node_modules/expo-gl/'))
  if (gl) forbidden.push(gl)
  if (forbidden.length) throw new Error(`${platform} unexpected web/shader modules: ${forbidden.join(', ')}`)
  console.log(`verify:native — OK: ${platform} bundle includes native entry, path vendor and ${routes.length} routes, no web/shader runtime`)
}

try {
  // `--ignore-scripts`: `build:dist` already ran, and prepack would rebuild into the same stdout.
  const packOut = execFileSync('npm', ['pack', '--json', '--ignore-scripts', '--pack-destination', work], {
    cwd: root,
    encoding: 'utf8',
  })
  const [packed] = JSON.parse(packOut)
  const tarball = join(work, packed.filename)
  const packedPaths = new Set(packed.files.map((file) => file.path))
  requirePaths([nativeEntry, pathVendor, ...['svg-path-properties.d.ts', 'LICENSE.svg-path-properties', 'README.md']
    .map((file) => `${pathEmit}/vendor/${file}`)], (path) => packedPaths.has(path), 'tarball')
  verifyWeb(tarball)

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
  // Import the installed adapter, not the checkout's copy.
  await import(pathToFileURL(join(app, 'node_modules/kuinetic', pathEmit, 'geometry.js')).href)
  run('npx', ['tsrs', '--noEmit'], app)

  for (const platform of ['ios', 'android']) verifyBundle(app, platform)
} finally {
  if (process.env.KUI_KEEP_TMP) console.log(work)
  else rmSync(work, { recursive: true, force: true })
}

console.log('verify:native — OK: tarball installed, typechecked, and exported for iOS and Android')
