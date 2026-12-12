import { createChecker, startStaticServer } from '../../scripts/browser-harness.mjs'
import { VIEWPORTS, listDemoPages, nextFrames, openDemoPage } from './lib/demo-pages.mjs'

/**
 * Regressions specific to shipped `demo/*.html` pages — one named check per bug, each written to
 * fail on the page as it was before the fix. Properties true of every page belong in
 * `page-invariants.test.mjs` instead.
 *
 * Checks (each named `<page> @ <viewport>: <regression>`):
 *   1. one animator per page: no "an animator was created by hand" warning on load. `kuinetic.js`
 *      starts an animator itself; a page that also calls `kuinetic.kuinetic(...).start()` gets a
 *      second one (or a silently adopted one) and the library says so. A page that wants its own
 *      options puts `data-kui-manual` on the script tag.
 *   2. (index.html) the `target:` hoists reach their elements. The home page teaches `target:` by
 *      declaring `pop` once on `.deck-shell` / `#reel`, the chip entrance once on `.lab-chips`, and
 *      the tile entrance once on `.slices`, instead of repeating each on every child. Every element
 *      they name must really receive the effect (`data-kui-fx`), the Gestures tile — which has no
 *      entrance and must not gain one — must not, and the page must load with no library warning
 *      ("cannot be retargeted", "activation ... is not supported", "already carries its own
 *      data-kui"). The `.deck-contract` caption must print the shell's real attribute.
 *   3. (index.html) a click inside the `swipe-x` video hero reaches what was pressed. Pointer
 *      capture taken on `pointerdown` retargets the `click` at the section, which killed every dot
 *      and "Show code" chip in it; `swipeable` must only capture once a drag starts, never on a tap.
 */
export const name = 'page-regressions'

export async function run({ browser }) {
  const { check, results } = createChecker()
  const { origin, close } = await startStaticServer()
  // KUI_PAGES=a.html,b.html narrows a local run; CI never sets it.
  const only = process.env.KUI_PAGES?.split(',')
  const pages = listDemoPages().filter((page) => !only || only.includes(page.file))

  try {
    for (const { file } of pages) {
      for (const [viewportName, contextOptions] of Object.entries(VIEWPORTS)) {
        // The library's warnings pass the offending element as a second argument; name it, so a failure
        // points at markup rather than at "JSHandle@node".
        const subjects = []
        const nameSubjects = (page) =>
          page.on('console', (msg) => {
            if (msg.type() !== 'warning') return
            const handle = msg.args()[1]
            if (handle) subjects.push(handle.evaluate((el) => el.outerHTML.slice(0, 200)).catch(() => 'n/a'))
          })
        const { context, page, collected } = await openDemoPage(browser, origin, file, contextOptions, { beforeGoto: nameSubjects })
        try {
          if (file === 'index.html') {
            await checkIndexHoists(page, collected, subjects, `${file} @ ${viewportName}`, check)
            await checkHeroTaps(page, `${file} @ ${viewportName}`, check)
          }
          if (file === 'interactive.html') {
            await checkPausedPathSwap(page, `${file} @ ${viewportName}`, check)
            await checkFormAnimations(page, `${file} @ ${viewportName}`, check)
            await checkAccordionIndicators(page, viewportName, check)
          }
          if (['docs.html', 'icons-transitions.html', 'scroll.html'].includes(file) && viewportName === 'phone') {
            await checkMobileMenu(page, file, check)
          }
          if (file === 'icons-transitions.html' && viewportName === 'desktop') {
            await checkIconInput(page, 'keyboard', check)
            await checkIconDisclosures(page, check)
          }
          if (file === 'ambient-feedback.html' && viewportName === 'phone') {
            await checkIconInput(page, 'touch', check)
            await checkFillToggles(page, check)
          }
          const doubled = collected.kuiWarnings.filter((message) => /animator was created by hand/.test(message))
          check(
            `${file} @ ${viewportName}: exactly one animator (no "created by hand" warning)`,
            doubled.length === 0,
            doubled.length ? doubled[0].slice(0, 160) : '',
          )
        } finally {
          await context.close()
        }
      }
    }
  } finally {
    await close()
  }
  return results
}

async function checkAccordionIndicators(page, viewport, check) {
  const headers = page.locator('#faq-accordion .accordion-header')
  const read = () => headers.evaluateAll(async (buttons) => Promise.all(buttons.slice(0, 2).map(async (button) => {
    const icon = button.querySelector('[data-kui-fx~="plus-to-minus"]')
    if (!icon) return null
    await Promise.all(icon.getAnimations({ subtree: true }).map((animation) => animation.finished))
    return [
      button.getAttribute('aria-expanded'), getComputedStyle(button).rotate,
      getComputedStyle(icon).rotate, getComputedStyle(icon.firstElementChild).scale,
    ]
  })))
  const initial = await read()
  await headers.nth(1).click()
  await nextFrames(page)
  const switched = await read()
  const open = ['true', 'none', '90deg', '0']
  const closed = ['false', 'none', 'none', 'none']
  check(`accordion icons follow their headers at ${viewport}`,
    JSON.stringify([initial, switched]) === JSON.stringify([[open, closed], [closed, open]]),
    JSON.stringify({ initial, switched }))
}

async function checkFillToggles(page, check) {
  for (const name of ['heart-fill', 'bookmark-fill']) {
    const result = await page.locator(`.fill-toggle:has([data-kui-fx~="${name}"])`).evaluate(async (button, effect) => {
      const solid = button.querySelector(`[data-kui-fx~="${effect}"]`)
      const initial = [button.getAttribute('aria-pressed'), getComputedStyle(solid).opacity]
      button.click()
      const animation = solid.getAnimations().find((track) => track.animationName === `kui-${effect}`)
      if (!animation) return { initial }
      await animation.ready
      const midpoint = animation.effect.getComputedTiming().duration / 2
      animation.currentTime = midpoint
      button.click()
      const reversed = [button.getAttribute('aria-pressed'), animation.playbackRate, animation.currentTime]
      button.click()
      const resumed = [button.getAttribute('aria-pressed'), animation.playbackRate, animation.currentTime]
      const sameTrack = solid.getAnimations().includes(animation)
      animation.finish()
      await animation.finished
      const filled = getComputedStyle(solid).clipPath
      // The endpoint is `inset(0 0 0 0)`, but the start is `inset(100% 0 0 0)`, and Chromium
      // interpolates the top offset across units: at the end it reports `inset(0% 0px 0px)`,
      // keeping the percentage unit it started from rather than the literal `inset(0px)`. The
      // contract is "fully revealed", so read the offsets as numbers instead of pinning one
      // serialisation of an interpolated value.
      const offsets = [...filled.matchAll(/(-?[\d.]+)(%|px)/g)]
      const revealed = filled.startsWith('inset(') && offsets.length > 0 &&
        offsets.every((match) => Number.parseFloat(match[1]) === 0)
      button.click()
      animation.finish()
      await new Promise(requestAnimationFrame)
      const empty = [button.getAttribute('aria-pressed'), getComputedStyle(solid).opacity]
      return { initial, midpoint, reversed, resumed, sameTrack, filled, revealed, empty }
    }, name)
    const { initial, midpoint, reversed, resumed, sameTrack, revealed, empty } = result
    check(`${name} changes direction in place and settles at both endpoints`,
      initial[0] === 'false' && initial[1] === '0' &&
      reversed?.[0] === 'false' && reversed[1] === -1 && Math.abs(reversed[2] - midpoint) < 1 &&
      resumed?.[0] === 'true' && resumed[1] === 1 && Math.abs(resumed[2] - midpoint) < 1 &&
      sameTrack && revealed && empty?.[0] === 'false' && empty[1] === '0',
      JSON.stringify(result))
  }
}

async function checkIconInput(page, input, check) {
  const play = page.locator('button[data-kui="play-to-pause toggle:click"]')
  if (input === 'touch') await play.tap()
  else await play.press('Enter')
  const playing = [await play.getAttribute('aria-pressed'), await play.getAttribute('aria-label')]
  await nextFrames(page)
  const bars = await play.locator('[data-kui-part="bar"]').evaluateAll(async (parts) => {
    await Promise.all(parts.flatMap((part) => part.getAnimations().map((animation) => animation.finished)))
    return parts.map((part) => {
      const { width, height, left, right, top } = part.getBoundingClientRect()
      const style = getComputedStyle(part)
      return { width, height, left, right, top, clip: style.clipPath, visible: part.checkVisibility({ opacityProperty: true }) }
    })
  })
  check(
    `Pause renders two visible vertical bars after ${input} activation`,
    bars.length === 2 && bars.every(({ width, height, clip, visible }) => height > width * 2 && width > 0 && clip === 'none' && visible) &&
      bars[0].right < bars[1].left && Math.abs(bars[0].top - bars[1].top) < 1,
    JSON.stringify(bars),
  )
  if (input === 'touch') await play.tap()
  else await play.press('Space')
  const paused = [await play.getAttribute('aria-pressed'), await play.getAttribute('aria-label')]
  check(
    `icon toggle handles ${input} clicks`,
    playing[0] === 'true' && playing[1] === 'Pause' && paused[0] === 'false' && paused[1] === 'Play',
    JSON.stringify({ playing, paused }),
  )
}

async function checkIconDisclosures(page, check) {
  for (const [id, openLabel, closedLabel] of [
    ['icons-demo-menu', 'Toggle menu', 'Toggle menu'],
    ['icons-demo-answer', 'Collapse', 'Expand'],
  ]) {
    const button = page.locator(`button[aria-controls="${id}"]`)
    const panel = page.locator(`#${id}`)
    const read = async () => [
      await button.getAttribute('aria-expanded'), await button.getAttribute('aria-label'), await panel.isVisible(),
    ]
    const initial = await read()
    await button.click()
    const opened = await read()
    await button.click()
    const closed = await read()
    check(
      `disclosure synchronizes its controlled panel (${id})`,
      JSON.stringify([initial, opened, closed]) === JSON.stringify([
        ['false', closedLabel, false], ['true', openLabel, true], ['false', closedLabel, false],
      ]),
      JSON.stringify({ initial, opened, closed }),
    )
  }
}

async function checkMobileMenu(page, file, check) {
  const hamburger = page.locator('[data-nav-hamburger]')
  const read = () => hamburger.evaluate((button) => [
    button.getAttribute('aria-expanded'),
    document.querySelector('[data-nav-panel]').hidden,
    document.querySelector('[data-nav-backdrop]').hidden,
  ])
  await hamburger.tap()
  const opened = await read()
  const scrim = await page.locator('[data-nav-backdrop]').evaluate((el) => {
    const { top, left, right, bottom } = el.getBoundingClientRect()
    return {
      coversViewport: top === 0 && left === 0 && right === innerWidth && bottom === innerHeight,
      catchesOutsideTap: [
        [1, 1], [innerWidth - 2, 1], [1, innerHeight - 2], [innerWidth - 2, innerHeight - 2],
      ].every(([x, y]) => document.elementFromPoint(x, y) === el),
    }
  })
  await page.touchscreen.tap(4, VIEWPORTS.phone.viewport.height - 4)
  const tapped = await read()
  check(`${file}: mobile scrim covers the viewport and closes on an outside tap`,
    scrim.coversViewport && scrim.catchesOutsideTap && JSON.stringify(tapped) === '["false",true,true]',
    JSON.stringify({ scrim, tapped }))
  await hamburger.tap()
  await page.keyboard.press('Escape')
  const escaped = await read()
  await hamburger.tap()
  const reopened = await read()
  await page.setViewportSize(VIEWPORTS.desktop.viewport)
  await nextFrames(page)
  const desktop = await read()
  await page.setViewportSize(VIEWPORTS.phone.viewport)
  await nextFrames(page)
  const phone = await read()
  const states = { opened, escaped, reopened, desktop, phone }
  check(
    `${file}: mobile menu closes on Escape and breakpoint change`,
    JSON.stringify(Object.values(states)) === JSON.stringify([
      ['true', false, false], ['false', true, true], ['true', false, false], ['false', false, true], ['false', true, true],
    ]),
    JSON.stringify(states),
  )
}

async function checkPausedPathSwap(page, label, check) {
  const pause = page.locator('#path-pause')
  await pause.click()
  await page.locator('#path-group button[value^="path-wave "]').click()
  await page.waitForFunction(() => document.querySelector('#path-rider').getAttribute('data-kui-fx')?.split(' ').includes('path-wave'))
  const held = await page.locator('#path-rider').evaluate(async (rider) => {
    const animation = rider.getAnimations().find((item) => item.animationName === 'kui-motion-travel')
    const frame = () => new Promise(resolve => requestAnimationFrame(resolve))
    await frame()
    const time = animation?.currentTime
    await frame()
    await frame()
    return typeof time === 'number' && animation.playState === 'paused' && animation.currentTime === time
  })
  const pressed = await pause.getAttribute('aria-pressed')
  const text = await pause.textContent()
  await pause.click()
  const running = await page.locator('#path-rider').evaluate((rider) =>
    rider.getAnimations().some((item) => item.animationName === 'kui-motion-travel' && item.playState === 'running'))
  check(`${label}: paused path stays paused after swap`, held && pressed === 'true' && text === 'Play' && running,
    `held=${held}, pressed=${pressed}, button=${text}, resumed=${running}`)
}

async function checkFormAnimations(page, label, check) {
  const form = page.locator('#join-form')
  await form.evaluate((el) => {
    el.addEventListener('kui:start', ({ target }) => {
      if (target.matches('[data-kui-fx~="validate-shake"], [data-kui-fx~="validate-check"]')) {
        target.dataset.starts = String(Number(target.dataset.starts ?? 0) + 1)
      }
    })
  })
  await page.locator('#join-email').press('Enter')
  const rejected = await form.evaluate((el) => ({
    focused: document.activeElement.id,
    shakes: [...el.querySelectorAll('[data-kui-fx~="validate-shake"]')].map((field) => field.dataset.starts),
    stage: el.querySelector('.join-submit').getAttribute('data-kui-stage'),
  }))
  check(`${label}: native invalid shakes wrappers and focuses first field`,
    rejected.focused === 'join-name' && rejected.shakes.join(',') === '1,1,1,1', JSON.stringify(rejected))
  check(`${label}: Enter does not spin an invalid submit`, rejected.stage === 'idle', JSON.stringify(rejected))

  const email = page.locator('#join-email')
  const tick = page.locator('#join-email-tick')
  // The stroke can reach its endpoint before the animator settles. Correcting while the tick
  // is still reversing turns that run around without emitting another kui:start.
  const waitForTick = (offset, state) => page.waitForFunction(
    ({ offset, state }) => {
      const path = document.querySelector('#join-email-tick')
      return path.getAttribute('data-kui-state') === state &&
        Number.parseFloat(getComputedStyle(path).strokeDashoffset) === offset
    },
    { offset, state },
  )
  await email.fill('first@example.com')
  await waitForTick(0, 'finished')
  await email.fill('second@example.com')
  await email.blur()
  const first = await tick.getAttribute('data-starts')
  await email.fill('invalid')
  await waitForTick(24, 'ready')
  await email.fill('third@example.com')
  await waitForTick(0, 'finished')
  const afterEdit = await tick.getAttribute('data-starts')
  await form.evaluate((el) => el.reset())
  await waitForTick(24, 'ready')
  check(`${label}: valid check plays once and clears on edit or reset`,
    first === '1' && afterEdit === '2', `starts before invalid edit=${first}, after correction=${afterEdit}`)
}

/** Check 2. Runs in the page; returns plain data so the assertions stay out here. */
async function measureIndexHoists(page) {
  return page.evaluate(() => {
    const fx = (el) => (el.getAttribute('data-kui-fx') || '').split(/\s+/).filter(Boolean)
    const own = (el) => el.hasAttribute('data-kui')
    const collect = (selector, effect) => {
      const all = [...document.querySelectorAll(selector)]
      return {
        total: all.length,
        missing: all.filter((el) => !fx(el).includes(effect)).length,
        withOwnAttr: all.filter(own).length,
      }
    }
    const slices = [...document.querySelectorAll('.slices > .slice')]
    const gesture = slices.filter((el) => el.querySelector('.slice-puck'))
    const others = slices.filter((el) => !el.querySelector('.slice-puck'))
    const shell = document.getElementById('deck-demo')
    const caption = document.querySelector('.deck-contract code')?.textContent ?? ''
    return {
      pop: collect('.yt-play', 'pop'),
      chips: collect('.lab-chip', 'fade-up'),
      tiles: {
        total: others.length,
        missing: others.filter((el) => !fx(el).includes('tween-from')).length,
        withOwnAttr: others.filter(own).length,
        gestureCount: gesture.length,
        gestureFx: gesture.map((el) => el.getAttribute('data-kui-fx')),
        gestureOwn: gesture.filter(own).length,
      },
      captionMatches: !!shell && caption === `data-kui="${shell.getAttribute('data-kui')}"`,
    }
  })
}

/** Check 3. Real mouse clicks (down + up, no movement) on the hero's own controls. */
async function checkHeroTaps(page, label, check) {
  const hero = page.locator('.video-hero')
  await hero.scrollIntoViewIfNeeded()
  await page.evaluate(() => {
    window.__heroClickTargets = []
    document.addEventListener('click', (event) => window.__heroClickTargets.push(event.target.className), true)
  })
  const chip = page.locator('.video-hero-slide.is-active .video-hero-code')
  await chip.click()
  const chipTarget = await page.evaluate(() => String(window.__heroClickTargets.at(-1)))
  check(
    `${label}: a click on the hero "Show code" chip reaches the chip, not the swipe-x section`,
    chipTarget.includes('video-hero-code'),
    `click target was "${chipTarget}"`,
  )
  // The chip opens the code modal, which covers the dots; close it the way a user would.
  await page.keyboard.press('Escape')
  const dots = page.locator('.video-hero-dot')
  const targets = await dots.evaluateAll((buttons) => buttons.map((button) => {
    const { width, height, left, right } = button.getBoundingClientRect()
    return { width, height, left, right }
  }))
  check(`${label}: hero dots have separate 24px hit areas`,
    targets.length === 3 && targets.every(({ width, height, left }, i) =>
      width >= 24 && height >= 24 && (i === 0 || targets[i - 1].right <= left)),
    JSON.stringify(targets))
  await dots.nth(1).click({ position: { x: 2, y: 2 } })
  const active = await page.evaluate(() => document.querySelector('.video-hero-slide.is-active')?.id)
  check(
    `${label}: clicking a hero dot switches the slide`,
    active === 'video-hero-slide-1',
    `active slide is ${active}`,
  )
}

async function checkIndexHoists(page, collected, subjects, label, check) {
  const m = await measureIndexHoists(page)
  const each = (what, group) =>
    check(
      `${label}: every ${what} gets the hoisted effect and none keeps its own data-kui`,
      group.total > 0 && group.missing === 0 && group.withOwnAttr === 0,
      `${group.total} found, ${group.missing} without the effect, ${group.withOwnAttr} still carrying data-kui`,
    )
  each('.yt-play (deck + reel) gets pop', m.pop)
  each('.lab-chip gets its fade-up', m.chips)
  each('non-gesture .slice gets its tween-from', m.tiles)
  check(
    `${label}: the Gestures tile gets no entrance`,
    m.tiles.gestureCount === 1 && m.tiles.gestureFx.every((value) => value === null) && m.tiles.gestureOwn === 0,
    `${m.tiles.gestureCount} gesture tile(s), data-kui-fx=${JSON.stringify(m.tiles.gestureFx)}`,
  )
  check(`${label}: the deck caption prints the shell's real attribute`, m.captionMatches)
  check(
    `${label}: no library warnings on load`,
    collected.kuiWarnings.length === 0,
    collected.kuiWarnings.length ? `${collected.kuiWarnings[0].slice(0, 160)} on ${(await Promise.all(subjects))[0]}` : '',
  )
}
