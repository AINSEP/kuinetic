import { fileURLToPath } from 'node:url'
import { createChecker } from '../../scripts/browser-harness.mjs'

export const name = 'pin-fill'

export async function run({ browser }) {
  const { check, results } = createChecker()
  const page = await browser.newPage({ viewport: { width: 800, height: 600 } })
  await page.setContent(`
    <!doctype html>
    <style>
      html { overflow-y: scroll; scrollbar-gutter: stable }
      html::-webkit-scrollbar { width: 16px }
      body { margin: 0 }
      main { width: 480px; margin: auto; container-type: inline-size; --kui-pin-offset: 32px }
    </style>
    <main>
      <div id="fill" class="kui-pin-fill" data-kui="pin-section">
        <div style="height: 720px">Tall content</div>
      </div>
      <div id="bleed" class="kui-pin-bleed" data-kui="pin-section offset-top:48px"></div>
    </main>
  `)
  // Root clientWidth can include the reserved gutter. Capture the marginless
  // body's usable width and the page's scroll extent before loading pin styles.
  const baseline = await page.evaluate(() => ({
    usableWidth: document.body.getBoundingClientRect().width,
    scrollWidth: document.documentElement.scrollWidth,
  }))
  await page.addStyleTag({ path: fileURLToPath(new URL('../../demo/kuinetic.css', import.meta.url)) })
  await page.addScriptTag({ path: fileURLToPath(new URL('../../demo/kuinetic.js', import.meta.url)) })
  await page.evaluate(() => window.kuinetic.kuinetic().start())

  const dimensions = await page.evaluate(() => {
    const fill = document.querySelector('#fill')
    const bleed = document.querySelector('#bleed')
    const rect = bleed.getBoundingClientRect()
    return {
      fillHeight: fill.offsetHeight,
      fillMinimum: getComputedStyle(fill).minHeight,
      bleed: { left: rect.left, right: rect.right, height: rect.height },
      scrollWidth: document.documentElement.scrollWidth,
      clip: getComputedStyle(bleed).overflow,
      offset: getComputedStyle(bleed).top,
    }
  })
  check('the pin fill is a floor so tall content can still fit',
    dimensions.fillHeight === 720 && dimensions.fillMinimum === '568px', JSON.stringify(dimensions))
  check('the bleed fits the scrollport even inside a nested query container',
    Math.abs(dimensions.bleed.left) < 1 && Math.abs(dimensions.bleed.right - baseline.usableWidth) < 1 &&
      dimensions.scrollWidth === baseline.scrollWidth, JSON.stringify({ baseline, dimensions }))
  check('the bleed clips to the room below its own pin offset',
    dimensions.bleed.height === 552 && dimensions.clip === 'clip' && dimensions.offset === '48px',
    JSON.stringify(dimensions))
  await page.close()
  return results
}
