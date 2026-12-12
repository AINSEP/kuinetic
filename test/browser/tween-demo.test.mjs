import { createChecker, startStaticServer } from '../../scripts/browser-harness.mjs'
import { openDemoPage, VIEWPORTS } from './lib/demo-pages.mjs'

export const name = 'tween-demo'

async function bounceGeometry(page) {
  const runner = page.locator('.hop-track img')
  await runner.scrollIntoViewIfNeeded()
  await page.waitForFunction(() => document.querySelector('.hop-track img').getAnimations().some((anim) => anim.playState === 'running'))
  return runner.evaluate((el) => {
    const path = el.getAnimations().find((anim) => anim.animationName === 'kui-motion-travel')
    path.pause()
    const duration = path.effect.getTiming().duration
    const points = [0, 37, 74, 94, 114, 122, 130].map((length) => {
      path.currentTime = duration * length / 130
      const { x, y } = el.getBoundingClientRect()
      return { x, y }
    })
    return {
      feet: [points[0].y, points[2].y, points[4].y, points[6].y],
      rises: [points[0].y - points[1].y, points[2].y - points[3].y, points[4].y - points[5].y],
      x: points.map(({ x }) => x),
    }
  })
}

async function crossingGeometry(page) {
  const stage = page.locator('#t-paths')
  await stage.scrollIntoViewIfNeeded()
  await page.waitForFunction(() => document.querySelector('#t-paths .route-front').getAnimations().some((anim) => anim.playState === 'running'))
  return stage.evaluate((host) => {
    const travellers = [...host.querySelectorAll('.path-runner')]
    const stageBox = host.getBoundingClientRect()
    const fitsStage = (travel) => {
      const { left, right, top, bottom } = travel.getBoundingClientRect()
      return left >= stageBox.left - 1 && right <= stageBox.right + 1 &&
        top >= stageBox.top - 1 && bottom <= stageBox.bottom + 1
    }
    const sample = travellers.map((travel) => {
      const path = travel.getAnimations()[0]
      path.pause()
      path.currentTime = 3200
      const photo = travel.querySelector('img')
      const layers = photo.getAnimations()
      layers.forEach((animation) => { animation.pause(); animation.currentTime = 3200 })
      return {
        fits: fitsStage(travel), width: travel.offsetWidth, height: travel.offsetHeight,
        opacity: Number(getComputedStyle(photo).opacity), layers: layers.length,
        distance: getComputedStyle(travel).offsetDistance, route: getComputedStyle(travel).offsetPath,
      }
    })
    return {
      travellers: sample.length,
      inside: sample.every(({ fits, width, height }) => fits && height > width && height < stageBox.height / 2),
      visible: sample.filter(({ opacity }) => opacity > 0.2).length,
      layers: sample.every((entry) => entry.layers === 3),
      routes: new Set(sample.map(({ route }) => route)).size,
      distinctProgress: new Set(sample.map(({ distance }) => distance)).size,
    }
  })
}

async function reducedMotionScene(browser, origin, check) {
  const { context, page } = await openDemoPage(browser, origin, 'tween.html', VIEWPORTS.phone, {
    beforeGoto: (page) => page.emulateMedia({ reducedMotion: 'reduce' }),
  })
  try {
    const scene = page.locator('#t-paths')
    await scene.scrollIntoViewIfNeeded()
    const visible = await scene.evaluate((el) => getComputedStyle(el).opacity === '1')
    const cards = await scene.locator('.path-runner').evaluateAll((travellers) =>
      travellers.map((travel) => {
        const { x, y } = travel.getBoundingClientRect()
        const photo = travel.querySelector('img')
        const moving = travel.getAnimations().length + photo.getAnimations().length
        return { x, y, moving, opacity: getComputedStyle(photo).opacity }
      }),
    )
    check('reduced motion shows ten static cards',
      visible && cards.length === 10 && cards.every(({ moving, opacity }) => moving === 0 && opacity === '1') &&
      new Set(cards.map(({ x, y }) => `${x},${y}`)).size === 10, JSON.stringify(cards))
  } finally {
    await context.close()
  }
}

export async function run({ browser }) {
  const { check, results } = createChecker()
  const { origin, close } = await startStaticServer()
  try {
    for (const viewport of ['desktop', 'phone']) {
      const { context, page, collected } = await openDemoPage(browser, origin, 'tween.html', VIEWPORTS[viewport])
      try {
        const bounce = await bounceGeometry(page)
        const [first, second, third] = bounce.rises
        check(`${viewport}: three shrinking semicircles land on one baseline`,
          first > second && second > third && third > 5 &&
          bounce.feet.every((y) => Math.abs(y - bounce.feet[0]) < 1) &&
          bounce.x.every((x, i) => i === 0 || x > bounce.x[i - 1]), JSON.stringify(bounce))

        const paths = await crossingGeometry(page)
        check(`${viewport}: ten staggered travellers on two paths with layered tweens`,
          paths.travellers === 10 && paths.layers && paths.inside && paths.visible >= 5 &&
          paths.routes === 2 && paths.distinctProgress >= 6, JSON.stringify(paths))

        const tilts = await page.evaluate(() => ['#t-burst', '#t-sburst'].map(
          (id) => getComputedStyle(document.querySelector(`${id} .card`)).rotate,
        ))
        check(`${viewport}: both Burst scenes keep their authored tilt`,
          tilts.every((tilt) => tilt === '-11deg'), JSON.stringify(tilts))

        const holdsChips = await page.evaluate(() => [...document.querySelectorAll('main section')].every(
          (section) => section.querySelector('.kui-show-code-toggle'),
        ))
        check(`${viewport}: all sections have Show code and both new scenes load`,
          holdsChips && !collected.brokenAssets.length && !collected.errors.length, JSON.stringify(collected))
      } finally {
        await context.close()
      }
    }
    await reducedMotionScene(browser, origin, check)
    return results
  } finally {
    await close()
  }
}
