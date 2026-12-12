import { createChecker, startStaticServer } from '../../scripts/browser-harness.mjs'

export const name = 'tween-offsets'

const fixture = `<!doctype html>
<meta charset="utf-8">
<title>Tween offsets</title>
<link rel="stylesheet" href="/kuinetic.css">
<div id="first" data-kui="tween x:'0,100,20' y:+=20 opacity:'0.2,1,0.6' width:'20,100,60' --level:'0,0.8,0.4' rotate:+=40 offsets:'0%,20%,100%' 1s linear on:manual"></div>
<div id="second" data-kui="tween-from x:'0,200,40' opacity:'0.4,0.8,0.6' width:'40,200,120' --level:'0,0.6,0.2' offsets:'0%,20.0%,100%' 1s linear on:manual"></div>
<script src="/kuinetic.js" data-kui-manual></script>`

export async function run({ browser }) {
  const { check, results } = createChecker()
  const server = await startStaticServer()
  const page = await browser.newPage()
  try {
    await page.route('**/tween-offsets-fixture', (route) => route.fulfill({
      contentType: 'text/html',
      headers: { 'content-security-policy': "default-src 'none'; script-src 'self'; style-src 'self'" },
      body: fixture,
    }))
    await page.goto(`${server.origin}/tween-offsets-fixture`)
    const sample = await page.evaluate(() => {
      const first = document.getElementById('first')
      const second = document.getElementById('second')
      first.style.rotate = '10deg'
      first.style.translate = '0 15px'
      const animator = window.kuinetic.kuinetic().start()
      const seek = (el, time) => {
        for (const animation of el.getAnimations()) {
          animation.pause()
          animation.currentTime = time
        }
        const style = getComputedStyle(el)
        const [x, y] = style.translate.split(' ')
        return [x, style.opacity, style.width, style.getPropertyValue('--level'), style.rotate, y]
          .map(Number.parseFloat)
      }
      const sheetState = () => document.adoptedStyleSheets.map((sheet) => sheet.cssRules.length)
      try {
        animator.activate(first)
        const before = seek(first, 100)
        const middle = seek(first, 200)
        const after = seek(first, 600)
        const reverse = seek(first, 100)
        const shared = sheetState()
        const styleElements = document.querySelectorAll('style').length
        animator.reset(first)
        const remaining = sheetState()
        const other = seek(second, 200)
        animator.reset(second)
        return { before, middle, after, reverse, other, shared, remaining, released: sheetState(), styleElements }
      } finally {
        animator.destroy()
      }
    })
    const near = (actual, expected) => expected.every((value, i) => Math.abs(actual[i] - value) < 0.01)
    const detail = JSON.stringify(sample)
    check('uneven tracks interpolate on both sides of their shared middle waypoint',
      near(sample.before, [50, 0.6, 60, 0.4]) && near(sample.middle, [100, 1, 100, 0.8]) &&
      near(sample.after, [60, 0.8, 80, 0.6]), detail)
    check('backward seek is deterministic and relative rotation keeps its own timing',
      near(sample.reverse, [50, 0.6, 60, 0.4, 14, 35]) && near(sample.after.slice(4), [34, 35]), detail)
    check('two hosts share rules under strict CSP and the last reset releases them',
      sample.styleElements === 0 && near(sample.other, [200, 0.8, 200, 0.6]) &&
      String(sample.shared) === '4' && String(sample.remaining) === '4' &&
      sample.released.length === 0, detail)
    return results
  } finally {
    await page.close()
    await server.close()
  }
}
