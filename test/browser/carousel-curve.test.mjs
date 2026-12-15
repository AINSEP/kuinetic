import { createChecker } from '../../scripts/browser-harness.mjs'

export const name = 'carousel-curve'
const DEMO = new URL('../../demo/carousels.html', import.meta.url).href

async function readCurve(figure) {
  return figure.evaluate(el => {
    const image = el.querySelector('img')
    const mesh = el.querySelector('[data-kui-curve-mesh]')
    const strips = [...mesh.children]
    const depth = strip => new DOMMatrix(getComputedStyle(strip).transform).m43
    return {
      width: image.offsetWidth,
      edge: depth(strips[0]),
      centre: depth(strips[5]),
      alt: image.alt,
      source: getComputedStyle(strips[0]).backgroundImage,
      hidden: mesh.getAttribute('aria-hidden'),
    }
  })
}

export async function run({ browser }) {
  const { check, results } = createChecker()
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } })
  const page = await context.newPage()
  await page.goto(DEMO)

  const timed = page.locator('#curve-timed-demo')
  await timed.scrollIntoViewIfNeeded()
  const first = timed.locator('figure').first()
  await first.locator('[data-kui-curve-mesh][style]').waitFor({ state: 'attached' })
  const original = await readCurve(first)
  check('a curve has depth across the actual image, with one accessible source',
    original.edge < original.centre - 4 && original.source.includes('pastel-03.jpg') &&
    original.alt.length > 0 && original.hidden === 'true', JSON.stringify(original))
  await page.waitForFunction(start => {
    const first = document.querySelector('#curve-timed-demo figure')
    return Math.abs(parseFloat(getComputedStyle(first).getPropertyValue('--kui-curve-distance')) -
      start) > 0.35
  }, await first.evaluate(el => parseFloat(getComputedStyle(el).getPropertyValue('--kui-curve-distance'))))
  const spun = await readCurve(first)
  check('timed spin changes image curvature', Math.abs(spun.edge - original.edge) > 2, JSON.stringify(spun))

  const scroll = page.locator('#curve-scroll-demo')
  await scroll.scrollIntoViewIfNeeded()
  const start = scroll.locator('figure').first()
  await start.locator('[data-kui-curve-mesh][style]').waitFor({ state: 'attached' })
  const before = await readCurve(start)
  const playhead = await scroll.evaluate(el => el.style.getPropertyValue('--kui-step-position'))
  await page.evaluate(() => window.scrollBy({ top: 220, behavior: 'instant' }))
  await page.waitForFunction(previous => document.querySelector('#curve-scroll-demo')
    .style.getPropertyValue('--kui-step-position') !== previous, playhead)
  const scrubbed = await readCurve(start)
  check('scroll moves the deck and changes image curvature',
    Math.abs(scrubbed.edge - before.edge) > 2, JSON.stringify({ before, scrubbed }))

  await page.setViewportSize({ width: 1280, height: 900 })
  const desktop = await readCurve(first)
  check('the image and its 3D curve scale with the viewport',
    desktop.width > original.width * 1.5 && Math.abs(desktop.edge) > Math.abs(original.edge), JSON.stringify(desktop))
  const captioned = await first.evaluate(figure => {
    const caption = document.createElement('figcaption')
    caption.textContent = 'Landscape'
    figure.append(caption)
    const image = figure.querySelector('img')
    const mesh = figure.querySelector('[data-kui-curve-mesh]')
    return {
      imageHeight: image.offsetHeight,
      meshHeight: mesh.offsetHeight,
      meshBottom: mesh.offsetTop + mesh.offsetHeight,
      captionTop: caption.offsetTop,
    }
  })
  check('curve strips stop at the image edge above a caption',
    captioned.imageHeight > 0 && captioned.meshHeight === captioned.imageHeight &&
    captioned.meshBottom <= captioned.captionTop, JSON.stringify(captioned))
  await context.close()
  return results
}
