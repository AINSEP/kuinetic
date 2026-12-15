import { fileURLToPath } from 'node:url'
import { createChecker } from '../../scripts/browser-harness.mjs'

export const name = 'library-carousel-bugs'

const DEMO = `file://${fileURLToPath(new URL('../../demo/carousels.html', import.meta.url))}`

async function checkSwitch(page, check, width) {
  await page.goto(DEMO)
  const deck = page.locator('#switcher-deck')
  await deck.locator('[data-kui-step-state="active"]').waitFor()
  await page.locator('#switcher button[value^="carousel-loop "]').evaluate((button) => button.click())
  await page.waitForFunction(() => {
    const el = document.getElementById('switcher-deck')
    return el.dataset.kuiFx === 'carousel-loop' && !el.hasAttribute('data-kui-deck-glide')
  })
  const report = await deck.evaluate(async (host) => {
    const stage = host.parentElement
    const originals = [...host.querySelectorAll('img.card:not([data-kui-row-copy])')]
    document.getElementById('switch-pause').click()
    const stageBox = stage.getBoundingClientRect()
    const previous = originals.map((card) => card.getBoundingClientRect())
    const visible = previous.map((box, i) => box.right > stageBox.left && box.left < stageBox.right ? i : -1)
      .filter((index) => index >= 0)
    document.querySelector('#switcher button[value^="carousel-3d-inside "]').click()
    await new Promise((resolve) => requestAnimationFrame(resolve))
    const glide = host.getAttribute('data-kui-deck-glide')
    const first = originals.map((card) => card.getBoundingClientRect())
    const jump = Math.max(...visible.map((i) =>
      Math.max(...['left', 'top', 'right', 'bottom'].map((edge) => Math.abs(first[i][edge] - previous[i][edge])))))
    await Promise.all(host.getAnimations({ subtree: true }).filter((animation) =>
      Number.isFinite(animation.effect.getComputedTiming().endTime)).map((animation) => animation.finished.catch(() => {})))
    const settled = originals.map((card) => card.getBoundingClientRect())
    const left = Math.min(...settled.map((box) => box.left)) - stageBox.left
    const right = stageBox.right - Math.max(...settled.map((box) => box.right))
    return { jump, glide, left, right, stageWidth: stageBox.width, visible: visible.length }
  })
  check(`${width}px: switching from the loop keeps the first frame's visible cards in place`,
    report.glide === 'flying' && report.visible >= 2 && report.jump < 3, JSON.stringify(report))
  check(`${width}px: the inside ring settles centered and fits the stage`,
    report.left >= 0 && report.right >= 0 && Math.abs(report.left - report.right) < report.stageWidth * 0.05,
    JSON.stringify(report))
}

export async function run({ browser }) {
  const { check, results } = createChecker()
  for (const width of [390, 820, 1280]) {
    const page = await browser.newPage({ viewport: { width, height: 800 } })
    try {
      await checkSwitch(page, check, width)
    } finally {
      await page.close()
    }
  }
  return results
}
