/**
 * Local showcase server.
 *
 * Serves `demo/` at the site root, so `http://localhost:8934/` opens the showcase directly
 * instead of being nested under `/demo/`. `docs/*.md` is mapped in separately from the repo-level
 * `docs/` folder, since `demo/docs.html` fetches catalog/design docs from there and they
 * live outside `demo/`.
 */
import { createServer } from 'node:http'
import { readFile, stat } from 'node:fs/promises'
import { createReadStream, watch } from 'node:fs'
import { spawn } from 'node:child_process'
import { extname, join, normalize, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const PORT = process.env.PORT ?? 8934
const ROOT = fileURLToPath(new URL('..', import.meta.url))
const DEMO_ROOT = join(ROOT, 'demo')
const DOCS_ROOT = join(ROOT, 'docs')

// Start build watchers in dev mode.
//
// Stopping this server must stop every watcher it started, however it is stopped:
// - Each watcher gets its own process group (`detached`), so one signal reaches npx and the
//   watcher it runs. On INT/TERM/HUP and on a normal exit the server signals each whole group.
// - Each watcher's stdin is a pipe from this process. When this process dies, even by SIGKILL,
//   the pipe closes, and esbuild `--watch` and tailwind `--watch` exit when stdin closes. That is
//   why this uses plain `--watch`, not `--watch=forever`, which ignores a closed stdin.
if (process.env.NODE_ENV !== 'production') {
  console.log('Starting build watchers...')
  let stopping = false
  const spawnOpts = { stdio: ['pipe', 'inherit', 'inherit'], cwd: ROOT, detached: true }
  // Intentionally unminified here, unlike package.json's `build` step: watch-mode dev is for
  // debugging demo/kuinetic.js directly (no source map in this loop), so keep it readable.
  const watchers = [
    ['esbuild', 'src/index.ts', '--bundle', '--format=iife', '--global-name=kuinetic', '--outfile=demo/kuinetic.js', '--watch'],
    ['esbuild', 'src/css/index.css', '--bundle', '--outfile=demo/kuinetic.css', '--watch'],
    ['@tailwindcss/cli', '-i', 'demo/tailwind-entry.css', '-o', 'demo/tailwind.css', '--watch'],
  ].map((args) => {
    const child = spawn('npx', args, spawnOpts)
    child.on('error', (error) => console.error(`Watcher ${args[0]} failed to start: ${error.message}`))
    child.on('exit', (code, signal) => {
      if (!stopping) console.error(`Watcher ${args[0]} ${args[1]} stopped (code ${code}, signal ${signal}).`)
    })
    return child
  })
  const stopWatchers = () => {
    stopping = true
    for (const child of watchers) {
      if (child.pid === undefined || child.exitCode !== null || child.signalCode !== null) continue
      try {
        process.kill(-child.pid, 'SIGTERM')
      } catch (error) {
        if (error.code !== 'ESRCH') console.error(`Could not stop watcher group ${child.pid}: ${error.message}`)
      }
    }
  }
  process.on('exit', stopWatchers)
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
    process.on(signal, () => {
      stopWatchers()
      process.exit(128 + ({ SIGHUP: 1, SIGINT: 2, SIGTERM: 15 })[signal])
    })
  }
}

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ico': 'image/x-icon',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
}

/** Resolves a URL path to a file under `base`, refusing to escape it via `..` traversal. */
function resolveWithin(base, urlPath) {
  const resolved = normalize(join(base, decodeURIComponent(urlPath)))
  if (resolved !== base && !resolved.startsWith(base + sep)) return null
  return resolved
}

async function resolveFile(pathname) {
  const base = pathname.startsWith('/docs/') ? DOCS_ROOT : DEMO_ROOT
  const relative = pathname.startsWith('/docs/') ? pathname.slice('/docs'.length) : pathname

  let target = resolveWithin(base, relative)
  if (!target) return null

  if (target.endsWith(sep) || target === base) target = join(target, 'index.html')

  try {
    const stats = await stat(target)
    if (stats.isDirectory()) target = join(target, 'index.html')
    return target
  } catch {
    return null
  }
}

/**
 * Parses a single `bytes=` Range header against a file of `size` bytes. Returns `{ start, end }`
 * (inclusive), `null` to fall back to a full 200 (absent, malformed or multi-range — all valid to
 * ignore), or `'unsatisfiable'` for a well-formed range that lies outside the file.
 */
function parseRange(header, size) {
  const match = /^bytes=(\d*)-(\d*)$/.exec(header?.trim() ?? '')
  if (!match || (match[1] === '' && match[2] === '')) return null
  return match[1] === '' ? parseSuffixRange(match[2], size) : parseExplicitRange(match[1], match[2], size)
}

function parseSuffixRange(suffix, size) {
  // Suffix form `bytes=-N`: the last N bytes.
  const length = Number(suffix)
  if (length === 0) return 'unsatisfiable'
  const start = Math.max(0, size - length)
  const end = size - 1
  if (start >= size) return 'unsatisfiable'
  return { start, end }
}

function parseExplicitRange(first, last, size) {
  const start = Number(first)
  const end = last === '' ? size - 1 : Math.min(Number(last), size - 1)
  if (end < start && last !== '') return null
  if (start >= size) return 'unsatisfiable'
  return { start, end }
}

/**
 * Streams a file as-is, honouring byte ranges so `<video>` can seek (Chrome won't scrub a
 * response that doesn't advertise `Accept-Ranges`).
 */
async function sendStatic(req, res, file, type) {
  const { size } = await stat(file)
  const range = parseRange(req.headers.range, size)

  if (range === 'unsatisfiable') {
    res.writeHead(416, { 'Content-Range': `bytes */${size}`, 'Accept-Ranges': 'bytes', 'Content-Length': 0 })
    res.end()
    return
  }

  const { start, end } = range ?? { start: 0, end: size - 1 }
  const headers = { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Content-Length': size === 0 ? 0 : end - start + 1 }
  if (range) headers['Content-Range'] = `bytes ${start}-${end}/${size}`
  res.writeHead(range ? 206 : 200, headers)

  if (req.method === 'HEAD' || size === 0) {
    res.end()
    return
  }
  createReadStream(file, { start, end })
    .on('error', () => res.destroy())
    .pipe(res)
}

let clients = []
let reloadTimeout = null
function triggerReload() {
  if (reloadTimeout) clearTimeout(reloadTimeout)
  reloadTimeout = setTimeout(() => {
    clients.forEach(res => res.write('data: reload\n\n'))
  }, 100)
}

if (process.env.NODE_ENV !== 'production') {
  watch(DEMO_ROOT, { recursive: true }, triggerReload)
  watch(DOCS_ROOT, { recursive: true }, triggerReload)
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`)
  
  if (url.pathname === '/livereload') {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      'Connection': 'keep-alive',
    })
    clients.push(res)
    req.on('close', () => {
      clients = clients.filter(c => c !== res)
    })
    return
  }

  const file = await resolveFile(url.pathname)

  if (!file) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' })
    res.end('404 Not Found')
    return
  }

  try {
    const type = MIME_TYPES[extname(file)] ?? 'application/octet-stream'

    if (type === 'text/html; charset=utf-8' && process.env.NODE_ENV !== 'production') {
      let html = await readFile(file, 'utf-8')
      const script = `<script>new EventSource('/livereload').onmessage = () => location.reload()</script>`
      if (html.includes('</body>')) {
        html = html.replace('</body>', `${script}</body>`)
      } else {
        html += script
      }
      res.writeHead(200, { 'Content-Type': type })
      res.end(html)
    } else {
      await sendStatic(req, res, file, type)
    }
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' })
    res.end('404 Not Found')
  }
})

server.listen(PORT, () => {
  console.log(`Showcase running at http://localhost:${PORT}/`)
})
