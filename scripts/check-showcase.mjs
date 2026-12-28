/**
 * Smoke-check the showcase pages.
 *
 * Cheaper and blunter than the assertion harness: it only proves every authored `data-kui` value
 * resolved to a registered effect and installed without error. That catches the most common
 * authoring mistake — a typo'd effect name, which leaves the element in `pending` forever — before
 * anyone opens a browser.
 *
 * Remote image failures are ignored on purpose: the pages reference pictures by URL rather than
 * bundling them, so a sandbox with no network must not fail the check.
 *
 * Installation is judged per authored element and effect name, never by comparing how many elements
 * carry `data-kui` with how many carry `data-kui-fx`: `target:` moves an effect onto descendants and
 * a bare `cascade:` container installs nothing, so the two counts differ on a healthy page (and can
 * cancel out on a broken one).
 *
 * Pages are served over HTTP: over `file://` Chromium blocks their fonts and `fetch()` calls.
 */
import { loadChromium, startStaticServer } from './browser-harness.mjs'

const PAGES = ['reveals', 'scroll', 'interactive', 'text', 'data-hover', 'ambient-feedback']
const { origin, close } = await startStaticServer()
const chromium = await loadChromium()
const browser = await chromium.launch({ headless: true })
let failures = 0

for (const name of PAGES) {
  const page = await browser.newPage({ viewport: { width: 1200, height: 900 } })
  const errors = []
  page.on('pageerror', (error) => errors.push(String(error)))
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text())
  })

  await page.goto(`${origin}/${name}.html`)
  await page.waitForTimeout(600)

  const stats = await page.evaluate(() => {
    const { registry } = window.__kui
    const authored = [...document.querySelectorAll('[data-kui]')]
    const problems = []
    for (const element of authored) {
      const value = element.getAttribute('data-kui')
      for (const step of window.kuinetic.describeElement(value, { registry }).steps) {
        const installed = `[data-kui-fx~="${CSS.escape(step.name)}"]`
        if (step.unknown) problems.push(`unknown effect "${step.name}"`)
        else if (!element.matches(installed) && !element.querySelector(installed)) {
          problems.push(`"${step.name}" not installed for data-kui="${value}"`)
        }
      }
    }
    return {
      authored: authored.length,
      problems,
      pending: document.querySelectorAll('[data-kui-state="pending"]').length,
      failed: document.querySelectorAll('[data-kui-state="failed"]').length,
    }
  })

  const scriptErrors = errors.filter((e) => !/net::|Failed to load resource/.test(e))
  const ok =
    stats.authored > 0 &&
    stats.problems.length === 0 &&
    stats.pending === 0 &&
    stats.failed === 0 &&
    scriptErrors.length === 0
  if (!ok) failures++

  console.log(
    `${ok ? 'PASS' : 'FAIL'}  ${name}.html — authored=${stats.authored} ` +
      `pending=${stats.pending} failed=${stats.failed}` +
      (stats.problems.length ? ` problems: ${[...new Set(stats.problems)].join(' | ')}` : '') +
      (scriptErrors.length ? ` errors: ${scriptErrors.join(' | ')}` : ''),
  )
  await page.close()
}

await browser.close()
await close()
process.exit(failures > 0 ? 1 : 0)
