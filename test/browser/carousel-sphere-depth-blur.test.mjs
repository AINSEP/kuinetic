import { fileURLToPath } from 'node:url'
import { createChecker } from '../../scripts/browser-harness.mjs'

export const name = 'carousel-sphere-depth-blur'

const demoPath = file => fileURLToPath(new URL('../../demo/' + file, import.meta.url))
const image = 'data:image/svg+xml,' + encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 3 4"><rect width="3" height="4" fill="teal"/><path d="M0 0l3 4M0 4l3-4" stroke="white"/></svg>',
)

async function mount(context, params, reducedMotion = 'no-preference') {
  const page = await context.newPage()
  await page.emulateMedia({ reducedMotion })
  const artwork = [1, 2, 3].map(i => `<div><img data-kui-sphere-artwork src="${image}" alt="Card ${i}"></div>`).join('')
  await page.setContent(`<!doctype html><style>
    body { margin: 0 }
    img { display: block; width: 120px; height: 160px }
  </style>
  <div id="sphere" data-kui="carousel-3d shape:sphere facing:camera tilt:0deg radius:200px duration:0ms hover:none ${params}">
    ${artwork}<img src="${image}" alt="Bare image">
  </div>`)
  await page.addStyleTag({ path: demoPath('kuinetic.css') })
  await page.addScriptTag({ path: demoPath('kuinetic.js') })
  await page.evaluate(() => window.kuinetic.kuinetic().start())
  await page.waitForSelector('#sphere > [data-kui-step-offset]', { state: 'attached' })
  return page
}

async function snapshot(page) {
  return page.locator('#sphere').evaluate(host => {
    const style = getComputedStyle(host)
    return {
      position: Number(style.getPropertyValue('--kui-step-position')),
      pitch: parseFloat(style.getPropertyValue('--kui-sphere-pitch')) || 0,
      scale: Number(style.scale),
      radius: parseFloat(style.getPropertyValue('--kui-sphere-radius')),
      dragging: host.dataset.kuiRingDragging === 'true',
      spinning: host.dataset.kuiRingSpinning === 'true',
      slides: [...host.children].map(slot => {
        const artwork = slot.firstElementChild ?? slot
        const slotStyle = getComputedStyle(slot)
        const placement = new DOMMatrixReadOnly(slotStyle.transform)
        const box = artwork.getBoundingClientRect()
        const filter = getComputedStyle(artwork).filter
        return {
          x: placement.m41,
          z: placement.m43,
          blur: filter === 'none' ? null : Number(/^blur\((.+)px\)$/.exec(filter)?.[1]),
          slotFilter: slotStyle.filter,
          inert: slot.inert,
          left: box.left,
          right: box.right,
        }
      }),
    }
  })
}

// Read the browser's placement matrix as an independent measure of depth.
function followsDepth(frame, maxBlur) {
  return frame.slides.slice(0, 3).every(({ z, blur, slotFilter }) =>
    blur !== null && slotFilter === 'none' &&
    Math.abs(blur - maxBlur * (1 - z / frame.radius) / 2) < 0.02)
}

async function checkOverlap(page, check) {
  const result = await page.locator('#sphere').evaluate(host => {
    const slots = [...host.children]
    const [near, , far] = slots
    const front = near.firstElementChild.getBoundingClientRect()
    const back = far.firstElementChild.getBoundingClientRect()
    const top = Math.max(front.top, back.top)
    const bottom = Math.min(front.bottom, back.bottom)
    const x = (Math.max(front.left, back.left) + Math.min(front.right, back.right)) / 2
    const y = (top + bottom) / 2
    const hitOrder = () => [...new Set(document.elementsFromPoint(x, y)
      .map(node => slots.indexOf(node.closest('[data-kui-step-offset]')))
      .filter(i => i >= 0))]
    const hitSlot = () => {
      const node = document.elementFromPoint(x, y)
      return slots.indexOf(node?.closest('[data-kui-step-offset]') ?? null)
    }
    const normal = hitOrder()
    const inert = far.inert
    // Temporarily allow the far slide to receive hits to check real 3D ordering at the overlap.
    const face = far.dataset.kuiRingFace
    delete far.dataset.kuiRingFace
    far.inert = false
    const depth = hitOrder()
    // This is the assertion: the singular hit test is what a click uses. The plural list
    // is not depth-sorted for 3D-transformed siblings in Chromium.
    const point = hitSlot()
    far.dataset.kuiRingFace = face
    far.inert = inert
    return { overlap: bottom > top, inert, normal, depth, point }
  })
  check('the sphere hits the near artwork first and the far slide is normally inert',
    result.overlap && result.inert && result.normal[0] === 0 && !result.normal.includes(2) &&
    result.point === 0 && result.depth.includes(2), JSON.stringify(result))
}

async function checkDragAndFit(context, check) {
  const page = await mount(context, 'depth-blur:1vw drag-axis:both')
  const start = await snapshot(page)
  check('at zero pitch, the near artwork is sharp and the far artwork is blurred',
    start.pitch === 0 && followsDepth(start, 9) && start.slides[0].blur < 0.01 &&
    start.slides[2].blur > 8, JSON.stringify(start))
  check('a direct image still takes its place on the sphere without a filter',
    start.slides[3].blur === null && start.slides[3].right > start.slides[3].left &&
    Math.abs(start.slides[3].x) > start.radius / 2, JSON.stringify(start.slides[3]))
  await checkOverlap(page, check)

  const box = await page.locator('#sphere [data-kui-sphere-artwork]').first().boundingBox()
  const x = box.x + box.width / 2, y = box.y + box.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x, y + 110, { steps: 6 })
  const pitched = await snapshot(page)
  check('vertical drag updates near and far blur at a second pitch',
    pitched.dragging && pitched.pitch < -35 && followsDepth(pitched, 9) &&
    pitched.slides[0].blur > start.slides[0].blur + 0.5 &&
    pitched.slides[2].blur < start.slides[2].blur - 1 &&
    pitched.slides[2].blur > pitched.slides[0].blur, JSON.stringify(pitched))
  await page.mouse.move(x + 100, y + 110, { steps: 6 })
  const turned = await snapshot(page)
  check('horizontal drag also updates blur during the gesture',
    turned.dragging && Math.abs(turned.position - pitched.position) > 0.3 && followsDepth(turned, 9) &&
    Math.abs(turned.slides[0].blur - pitched.slides[0].blur) > 0.5, JSON.stringify(turned))
  await page.mouse.up()

  await page.setViewportSize({ width: 320, height: 640 })
  await page.waitForFunction(() => Number(getComputedStyle(document.querySelector('#sphere')).scale) < 0.8)
  const phone = await snapshot(page)
  check('the deck fits a narrow viewport and resolves the maximum blur at the new width',
    start.scale === 1 && phone.scale > 0 && followsDepth(phone, 3.2) &&
    phone.slides.every(({ left, right }) => left >= -1 && right <= 321), JSON.stringify(phone))
  await page.close()
}

async function checkSpin(context, check) {
  const page = await mount(context, 'depth-blur:9px spin:2s')
  const start = await snapshot(page)
  await page.waitForFunction(position => {
    const host = document.querySelector('#sphere')
    const delta = Math.abs(Number(host.style.getPropertyValue('--kui-step-position')) - position)
    return Math.min(delta, 4 - delta) > 0.9
  }, start.position)
  const spun = await snapshot(page)
  check('continuous spin changes the artwork blur with the rendered depth',
    spun.spinning && followsDepth(start, 9) && followsDepth(spun, 9) &&
    spun.slides.slice(0, 3).some(({ blur }, i) => Math.abs(blur - start.slides[i].blur) > 1),
    JSON.stringify({ start, spun }))
  await page.close()
}

async function checkDisabled(context, check) {
  for (const [label, params] of [['omitted', ''], ['zero', 'depth-blur:0px'], ['negative', 'depth-blur:-8px']]) {
    const page = await mount(context, params)
    const frame = await snapshot(page)
    check(`${label} blur leaves the sphere artwork unfiltered`,
      frame.slides.every(({ blur, slotFilter }) => blur === null && slotFilter === 'none'), JSON.stringify(frame))
    await page.close()
  }

  const page = await mount(context, 'depth-blur:9px spin:2s', 'reduce')
  const start = await snapshot(page)
  await page.waitForTimeout(220)
  const resting = await snapshot(page)
  check('reduced motion starts with an unblurred sphere at rest',
    !resting.spinning && resting.position === start.position &&
    resting.slides.every(({ z, blur }, i) => z === start.slides[i].z && blur === null), JSON.stringify(resting))
  await page.locator('#sphere').press('ArrowRight')
  const stepped = await snapshot(page)
  check('keyboard stepping still works in reduced motion',
    stepped.position !== resting.position && stepped.slides.every(({ blur }) => blur === null), JSON.stringify(stepped))
  await page.close()
}

export async function run({ browser }) {
  const { check, results } = createChecker()
  const context = await browser.newContext({ viewport: { width: 900, height: 800 } })
  try {
    await checkDragAndFit(context, check)
    await checkSpin(context, check)
    await checkDisabled(context, check)
  } finally {
    await context.close()
  }
  return results
}
