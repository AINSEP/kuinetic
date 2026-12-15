import { fileURLToPath } from 'node:url'
import { createChecker } from '../../scripts/browser-harness.mjs'

export const name = 'stagger-ease'

const fixture = `file://${fileURLToPath(new URL('./fixtures/stagger-ease.html', import.meta.url))}`

export async function run({ browser }) {
  const { check, results } = createChecker()
  const page = await browser.newPage({ reducedMotion: 'no-preference' })
  try {
    await page.goto(fixture)
    await page.evaluate(() => window.kuinetic.kuinetic().start())
    await page.waitForFunction(() => document.querySelectorAll('li[data-kui-state="running"]').length === 9)
    const groups = await page.evaluate(async () => {
      const items = [...document.querySelectorAll('li')].map((el) => ({ el, animation: el.getAnimations()[0] }))
      items.forEach(({ animation }) => animation.pause())
      await Promise.all(items.map(({ animation }) => animation.ready))
      const samples = items.map(({ el, animation }) => {
        const { delay, duration } = animation.effect.getTiming()
        const at = (time) => {
          animation.currentTime = time
          return Number(getComputedStyle(el).opacity)
        }
        return { delay, duration, beforeLastStart: at(590), afterLastStart: at(650), half: at(delay + duration / 2) }
      })
      return [samples.slice(0, 3), samples.slice(3, 6), samples.slice(6)]
    })
    const [straight, eased, targeted] = groups
    check('straight spread starts at 0, 300 and 600ms', straight.map(({ delay }) => delay).join() === '0,300,600', JSON.stringify(straight))
    for (const [label, items] of [['ordinary', eased], ['selector', targeted]]) {
      const [first, middle, last] = items
      check(`${label} spread eases the interior start and keeps both endpoints`,
        first.delay === 0 && Math.abs(middle.delay - 410.786) < 0.1 && last.delay === 600, JSON.stringify(items))
      check(`${label} last item starts across the same 600ms boundary as the straight group`,
        [straight[2], last].every(({ beforeLastStart, afterLastStart }) => beforeLastStart === 0 && afterLastStart > 0), JSON.stringify(items))
    }
    check('each effect retains its 400ms duration and ease-in opacity curve',
      groups.flat().every(({ duration, half }) => duration === 400 && Math.abs(half - 0.31536) < 0.001), JSON.stringify(groups))
  } finally {
    await page.close()
  }
  return results
}
