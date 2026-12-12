import { createChecker } from '../../scripts/browser-harness.mjs'

export const name = 'pin-timing'

const FIXTURE_URL = new URL('./fixtures/pin-timing.html', import.meta.url).href

async function seek(page, stage, pixels, fraction) {
  await page.evaluate(({ stage, pixels }) => {
    if (stage === 'outer') window.scrollTo(0, pixels)
    else document.getElementById('inner-scroll').scrollTop = pixels
  }, { stage, pixels })
  await page.waitForFunction(({ stage, fraction }) => {
    const progress = document.getElementById(stage).style.getPropertyValue('--kui-progress')
    return Math.abs(Number.parseFloat(progress) - fraction) < 0.001
  }, { stage, fraction })
}

function read(page, ids, property) {
  return page.evaluate(({ ids, property }) => ids.map((id) => {
    const style = getComputedStyle(document.getElementById(id))
    return Number.parseFloat(style.getPropertyValue(property))
  }), { ids, property })
}

function closeTo(actual, expected) {
  return expected.every((value, index) => Math.abs(actual[index] - value) < 0.01)
}

export async function run({ browser }) {
  const { check, results } = createChecker()
  const page = await browser.newPage({ viewport: { width: 800, height: 600 }, reducedMotion: 'no-preference' })
  try {
    await page.goto(FIXTURE_URL)
    await seek(page, 'outer', 600, 0.5)
    const halfway = await read(page, ['short', 'long'], 'opacity')
    check('halfway through 1.2s, the 600ms sibling has finished and the 1.2s sibling is halfway',
      closeTo(halfway, [1, 0.5]), `opacities=${halfway}`)

    await seek(page, 'outer', 900, 0.75)
    const repeated = await read(page, ['first', 'late'], 'offset-distance')
    // At 900ms the travellers have played 800ms and 600ms after delay and stagger.
    check('delay and stagger place both travellers at different points in their second iteration',
      closeTo(repeated, [100 * 350 / 450, 100 * 150 / 450]), `distances=${repeated}`)

    await seek(page, 'outer', 1200, 1)
    const endpoint = await read(page, ['first', 'late'], 'offset-distance')
    check('the late traveller reaches its endpoint at the end of the shared span',
      closeTo(endpoint, [100, 100]), `distances=${endpoint}`)

    await seek(page, 'outer', 300, 0.25)
    const reversed = await read(page, ['short', 'long'], 'opacity')
    const restarted = await read(page, ['first', 'late'], 'offset-distance')
    check('scrolling backwards restores earlier sibling frames and the late traveller waits for its start',
      closeTo(reversed, [0.5, 0.25]) && closeTo(restarted, [100 * 200 / 450, 0]),
      `opacities=${reversed}, distances=${restarted}`)

    await seek(page, 'inner', 200, 0.5)
    const innerIds = ['inner-short', 'inner-long']
    const defaults = await read(page, innerIds, 'opacity')
    check('the nested pin ignores the outer span and each sibling defaults to its own duration',
      closeTo(defaults, [0.5, 0.5]), `opacities=${defaults}`)

    await page.$eval('#inner', (el) => el.style.setProperty('--kui-pin-duration', '400ms'))
    const nested = await read(page, innerIds, 'opacity')
    const outer = await read(page, ['short', 'long'], 'opacity')
    check('the nested pin can set its own span while the outer siblings keep their frames',
      closeTo(nested, [1, 0.25]) && closeTo(outer, reversed), `inner=${nested}, outer=${outer}`)
  } finally {
    await page.close()
  }
  return results
}
