import { createChecker, startStaticServer } from '../../scripts/browser-harness.mjs'

export const name = 'direction-aware reveal'

const fixture = `<!doctype html>
<link rel="stylesheet" href="/kuinetic.css">
<main id="scroller" style="height:200px;overflow:auto">
  <article id="upper" data-kui="reveal-direction-aware 4s distance:64px">Upper</article>
  <div style="height:800px"></div>
  <article id="lower" data-kui="reveal-direction-aware 4s distance:64px">Lower</article>
  <div style="height:200px"></div>
</main>
<script src="/kuinetic.js" data-kui-manual></script>
<script>
  document.querySelector('#scroller').scrollTop = 400
  kuinetic.kuinetic().start()
</script>`

async function firstFrame(page, target, scrollTop) {
  await page.locator('#scroller').evaluate((scroller, top) => { scroller.scrollTop = top }, scrollTop)
  await page.waitForFunction((selector) =>
    document.querySelector(selector).getAttribute('data-kui-state') === 'running', target, { timeout: 3000 })
  return page.locator(target).evaluate((el) => {
    const [animation] = el.getAnimations()
    animation.pause()
    animation.currentTime = 0
    return getComputedStyle(el).translate
  })
}

export async function run({ browser }) {
  const { check, results } = createChecker()
  const server = await startStaticServer()
  const context = await browser.newContext({ viewport: { width: 800, height: 600 } })
  try {
    const page = await context.newPage()
    await page.route('**/direction-reveal-fixture', (route) => route.fulfill({ contentType: 'text/html', body: fixture }))
    await page.goto(`${server.origin}/direction-reveal-fixture`)
    const ready = await page.locator('article[data-kui-state="ready"]').count()
    check('both nested-scroll entrances start waiting', ready === 2, `ready=${ready}`)
    const down = await firstFrame(page, '#lower', 750)
    const up = await firstFrame(page, '#upper', 0)
    check('scrolling down reveals from below', down === '0px 64px', down)
    check('scrolling up reveals from above', up === '0px -64px', up)
  } finally {
    await context.close()
    await server.close()
  }
  return results
}
