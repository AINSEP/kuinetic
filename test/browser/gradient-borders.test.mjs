import { fileURLToPath } from 'node:url'
import { createChecker } from '../../scripts/browser-harness.mjs'

export const name = 'gradient-borders'

export async function run({ browser }) {
  const { check, results } = createChecker()
  const page = await browser.newPage()
  await page.setContent(`
    <style>.card { width: 220px; padding: 12px; border-radius: 16px; background-color: white; }</style>
    <div class="card" data-kui="gradient-border 4s from:red to:blue"><button>Open</button></div>
    <div class="card" data-kui="gradient-rotate-border 4s"><button>Close</button></div>
  `)
  await page.addStyleTag({ path: fileURLToPath(new URL('../../demo/kuinetic.css', import.meta.url)) })
  await page.addScriptTag({ path: fileURLToPath(new URL('../../demo/kuinetic.js', import.meta.url)) })
  await page.evaluate(() => window.kuinetic.kuinetic().start())

  for (const effect of ['gradient-border', 'gradient-rotate-border']) {
    const state = await page.locator(`[data-kui^="${effect} "]`).evaluate((card) => {
      const animation = card.getAnimations().find((item) => item.animationName === `kui-${card.dataset.kuiFx}`)
      animation.pause()
      const snapshots = [0, 1000, 2000].map((time) => {
        animation.currentTime = time
        return getComputedStyle(card, '::before').backgroundPosition
      })
      const host = getComputedStyle(card)
      const ring = getComputedStyle(card, '::before')
      const button = card.firstElementChild
      const rect = button.getBoundingClientRect()
      return {
        snapshots,
        hostMask: host.maskImage,
        hostPadding: host.padding,
        hostBackground: host.backgroundColor,
        ringMask: ring.maskComposite,
        ringRadius: ring.borderRadius,
        target: document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2)?.tagName,
      }
    })
    check(`${effect} pans smoothly on the ring`,
      state.snapshots.join() === '0% 50%,75% 50%,150% 50%' && state.ringMask.split(', ')[0] === 'exclude',
      JSON.stringify(state))
    check(`${effect} preserves host layout and leaves the button clickable`,
      state.hostMask === 'none' && state.hostPadding === '12px' && state.hostBackground === 'rgb(255, 255, 255)' &&
        state.ringRadius === '16px' && state.target === 'BUTTON', JSON.stringify(state))
  }

  await page.close()
  return results
}
