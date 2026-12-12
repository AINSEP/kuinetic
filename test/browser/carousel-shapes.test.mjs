import { fileURLToPath } from 'node:url'
import { createChecker } from '../../scripts/browser-harness.mjs'

const demoPath = name => fileURLToPath(new URL('../../demo/' + name, import.meta.url))
const carouselPage = new URL('../../demo/carousels.html', import.meta.url).href

export const name = 'carousel-shapes'

async function checkHelixWrap(page, check) {
  const slides = Array.from({ length: 12 }, (_, i) => '<div class="card">' + (i + 1) + '</div>').join('')
  await page.setContent(`<style>.card { width: 90px; height: 120px; background: coral }</style>
    <div id="horizontal" data-kui="carousel-3d shape:helix arc:540deg radius:140px spin:2s hover:none">${slides}</div>
    <div id="vertical" data-kui="carousel-3d shape:helix axis:x arc:540deg radius:140px spin:2s hover:none">${slides}</div>`)
  await page.addStyleTag({ path: demoPath('kuinetic.css') })
  await page.addScriptTag({ path: demoPath('kuinetic.js') })
  await page.evaluate(() => window.kuinetic.kuinetic().start())
  for (const id of ['horizontal', 'vertical']) {
    const host = page.locator('#' + id)
    await host.scrollIntoViewIfNeeded()
    await host.waitFor()
    const result = await host.evaluate(async el => {
      const cards = [...el.children]
      const snapshot = () => cards.map(card => ({
        offset: Number(card.dataset.kuiStepOffset),
        opacity: Number(getComputedStyle(card).opacity),
      }))
      let previous = snapshot()
      let wraps = 0, maxOpacity = 0
      const end = performance.now() + 1000
      while (performance.now() < end && wraps < 3) {
        await new Promise(requestAnimationFrame)
        const current = snapshot()
        current.forEach((card, i) => {
          if (Math.abs(card.offset - previous[i].offset) <= 1) return
          wraps++
          maxOpacity = Math.max(maxOpacity, card.opacity, previous[i].opacity)
        })
        previous = current
      }
      const visibleBacks = cards.filter(card => card.dataset.kuiRingFace === 'back' && getComputedStyle(card).opacity > 0.1)
      const upright = cards.every(card => Math.abs(new DOMMatrix(getComputedStyle(card).transform).m22 - 1) < 0.001)
      return { wraps, maxOpacity, visibleBacks: visibleBacks.length, inert: visibleBacks.every(card => card.inert), upright }
    })
    check(`${id} helix wraps while the recycled card is invisible`,
      result.wraps >= 3 && result.maxOpacity < 0.01, JSON.stringify(result))
    check(`${id} helix keeps visible backs inert`, result.visibleBacks > 0 && result.inert, JSON.stringify(result))
    if (id === 'vertical') check('the vertical helix keeps cards upright', result.upright, JSON.stringify(result))
  }
}

async function checkPhoneFit(page, check, width, height) {
  await page.setViewportSize({ width, height })
  await page.goto(carouselPage)
  const selectors = ['#helix-demo', '#sphere-demo .sphere']
  await page.waitForFunction(selectors => selectors.every(sel => [...document.querySelectorAll(sel)]
    .every(el => el.style.getPropertyValue('--kui-shape-height'))), selectors)
  for (const selector of selectors) {
    for (const host of await page.locator(selector).all()) {
      await host.scrollIntoViewIfNeeded()
      const bounds = await host.evaluate(async el => {
        await new Promise(requestAnimationFrame)
        const cards = [...el.querySelectorAll('[data-kui-step-offset]')].map(card => card.getBoundingClientRect())
        return {
          left: Math.min(...cards.map(box => box.left)),
          right: Math.max(...cards.map(box => box.right)),
          height: Math.max(...cards.map(box => box.bottom)) - Math.min(...cards.map(box => box.top)),
          reserved: el.offsetHeight,
        }
      })
      check(`${selector} fits ${width}×${height}`,
        bounds.left >= -1 && bounds.right <= width + 1 && bounds.height <= height + 1 &&
        bounds.height <= bounds.reserved + 1, JSON.stringify(bounds))
    }
  }
}

export async function run({ browser }) {
  const { check, results } = createChecker()
  const context = await browser.newContext({ viewport: { width: 760, height: 1000 } })
  const page = await context.newPage()
  await checkHelixWrap(page, check)
  await checkPhoneFit(page, check, 320, 568)
  await checkPhoneFit(page, check, 390, 844)
  await context.close()
  return results
}
