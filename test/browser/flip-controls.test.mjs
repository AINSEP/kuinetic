import { fileURLToPath } from 'node:url'
import { createChecker } from '../../scripts/browser-harness.mjs'

export const name = 'flip-controls'

export async function run({ browser }) {
  const { check, results } = createChecker()
  const page = await browser.newPage({ viewport: { width: 1200, height: 800 } })
  await page.route('**://**', (route) => route.request().url().startsWith('file://') ? route.continue() : route.abort())
  await page.goto(`file://${fileURLToPath(new URL('../../demo/interactive.html', import.meta.url))}`)
  await page.waitForFunction(() => window.__kui !== undefined)

  const filtered = await page.evaluate(async () => {
    const button = document.querySelector('#filter-controls [value="classic"]')
    const cards = [...document.querySelectorAll('#filter-gallery > *')]
    // Override the demo's own [hidden] fallback so the library must hide excluded cards.
    cards.forEach((card, index) => { card.style.display = index % 2 ? 'flex' : 'grid' })
    button.click()
    await new Promise(requestAnimationFrame)
    const visible = cards.filter((card) => getComputedStyle(card).display !== 'none')
    return { tones: visible.map((child) => child.dataset.tone), pressed: button.getAttribute('aria-pressed') }
  })
  check('the filter buttons control item visibility and selected state',
    filtered.tones.length === 3 && filtered.tones.every((tone) => tone === 'classic') && filtered.pressed === 'true',
    JSON.stringify(filtered))

  const sorted = await page.evaluate(async () => {
    const grid = document.querySelector('#sort-grid')
    document.querySelector('#sort-asc').click()
    await new Promise(requestAnimationFrame)
    return {
      sizes: [...grid.children].map((child) => Number(child.dataset.size)),
      animating: [...grid.children].some((child) => child.getAnimations().length > 0),
    }
  })
  check('the sort button changes DOM order and the existing FLIP observer animates the move',
    sorted.sizes.join() === '18,80,120,260' && sorted.animating, JSON.stringify(sorted))

  const shuffled = await page.evaluate(() => {
    const grid = document.querySelector('#shuffle-grid')
    const order = () => [...grid.querySelectorAll('img')].map((img) => img.src).join()
    const before = order()
    document.querySelector('#shuffle-btn').click()
    const after = order()
    document.querySelector('#shuffle-btn').click()
    const again = order()
    document.querySelector('#shuffle-controls [value="futuristic"]').click()
    return {
      changed: before !== after && after !== again,
      tones: [...grid.querySelectorAll(':scope > :not([hidden])')].map((child) => child.dataset.tone),
    }
  })
  check('repeat shuffles and filtering share the same layout observer',
    shuffled.changed && shuffled.tones.join() === 'futuristic,futuristic', JSON.stringify(shuffled))
  await page.close()
  return results
}
