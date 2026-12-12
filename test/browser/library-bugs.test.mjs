import { fileURLToPath } from 'node:url'
import { createChecker } from '../../scripts/browser-harness.mjs'

export const name = 'library-bugs'

const FIXTURE = `file://${fileURLToPath(new URL('./fixtures/library-bugs.html', import.meta.url))}`

async function enter(page, check) {
  for (const id of ['wipe', 'curtain']) {
    const panel = page.locator(`#${id}`)
    const before = await panel.evaluate((el) => [el.dataset.kuiState, getComputedStyle(el).clipPath])
    check(`${id} waits below the fold`, before[0] === 'ready', before.join(', '))
    await panel.scrollIntoViewIfNeeded()
    await page.waitForFunction((id) => document.getElementById(id).dataset.kuiState === 'finished', id)
    const after = await panel.evaluate((el) => getComputedStyle(el).clipPath)
    check(`${id} reaches the revealed frame after entry`, after !== before[1], `${before[1]} → ${after}`)
  }
}

async function resetManual(page, check) {
  const frame = await page.locator('#manual').evaluate(async (el) => {
    const kui = window.__kui
    const start = getComputedStyle(el).opacity
    kui.activate(el)
    await el.getAnimations()[0].finished
    const end = getComputedStyle(el).opacity
    kui.reset(el)
    kui.process(el)
    const reset = getComputedStyle(el).opacity
    const time = el.getAnimations()[0].currentTime
    kui.replay(el)
    await el.getAnimations()[0].finished
    return { start, end, reset, time, replay: getComputedStyle(el).opacity }
  })
  check('reset and process put a finished manual effect back on its paused first frame',
    frame.start === '0' && frame.end === '1' && frame.reset === '0' && frame.time === 0, JSON.stringify(frame))
  check('explicit replay still runs forward to completion', frame.replay === '1', JSON.stringify(frame))
}

async function labels(page, check) {
  const slivers = await page.locator('#label').evaluate(async (el) => {
    const [from, to] = el.children
    const remaining = (part) => {
      const range = document.createRange()
      range.selectNodeContents(part)
      const text = range.getBoundingClientRect()
      const clip = el.getBoundingClientRect()
      return Math.max(0, Math.min(text.right, clip.right) - Math.max(text.left, clip.left))
    }
    const initial = remaining(to)
    el.focus()
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    await Promise.all(el.getAnimations({ subtree: true }).map((animation) => animation.finished))
    const focused = remaining(from)
    el.blur()
    return { initial, focused }
  })
  check('the horizontal mask hides both unequal labels fully at their outgoing edges',
    slivers.initial < 0.5 && slivers.focused < 0.5, JSON.stringify(slivers))
}

async function swapTeardown(page, check) {
  const panel = page.locator('#panel')
  await page.locator('#swap').click()
  await page.waitForFunction(() => document.getElementById('panel').hasAttribute('data-open'))
  check('the live view-swap runs after its delay', await panel.getAttribute('data-open') === '', '')
  await page.locator('#swap').evaluate((el) => {
    el.click()
    el.click()
    window.__kui.reset(el)
  })
  await page.waitForTimeout(200)
  check('view-swap drops all queued clicks after reset', await panel.getAttribute('data-open') === '', '')
}

async function focusRing(page, check) {
  const input = page.locator('#ring input')
  const wrapper = page.locator('#ring')
  const read = () => wrapper.evaluate((el) => {
    const style = getComputedStyle(el)
    return { shadow: style.boxShadow, outline: style.outlineStyle, offset: style.outlineOffset, tracks: el.getAnimations().map((a) => a.animationName) }
  })
  const idle = await read()
  await input.focus()
  await page.waitForFunction(() => document.getElementById('ring').dataset.kuiState === 'finished')
  const focused = await read()
  await input.blur()
  await page.waitForFunction(() => document.getElementById('ring').dataset.kuiState === 'ready')
  const blurred = await read()
  check('focus-ring grows and reverses on blur alongside its comma-chain neighbor',
    focused.shadow !== idle.shadow && blurred.shadow === idle.shadow && focused.tracks.length === 2,
    JSON.stringify({ idle, focused, blurred }))
  await page.emulateMedia({ forcedColors: 'active' })
  await input.focus()
  const forcedFocus = await read()
  await input.blur()
  const forcedBlur = await read()
  check('forced colors shows an outline on the ring wrapper only while its input has focus',
    forcedFocus.outline === 'solid' && forcedFocus.offset === '2px' && forcedBlur.outline === 'none' && forcedFocus.tracks.length === 2,
    JSON.stringify({ forcedFocus, forcedBlur }))
}

export async function run({ browser }) {
  const { check, results } = createChecker()
  const page = await browser.newPage({ viewport: { width: 900, height: 700 } })
  try {
    await page.goto(FIXTURE)
    await enter(page, check)
    await resetManual(page, check)
    await labels(page, check)
    await swapTeardown(page, check)
    await focusRing(page, check)
  } finally {
    await page.close()
  }
  return results
}
