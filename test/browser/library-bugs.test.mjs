import { fileURLToPath } from 'node:url'
import { createChecker } from '../../scripts/browser-harness.mjs'

export const name = 'library-bugs'

const FIXTURE = `file://${fileURLToPath(new URL('./fixtures/library-bugs.html', import.meta.url))}`

async function enter(page, check) {
  for (const id of ['wipe', 'curtain']) {
    const panel = page.locator(`#${id}`)
    // The reveal channels, not one hard-coded property: `curtain-reveal` animates `clip-path`,
    // while the wipes animate `--kui-wipe-progress` and paint it through `mask-image`. Reading
    // only `clip-path` reported the wipe as `none → none` while its mask visibly opened.
    const read = () => panel.evaluate((el) => {
      const style = getComputedStyle(el)
      return {
        state: el.dataset.kuiState,
        frame: [style.clipPath, style.maskImage, style.getPropertyValue('--kui-wipe-progress').trim()].join('|'),
      }
    })
    const before = await read()
    check(`${id} waits below the fold`, before.state === 'ready', `${before.state}, ${before.frame}`)
    await panel.scrollIntoViewIfNeeded()
    await page.waitForFunction((id) => document.getElementById(id).dataset.kuiState === 'finished', id)
    const after = await read()
    check(`${id} reaches the revealed frame after entry`, after.frame !== before.frame, `${before.frame} → ${after.frame}`)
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

async function lazyRing(page, check, deferred) {
  const ring = page.locator('#lazy-deck')
  const card = ring.locator('[data-kui-step-state="active"]')
  await ring.scrollIntoViewIfNeeded()
  await page.waitForFunction(() => {
    const image = document.querySelector('#lazy-deck [data-kui-step-state="active"]')
    return image.complete && image.naturalWidth > 0
  })
  check('a previously deferred image loads when its carousel comes into view', deferred, '')
  await card.click()
  const image = page.locator('dialog.kui-lightbox[open] figure img')
  await image.waitFor({ state: 'visible' })
  check('a click on the loaded, projected image opens that image',
    await image.getAttribute('alt') === await card.getAttribute('alt'), await image.getAttribute('alt'))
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
  const mutations = await page.locator('#swap').evaluate(async (el) => {
    let changed = 0
    const observer = new MutationObserver((records) => { changed += records.length })
    observer.observe(document.querySelector('#panel'), { attributeFilter: ['data-open'] })
    el.click()
    el.click()
    window.__kui.reset(el)
    await new Promise((resolve) => setTimeout(resolve, 200))
    observer.disconnect()
    return changed
  })
  check('view-swap drops all queued clicks after reset', mutations === 0, `${mutations} mutations after reset`)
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
  const plain = page.locator('#plain-ring')
  const plainShadow = () => plain.evaluate((el) => getComputedStyle(el).boxShadow)
  const plainIdle = await plainShadow()
  await plain.focus()
  await plain.evaluate((el) => el.getAnimations()[0].finished)
  const plainFocused = await plainShadow()
  await plain.blur()
  await plain.evaluate((el) => el.getAnimations()[0].finished)
  const plainBlurred = await plainShadow()
  check('a bare focus-ring also returns to its first frame after blur',
    plainIdle !== plainFocused && plainIdle === plainBlurred, JSON.stringify({ plainIdle, plainFocused, plainBlurred }))
  await page.emulateMedia({ forcedColors: 'active' })
  await input.focus()
  const forcedFocus = await read()
  await input.blur()
  const forcedBlur = await read()
  check('forced colors shows an outline on the ring wrapper only while its input has focus',
    forcedFocus.outline === 'solid' && forcedFocus.offset === '2px' && forcedBlur.outline === 'none' && forcedFocus.tracks.length === 2,
    JSON.stringify({ forcedFocus, forcedBlur }))
}

async function scrollEasing(page, check) {
  const easing = await page.evaluate(() => {
    const declarations = [
      'parallax-y timeline:view', 'parallax-x timeline:scroll', 'parallax-scale timeline:pin',
      'parallax-rotate timeline:pin', 'depth-layer timeline:view', 'image-parallax-frame timeline:view',
      'scroll-fade timeline:view', 'scroll-desaturate timeline:view', 'scroll-skew timeline:view',
      'scroll-progress-bar timeline:scroll', 'scroll-progress-bar-y timeline:scroll', 'scroll-progress-ring timeline:scroll',
      'parallax-y timeline:view ease:ease-in', 'fade-up on:manual',
    ]
    return declarations.map((declaration) => {
      const el = document.createElement('div')
      el.dataset.kui = declaration
      document.body.append(el)
      window.__kui.process(el)
      const result = [declaration, getComputedStyle(el).animationTimingFunction]
      window.__kui.reset(el)
      el.remove()
      return result
    })
  })
  check('scroll-linked presets default to linear timing across view, scroll, and pin',
    easing.slice(0, -2).every(([, value]) => value === 'linear'), JSON.stringify(easing))
  check('authored scroll easing and the clock-driven fade default still apply',
    easing.at(-2)[1] === 'ease-in' && easing.at(-1)[1] === 'ease-out', JSON.stringify(easing.slice(-2)))
}

async function storyOnPhone(page, check) {
  const result = await page.locator('#story').evaluate(async (story) => {
    const [band, list] = story.children
    window.scrollTo(0, window.scrollY + story.getBoundingClientRect().top + 180)
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    const step = list.firstElementChild
    const box = band.getBoundingClientRect()
    const hit = document.elementFromPoint(box.left + box.width / 2, box.bottom - 20)
    return {
      overlapping: step.getBoundingClientRect().top < box.bottom,
      mediaOnTop: band.contains(hit),
      fill: getComputedStyle(step).backgroundColor,
    }
  })
  check('phone scroll-story puts sticky media above the passing text and lets the theme show through',
    result.overlapping && result.mediaOnTop && result.fill === 'rgba(0, 0, 0, 0)', JSON.stringify(result))
}

async function touchMotion(page, check) {
  const input = await page.context().newCDPSession(page)
  const samples = [
    ['touch-tilt', 'transform', 'rotateY(-', 'rotateY(0deg)'],
    ['touch-parallax span', 'translate', '-', '0px'],
    ['touch-spot', '--kui-spotlight-opacity', '1', '0'],
    ['touch-proximity', '--kui-proximity-opacity', '1', '0'],
    ['touch-wobble', '--kui-wobble-x', '-', null],
  ]
  try {
    for (const [selector, property, active, rest] of samples) {
      const probe = page.locator(`#${selector}`)
      const box = await probe.boundingBox()
      const owner = page.locator(`#${selector.split(' ')[0]}`)
      const touch = await owner.boundingBox()
      const x = touch.x + 10
      const y = box.y + box.height / 2
      await input.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] })
      const pressed = await probe.evaluate((el, property) => el.style.getPropertyValue(property), property)
      const type = selector === 'touch-proximity' ? 'touchCancel' : 'touchEnd'
      await input.send('Input.dispatchTouchEvent', { type, touchPoints: [] })
      const released = await probe.evaluate((el, property) => el.style.getPropertyValue(property), property)
      check(`${selector} moves on primary touch and settles when contact ends`,
        pressed.includes(active) && (rest === null || released.includes(rest)), `${pressed} → ${released}`)
    }
    check('synthetic cursor dots stay absent on a touchscreen',
      await page.locator('.kui-cursor-dot').count() === 0, '')
    await pressFeedback(page, input, check)
  } finally {
    await input.detach()
  }
}

async function pressFeedback(page, input, check) {
  const probe = page.locator('#touch-hover')
  const { x, y, width, height } = await probe.boundingBox()
  const read = () => probe.evaluate((el) => [getComputedStyle(el).translate, getComputedStyle(el, '::after').animationName])
  const idle = await read()
  await input.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x + width / 2, y: y + height / 2 }] })
  await page.waitForTimeout(100)
  const held = await read()
  await input.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await page.waitForTimeout(100)
  const released = await read()
  check('the CSS hover presets move during touch contact and return to rest on release',
    idle[0] === 'none' && held[0] !== 'none' && held[1] === 'kui-shine-sweep' &&
      released[0] === 'none' && released[1] === 'none',
    JSON.stringify({ idle, held, released }))
}

async function lightboxFocus(page, check) {
  const card = page.locator('#group a').first()
  const viewer = page.locator('dialog.kui-lightbox')
  await card.locator('img').click()
  await viewer.waitFor({ state: 'visible' })
  await page.mouse.move(850, 10)
  await page.keyboard.press('Escape')
  await viewer.waitFor({ state: 'hidden' })
  const readCard = () => card.evaluate(async (el) => {
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    await Promise.all(el.getAnimations().map((animation) => animation.finished))
    return { focused: el === document.activeElement, grow: getComputedStyle(el).flexGrow }
  })
  const result = await readCard()
  check('Escape returns focus to the clicked card without holding open its pointer expansion',
    result.focused && result.grow === '1', JSON.stringify(result))
  await page.keyboard.press('Tab')
  await page.keyboard.press('Shift+Tab')
  await page.keyboard.press('Enter')
  await viewer.waitFor({ state: 'visible' })
  await page.keyboard.press('Escape')
  await viewer.waitFor({ state: 'hidden' })
  const keyboard = await readCard()
  check('Escape retains the expanded card when the visitor opened the viewer by keyboard',
    keyboard.focused && keyboard.grow === '4', JSON.stringify(keyboard))
}

export async function run({ browser }) {
  const { check, results } = createChecker()
  const page = await browser.newPage({ viewport: { width: 900, height: 700 } })
  try {
    await page.goto(FIXTURE)
    const deferred = await page.locator('#lazy-deck img').evaluateAll((images) =>
      images.every((image) => image.naturalWidth === 0))
    await enter(page, check)
    await resetManual(page, check)
    await labels(page, check)
    await swapTeardown(page, check)
    await focusRing(page, check)
    await page.emulateMedia({ forcedColors: 'none' })
    await scrollEasing(page, check)
    await lightboxFocus(page, check)
    await lazyRing(page, check, deferred)
  } finally {
    await page.close()
  }
  const phone = await browser.newPage({ viewport: { width: 390, height: 740 }, hasTouch: true, isMobile: true })
  try {
    await phone.goto(FIXTURE)
    await touchMotion(phone, check)
    await storyOnPhone(phone, check)
  } finally {
    await phone.close()
  }
  return results
}
