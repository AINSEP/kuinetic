import { describe, expect, it } from 'vitest'
import { registerAdvanced } from '../src/advanced/index.js'
import { createRegistry } from '../src/effects/index.js'
// @ts-expect-error The Node build helper is plain JavaScript and outside the TS project.
import { renderQaPages } from '../scripts/qa-pages.mjs'

describe('visual QA generation', () => {
  it('gives every registered name one row, with editable fixture markup and a replay control', () => {
    const core = createRegistry()
    const registry = createRegistry()
    registerAdvanced(registry)
    const pages: Record<string, string> = renderQaPages(core, registry)
    const html = Object.values(pages).join('\n')
    const names = [...html.matchAll(/<li id="([^"]+)" data-probe>/g)]
      .map(match => match[1]!)
      .sort((a, b) => a.localeCompare(b))
    expect(names).toEqual(registry.names())
    expect(html.match(/data-replay>Replay/g)).toHaveLength(names.length)
    expect(html.match(/<textarea /g)).toHaveLength(names.length)
    expect(pages['index.html']).toContain('data-kui=&quot;tween x:80 opacity:0.3')
    expect(pages['interactive.html']).toContain('id="carousel-stack" data-probe')
    expect(pages['advanced.html']).toContain('id="audio-mic" data-probe')
  })
})
