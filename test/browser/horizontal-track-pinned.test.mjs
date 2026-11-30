import { fileURLToPath } from 'node:url'
import { createChecker, createFrameRecorder } from '../../scripts/browser-harness.mjs'

/**
 * The pinned-track `horizontal-scroll` variant must actually translate the track, not just
 * publish `--kui-progress`.
 *
 * The bare row is sized to its content without self-overflow, so it falls back to measuring
 * against the clipping parent. `scroll-nested.test.mjs` covers the self-clipping bare pattern.
 * The managed max-content row has 4px of descendant overflow that used to win over the real
 * measurement. Auto travel must use the row's layout width minus its clipping host's width.
 */
export const name = 'horizontal-track-pinned'

const FIXTURE_URL = `file://${fileURLToPath(new URL('./fixtures/horizontal-track-pinned.html', import.meta.url))}`

/** Five 380px panels, four 24px gaps, 64px padding on each side of `.track`. */
const TRACK_CONTENT_WIDTH = 5 * 380 + 4 * 24 + 2 * 64
const VIEWPORT_WIDTH = 900
/** How far the track must translate to bring its far edge to the viewport's far edge. */
const EXPECTED_TRAVEL_PX = TRACK_CONTENT_WIDTH - VIEWPORT_WIDTH
/** `.track-stage`'s authored height (300vh at the fixture's 700px-tall viewport). */
const STAGE_HEIGHT_PX = 2100

function translateX(computedTranslate) {
  return Number.parseFloat(computedTranslate.split(' ')[0] ?? 'NaN')
}

async function scrollAndRead(page, y, selector = '.track-viewport .track') {
  await page.evaluate((sy) => window.scrollTo(0, sy), y)
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(resolve)))
  await page.waitForTimeout(30)
  return page.$eval(selector, (el) => ({
    translate: getComputedStyle(el).translate,
    progress: Number.parseFloat(el.closest('[data-kui]').style.getPropertyValue('--kui-progress')),
    selfOverflow: el.scrollWidth - el.clientWidth,
  }))
}

export async function run({ browser, ARTIFACT_DIR }) {
  const { check, results } = createChecker()
  const snap = createFrameRecorder(`${ARTIFACT_DIR}/frames/${name}`)

  const context = await browser.newContext({ viewport: { width: VIEWPORT_WIDTH, height: 700 } })
  const page = await context.newPage()
  await page.goto(FIXTURE_URL)
  await page.waitForFunction(() => window.__kui !== undefined)
  await snap(page, 'initial-load')

  const start = await scrollAndRead(page, 0)
  const midway = await scrollAndRead(page, STAGE_HEIGHT_PX / 2)
  await snap(page, 'midway-scroll')
  const end = await scrollAndRead(page, STAGE_HEIGHT_PX)
  await snap(page, 'end-scroll')

  check(
    'progress tracks scroll continuously (the measurement side already worked)',
    midway.progress > 0.3 && midway.progress < 0.65 && end.progress > 0.95,
    `start.progress=${start.progress}, midway.progress=${midway.progress}, end.progress=${end.progress}`,
  )
  check(
    'translate moves in step with progress instead of staying frozen at 0px',
    translateX(start.translate) === 0 && translateX(midway.translate) < -50 && translateX(end.translate) < -500,
    `start=${start.translate}, midway=${midway.translate}, end=${end.translate}`,
  )
  check(
    'translate at full progress matches the track content width minus the clipping viewport width',
    Math.abs(translateX(end.translate) - -EXPECTED_TRAVEL_PX) < 5,
    `translate=${end.translate}, expected≈${-EXPECTED_TRAVEL_PX}px`,
  )
  check(
    'translate at each sampled point is proportional to its own progress reading',
    Math.abs(translateX(midway.translate) - -midway.progress * EXPECTED_TRAVEL_PX) < 5,
    `translate=${midway.translate}, progress=${midway.progress}, expected≈${-midway.progress * EXPECTED_TRAVEL_PX}px`,
  )

  const managedTop = await page.$eval('#managed-track', (el) => el.getBoundingClientRect().top + window.scrollY)
  const managedDistance = 2.5 * 700 // 250vh at the fixture's 700px-tall viewport
  const managedTravel = TRACK_CONTENT_WIDTH - 700 // The managed host is 700px wide.
  const managedMidway = await scrollAndRead(page, managedTop + managedDistance / 2, '#managed-track .track')
  const managedEnd = await scrollAndRead(page, managedTop + managedDistance, '#managed-track .track')
  check(
    'managed row has 4px of descendant overflow',
    managedMidway.selfOverflow === 4,
    `scrollWidth - clientWidth=${managedMidway.selfOverflow}px`,
  )
  check(
    'managed translate at mid and full progress uses the row width minus the host width',
    Math.abs(managedMidway.progress - 0.5) < 0.01 && Math.abs(managedEnd.progress - 1) < 0.01 &&
      Math.abs(translateX(managedMidway.translate) + managedTravel / 2) < 1 &&
      Math.abs(translateX(managedEnd.translate) + managedTravel) < 1,
    `midway=${managedMidway.translate} at ${managedMidway.progress} (expected ${-managedTravel / 2}px), ` +
      `end=${managedEnd.translate} at ${managedEnd.progress} (expected ${-managedTravel}px)`,
  )

  await context.close()
  return results
}
