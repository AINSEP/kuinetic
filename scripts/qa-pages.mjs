import { fixtureFor } from './qa-probes.mjs'

const pages = {
  'index.html': 'CSS keyframes',
  'interactive.html': 'Interactive and scroll',
  'advanced.html': 'Advanced',
}

const escapeHtml = (value) => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')

function row(name, effect) {
  const { markup, hint } = fixtureFor(name, effect)
  return `<li id="${escapeHtml(name)}" data-probe>
  <div class="row"><a href="#${escapeHtml(name)}"><code>${escapeHtml(name)}</code></a>
    <button type="button" data-replay>Replay</button></div>
  <p>${escapeHtml(hint)}</p>
  <div data-preview></div>
  <details><summary>Fixture markup</summary>
    <textarea aria-label="${escapeHtml(name)} fixture markup" rows="5" spellcheck="false">${escapeHtml(markup)}</textarea>
  </details>
</li>`
}

function renderPage(title, rows) {
  const nav = Object.entries(pages).map(([file, label]) => `<a href="${file}">${label}</a>`).join(' ')
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title} | kUInetic visual QA</title>
<link rel="stylesheet" href="kuinetic.css"><link rel="stylesheet" href="../qa.css">
<script defer src="replay.js"></script></head>
<body><header><h1>${title}</h1><nav aria-label="Visual QA pages">${nav}</nav>
<p>Replay mounts a fresh preview. Edit fixture markup to supply custom parts or parameters.</p></header>
<main><ol>${rows.join('\n')}</ol></main></body></html>\n`
}

function fileFor(core, name, effect) {
  if (!core.has(name)) return 'advanced.html'
  return effect.primitive.renderer === 'css-keyframes' ? 'index.html' : 'interactive.html'
}

export function renderQaPages(core, registry) {
  const rows = { 'index.html': [], 'interactive.html': [], 'advanced.html': [] }
  for (const name of registry.names()) {
    const effect = registry.resolve(name)
    rows[fileFor(core, name, effect)].push(row(name, effect))
  }
  return Object.fromEntries(Object.entries(pages).map(([file, title]) => [file, renderPage(title, rows[file])]))
}
