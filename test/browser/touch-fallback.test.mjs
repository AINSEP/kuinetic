import { fileURLToPath } from 'node:url'
import { createChecker } from '../../scripts/browser-harness.mjs'

export const name = 'touch-fallback'

export async function run({ browser }) {
  const { check, results } = createChecker()
  const context = await browser.newContext({ viewport: { width: 390, height: 700 }, isMobile: true, hasTouch: true })
  const page = await context.newPage()
  await page.setContent(`
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <style>figure { margin: 0; padding: 16px }</style>
    <span id="trigger" tabindex="0" data-kui="anchored-preview duration:1ms">
      Preview <span id="preview" data-kui-preview>Photo</span>
    </span>
    <div data-kui="group-dim opacity:0.25 duration:1ms">
      <figure id="first" tabindex="0">First</figure>
      <figure id="second" tabindex="0">Second</figure>
    </div>
    <button type="button" id="outside">Outside</button>
  `)
  await page.addStyleTag({ path: fileURLToPath(new URL('../../demo/kuinetic.css', import.meta.url)) })
  await page.addScriptTag({ path: fileURLToPath(new URL('../../demo/kuinetic.js', import.meta.url)) })
  await page.evaluate(() => window.kuinetic.kuinetic().start())

  const opacity = (selector) => page.locator(selector).evaluate((node) => getComputedStyle(node).opacity)
  await page.locator('#trigger').tap()
  await page.waitForFunction(() => getComputedStyle(document.querySelector('#preview')).opacity === '1')
  check('tapping the preview trigger opens the preview', (await opacity('#preview')) === '1')

  await page.locator('#first').tap()
  await page.waitForFunction(() => getComputedStyle(document.querySelector('#second')).opacity === '0.25')
  check('tapping a group item dims its siblings', (await opacity('#second')) === '0.25')
  await page.locator('#outside').tap()
  await page.waitForFunction(() =>
    getComputedStyle(document.querySelector('#preview')).opacity === '0' &&
      getComputedStyle(document.querySelector('#second')).opacity === '1',
  )
  check('moving focus outside clears both effects', (await opacity('#preview')) === '0' && (await opacity('#second')) === '1')

  await context.close()
  return results
}
