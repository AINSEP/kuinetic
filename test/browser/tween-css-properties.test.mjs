import { fileURLToPath } from 'node:url'
import { createChecker } from '../../scripts/browser-harness.mjs'

export const name = 'tween-css-properties'
const url = new URL('./fixtures/tween-css-properties.html', import.meta.url)

export async function run({ browser }) {
  const { check, results } = createChecker()
  const page = await browser.newPage()
  try {
    await page.goto(`file://${fileURLToPath(url)}`)
    const sample = await page.evaluate(() => {
      const seek = (id, time) => {
        const el = document.getElementById(id)
        for (const anim of el.getAnimations()) anim.currentTime = time
        return el
      }
      const box = seek('size', 500).getBoundingClientRect()
      const custom = getComputedStyle(seek('custom', 250))
      const progress = Number(custom.getPropertyValue('--progress'))
      const startLabel = custom.getPropertyValue('--label')
      const endLabel = getComputedStyle(seek('custom', 750)).getPropertyValue('--label')
      const circle = seek('circle', 500)
      const circleBox = circle.getBBox()
      const rectBox = seek('rect', 500).getBBox()
      window.animator.reset(circle)
      return {
        width: box.width, height: box.height, progress, startLabel, endLabel,
        cx: circleBox.x + circleBox.width / 2, radius: circleBox.width / 2,
        rectX: rectBox.x, rectY: rectBox.y, restored: circle.getBBox().x, authoredCx: circle.getAttribute('cx'),
      }
    })
    const detail = JSON.stringify(sample)
    check('width and height interpolate', sample.width === 80 && sample.height === 40, detail)
    check('registered custom property interpolates across waypoints', Math.abs(sample.progress - 0.4) < 0.01, detail)
    check('unregistered custom property changes discretely', sample.startLabel === 'closed' && sample.endLabel === 'open', detail)
    check('SVG geometry interpolates and resets to its attributes',
      sample.cx === 60 && sample.radius === 10 && sample.rectX === 20 && sample.rectY === 10 &&
      sample.restored === 15 && sample.authoredCx === '20', detail)
    return results
  } finally {
    await page.close()
  }
}
