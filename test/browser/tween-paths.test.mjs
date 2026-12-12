import { fileURLToPath } from 'node:url'
import { createChecker } from '../../scripts/browser-harness.mjs'

export const name = 'tween-paths'
const url = new URL('./fixtures/tween-paths.html', import.meta.url)

export async function run({ browser }) {
  const { check, results } = createChecker()
  const page = await browser.newPage()
  try {
    await page.goto(`file://${fileURLToPath(url)}`)
    const sample = await page.evaluate(() => {
      const seek = (id, time) => {
        const node = document.getElementById(id)
        for (const anim of node.getAnimations()) anim.currentTime = time
        const { offsetDistance, opacity } = getComputedStyle(node)
        return { distance: Number.parseFloat(offsetDistance), opacity: Number(opacity) }
      }
      return {
        approach: seek('first', 500),
        hold: seek('first', 1500),
        reverse: seek('first', 2500),
        staggered: seek('second', 2500),
        third: seek('third', 2500),
        end: seek('first', 4000),
      }
    })
    const near = (actual, expected) => Math.abs(actual - expected) < 0.01
    const detail = JSON.stringify(sample)
    check('distance holds and retraces mid-curve',
      near(sample.approach.distance, 30) && near(sample.hold.distance, 60) &&
      near(sample.reverse.distance, 40) && near(sample.end.distance, 100), detail)
    check('group stagger offsets the path and opacity independently',
      near(sample.staggered.distance, 50) && near(sample.staggered.opacity, 0.7) &&
      near(sample.reverse.opacity, 0.8), detail)
    check('a separate group follows a separate route on the same choreography',
      near(sample.third.distance, 50), detail)
    return results
  } finally {
    await page.close()
  }
}
