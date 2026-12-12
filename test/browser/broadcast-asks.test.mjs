import { fileURLToPath } from 'node:url'
import { createChecker } from '../../scripts/browser-harness.mjs'

export const name = 'broadcast-asks'

const asset = (name) => fileURLToPath(new URL(`../../demo/${name}`, import.meta.url))

async function mount(page, markup, beforeStart) {
  await page.setContent(`<style>body { margin: 0 }</style>${markup}`)
  await page.addStyleTag({ path: asset('kuinetic.css') })
  // The browser bundle auto-starts on injection after setContent, so attach listeners first.
  await beforeStart?.(page)
  await page.addScriptTag({ path: asset('kuinetic.js') })
  await scrollTo(page, 0)
  await page.evaluate(() => window.kuinetic.kuinetic().start())
}

async function scrollTo(page, y) {
  await page.evaluate(async (top) => {
    window.scrollTo(0, top)
    for (let i = 0; i < 3; i++) await new Promise(requestAnimationFrame)
  }, y)
}

async function scrollLatch(page, check) {
  await mount(page, `
    <div style="height:3000px">
      <div id="probe" style="position:fixed;width:40px;height:40px"
        data-kui="scroll-fade timeline:'scroll root' range:'0% 50%' latch:true"></div>
    </div>`)
  const animation = () => page.locator('#probe').evaluate((el) => {
    const handle = el.getAnimations()[0]
    return { opacity: Number(getComputedStyle(el).opacity), state: handle.playState }
  })
  await scrollTo(page, 600)
  const halfway = await animation()
  await scrollTo(page, 200)
  const reversed = await animation()
  await scrollTo(page, 1600)
  await page.waitForFunction(() => document.querySelector('#probe').getAnimations()[0].playState === 'paused')
  await scrollTo(page, 200)
  const latched = await animation()
  check('native scroll progress reverses before completion and holds the final frame after it',
    halfway.opacity > reversed.opacity && reversed.opacity > 0 && latched.opacity === 1 && latched.state === 'paused')
}

async function viewLatch(page, check) {
  await mount(page, `
    <div style="height:800px"></div>
    <div id="probe" style="height:200px" data-kui="scroll-fade timeline:view latch:true">View</div>
    <div style="height:1000px"></div>`)
  const opacity = () => page.locator('#probe').evaluate((el) => Number(getComputedStyle(el).opacity))
  await scrollTo(page, 440)
  const entering = await opacity()
  await scrollTo(page, 1100)
  await page.waitForFunction(() => document.querySelector('#probe').getAnimations()[0].playState === 'paused')
  await scrollTo(page, 440)
  check('a native view effect holds its final frame after leaving and re-entering',
    entering > 0 && entering < 1 && await opacity() === 1)
}

async function viewportTriggers(page, check) {
  await mount(page, `
    <header id="header" style="position:fixed" data-kui="fade-down 100ms on:leave/enter via:#hero">Header</header>
    <section id="hero" style="height:400px">Hero</section>
    <div style="height:250px"></div>
    <div id="margin" data-kui="fade-up 100ms root-margin:'0px 0px -80px 0px'">Margin</div>
    <div style="height:1000px"></div>`)
  const status = (selector) => page.locator(selector).getAttribute('data-kui-state')
  await scrollTo(page, 70)
  check('negative root margin keeps a partly visible entrance waiting', await status('#margin') === 'ready')
  await scrollTo(page, 170)
  await page.waitForFunction(() => document.querySelector('#margin').dataset.kuiState === 'finished')
  await scrollTo(page, 420)
  await page.waitForFunction(() => document.querySelector('#header').dataset.kuiState === 'finished')
  await scrollTo(page, 0)
  await page.waitForFunction(() => document.querySelector('#header').dataset.kuiState === 'ready')
  check('the inset entrance and the foreign leave/enter header follow their own crossings', true)
}

async function marqueeAndStagger(page, check) {
  await mount(page, `
    <div style="overflow:hidden">
      <div id="ticker" data-kui="marquee speed:80"><span style="width:240px"></span><span style="width:240px"></span></div>
    </div>
    <section data-kui="cascade:80ms">
      <div id="first" data-kui="fade-up">First</div>
      <div style="height:720px"></div>
      <div id="second" data-kui="fade-up">Second</div>
      <div id="third" data-kui="fade-up">Third</div>
    </section>
    <div style="height:1200px"></div>`)
  const ticker = page.locator('#ticker')
  const timing = () => ticker.evaluate((el) => {
    const style = getComputedStyle(el)
    return [style.animationDuration, style.animationTimingFunction].join(' ')
  })
  const initial = await timing()
  await ticker.locator('span').evaluateAll((spans) => spans.forEach((span) => { span.style.width = '320px' }))
  await page.waitForFunction(() => getComputedStyle(document.querySelector('#ticker')).animationDuration === '4s')
  check('marquee speed covers half its measured width per cycle and follows a resize',
    initial === '3s linear' && await timing() === '4s linear')

  await scrollTo(page, 420)
  await page.waitForFunction(() => document.querySelector('#third').dataset.kuiState !== 'ready')
  const delay = (selector) => page.locator(selector).evaluate((el) => getComputedStyle(el).animationDelay)
  check('a later viewport batch starts from zero and staggers its second member',
    await delay('#first') === '0s' && await delay('#second') === '0s' && await delay('#third') === '0.08s')
}

async function transition(page, check) {
  await mount(page, `
    <button id="swap" aria-controls="panel" data-kui="view-swap type:kui-tv-static">Swap</button>
    <div id="panel">Panel</div>
    <style>:root { --kui-vt-duration: 900ms } #panel[data-open] { background: teal }</style>`)
  await page.locator('#swap').click()
  await page.waitForFunction(() => document.documentElement.matches(':active-view-transition-type(kui-tv-static)'))
  const painted = await page.evaluate(() => {
    const pair = getComputedStyle(document.documentElement, '::view-transition-image-pair(root)')
    return pair.animationName === 'kui-vt-static-noise' && pair.backgroundImage.includes('feTurbulence')
  })
  check('TV static paints animated monochrome noise in the native view transition', painted)
}

async function hoverOnTouch(browser, check) {
  const page = await browser.newPage({ viewport: { width: 400, height: 600 }, isMobile: true, hasTouch: true })
  try {
    await mount(page, `
      <button id="trigger">Tap</button>
      <div id="paired" data-kui="fade-up 100ms on:hover/unhover via:#trigger">Paired</div>
      <button id="replay" data-kui="fade-up 100ms on:enter-hover">Replay</button>`, async (page) => {
      await page.evaluate(() => {
        window.starts = []
        document.addEventListener('kui:start', (event) => window.starts.push(event.target.id))
      })
    })
    await page.waitForFunction(() => document.querySelector('#replay').dataset.kuiState === 'finished')
    await page.locator('#trigger').tap()
    await page.waitForFunction(() => document.querySelector('#paired').dataset.kuiState === 'finished')
    await page.locator('#trigger').tap()
    await page.waitForFunction(() => document.querySelector('#paired').dataset.kuiState === 'ready')
    await page.locator('#replay').tap()
    await page.waitForFunction(() => window.starts.filter((id) => id === 'replay').length === 2)
    check('touch taps toggle paired hover once and replay a finished entrance', true)
  } finally {
    await page.close()
  }
}

export async function run({ browser }) {
  const { check, results } = createChecker()
  const page = await browser.newPage({ viewport: { width: 900, height: 600 }, reducedMotion: 'no-preference' })
  try {
    await scrollLatch(page, check)
    await viewLatch(page, check)
    await viewportTriggers(page, check)
    await marqueeAndStagger(page, check)
    await transition(page, check)
    await hoverOnTouch(browser, check)
  } finally {
    await page.close()
  }
  return results
}
