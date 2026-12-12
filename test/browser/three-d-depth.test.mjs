import { fileURLToPath } from 'node:url'
import { createChecker, createFrameRecorder, perspectiveOf } from '../../scripts/browser-harness.mjs'

/**
 * Confirms every effect that claims a `perspective` parameter actually renders with depth, not
 * just that its CSS is structurally capable of it.
 *
 * `test/three-d-perspective.test.ts` and `test/entrance-flip-perspective.test.ts` (added by
 * `bccf4de`/`7dffd00`) both say the same thing in their own doc comments: they prove the keyframe
 * combines `perspective(...)` with a rotate function in the right order, and cannot prove the
 * render looks foreshortened, because jsdom does not lay out 3D transforms at all. That gap is
 * exactly what let `card-flip-x/-y`, `cube-rotate`, `book-page-turn`, `fold-panel`, and all four
 * `flip-in/-out-x/-y` ship rendering completely flat — every unit test green, because "the CSS
 * text is structurally correct" and "the compositor actually projects it in 3D" are different
 * claims, and only a real browser can check the second one.
 *
 * `perspectiveOf` (`scripts/browser-harness.mjs`) is the shared answer to that — written first for
 * `click-toggle.test.mjs`'s `card-flip-y`-by-click check, generalised here to every other effect
 * that makes the same claim. Lifted rather than reimplemented: two independent copies of "parse
 * `matrix3d`, read index 11" is exactly the kind of drift that lets one of them go stale.
 *
 * The effect list is derived from the registry (`primitive.parameters.perspective !== undefined`),
 * the same discipline `effect-sweep.test.mjs` uses to derive its own property list from
 * `getKeyframes()` instead of a hand-written one — a hand-kept list is exactly what let six
 * effects get wrongly called dead there. Flip presets carry perspective in their own transform.
 * Tweens project through their parent, so the probe measures projected width during Z motion.
 * `EXCLUDED` accounts for effects that this CSS animation probe cannot drive.
 */
export const name = 'three-d-depth'

const FIXTURE_URL = `file://${fileURLToPath(new URL('./fixtures/three-d-depth.html', import.meta.url))}`

/**
 * Perspective-claiming presets this suite deliberately does not check, and why. Named explicitly
 * rather than filtered out silently — same discipline as `effect-sweep.test.mjs`'s `UNSAMPLEABLE`
 * doc comment, because a canary set that quietly shrinks reads as "depth is covered" when it covers
 * fewer pathways than it looks like. A check below asserts every non-`css-keyframes` perspective
 * primitive the registry reports is one of these — so a *new* one showing up in the future
 * fails loudly here instead of silently getting neither this suite's coverage nor a comment.
 */
const EXCLUDED = new Map([
  [
    'flip-card',
    'its primitive (card-toggle) is not attribute-triggered — prepare() is inertInstance(), and ' +
      'the whole effect is a CSS transition keyed off a real click toggling aria-pressed via ' +
      ':has(). This suite\'s "write the attribute, pause the animation, read the matrix" shape has ' +
      'nothing to pause here. Already covered end-to-end, by a real click, in ' +
      'click-toggle.test.mjs — which is also where perspectiveOf() was first written.',
  ],
  [
    'tilt-3d',
    'pointerPrimitive, renderer: "javascript" — driven continuously by real pointer movement ' +
      '(prepareTilt3d), never a WAAPI Animation, so there is nothing for getAnimations() to find ' +
      'or pause. This is a real, currently-uncovered gap, not a deliberate equivalent-coverage ' +
      'exclusion like card-toggle above: nothing anywhere asserts tilt-3d itself renders with ' +
      'depth. Left for a pointer-driven suite in the shape of gesture-sweep.test.mjs, not this one.',
  ],
  [
    'carousel-loop',
    'primitive spatial-row, renderer: "javascript" — with shape:line it lays slots along a 3D line ' +
      'with JS-written transforms, and the perspective is a --kui-perspective property on the row host ' +
      'that the slots project through, not a perspective() term in a transform on an element this ' +
      'suite can install-pause-read (there is no WAAPI Animation to find). Same uncovered-render gap ' +
      'as the spatial-ring carousels below; needs a dedicated fixture comparing near and far slot sizes.',
  ],
  ...['carousel-3d', 'carousel-3d-high', 'carousel-3d-low', 'carousel-3d-inside', 'carousel-orbit'].map((effect) => [
    effect,
    'primitive spatial-ring, renderer: "javascript" — the ring lays its slots out with JS-written ' +
      'transforms and the perspective is a --kui-perspective property on the ring host that the slots ' +
      'project through, not a perspective() term in a transform on an element this suite can ' +
      'install-pause-read (there is no WAAPI Animation to find). Unit tests cover the geometry ' +
      '(carousel-3d*.test.ts) but, like tilt-3d, this is a real, currently-uncovered gap for the ' +
      'render itself: nothing in a browser asserts the ring is foreshortened. Needs a dedicated ' +
      'ring fixture that compares front and back slot projected sizes, not this suite.',
  ]),
])

/** How long the mid-rotation sample and the "human can see it" sample wait for, respectively. */
const ASSERTION_FRACTION = 0.25
const VISIBLE_FRACTION = 0.45
const TWEEN_DEPTH = 140
const TWEEN_PERSPECTIVE = 700

/**
 * Same "fresh element, attribute before insertion, poll for animations" shape as
 * effect-sweep.test.mjs. Pauses at `fraction` of the animation's own duration and returns the
 * resolved `transform` or projected width. The animation stays paused at that frame for the
 * caller's screenshot. `stage.replaceChildren(el)` on the next call detaches the old probe.
 */
async function installAndSample(page, effect, fraction, usesParentPerspective) {
  // Generic tweens require a property to animate. Linear Z motion gives a known projected width.
  const declaration = usesParentPerspective
    ? `${effect} 400ms linear z:${TWEEN_DEPTH}px perspective:${TWEEN_PERSPECTIVE}px`
    : `${effect} 400ms`
  return page.evaluate(
    async ({ effect, declaration, fraction, usesParentPerspective }) => {
      const stage = document.getElementById('stage')
      const el = document.createElement('div')
      el.id = 'probe'
      el.textContent = effect
      el.setAttribute('data-kui', declaration)
      stage.replaceChildren(el)

      const deadline = 500
      let animations = []
      for (let waited = 0; waited <= deadline; waited += 40) {
        animations = el.getAnimations()
        if (animations.length > 0 && animations.every((a) => a.playState !== 'paused')) break
        await new Promise((resolve) => setTimeout(resolve, 40))
      }
      if (animations.length === 0) return { installed: false }

      const duration = Math.max(...animations.map((a) => a.effect.getComputedTiming().duration || 0)) || 400
      for (const animation of animations) {
        animation.pause()
        animation.currentTime = duration * fraction
      }
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))

      if (usesParentPerspective) {
        return {
          installed: true,
          perspective: getComputedStyle(stage).perspective,
          layoutWidth: el.offsetWidth,
          projectedWidth: el.getBoundingClientRect().width,
        }
      }
      return { installed: true, resolved: getComputedStyle(el).transform }
    },
    { effect, declaration, fraction, usesParentPerspective },
  )
}

/**
 * A raw, library-free element the harness drives directly, proving `perspectiveOf` itself before
 * trusting it against the library. If this ever reported the "bad" shape as carrying depth, or the
 * "good" shape as flat, the checks below would be measuring nothing.
 */
async function checkControlCases(page, check) {
  const bad = await page.evaluate(() => {
    const el = document.getElementById('control')
    el.style.transform = 'rotateY(45deg)' // the exact shape of the shipped bug: rotation, no perspective()
    return getComputedStyle(el).transform
  })
  check(
    'control: a bare rotateY() with no perspective() resolves to a zero perspective term',
    perspectiveOf(bad) === 0,
    `transform=${bad}`,
  )

  const good = await page.evaluate(() => {
    const el = document.getElementById('control')
    el.style.transform = 'perspective(1200px) rotateY(45deg)'
    return getComputedStyle(el).transform
  })
  check(
    'control: perspective(1200px) rotateY(45deg) resolves to a non-zero perspective term',
    perspectiveOf(good) > 0,
    `implied perspective=${perspectiveOf(good).toFixed(0)}px from ${good}`,
  )
}

export async function run({ browser, ARTIFACT_DIR }) {
  const { check, results } = createChecker()
  const snap = createFrameRecorder(`${ARTIFACT_DIR}/frames/${name}`)

  const context = await browser.newContext({ viewport: { width: 900, height: 700 } })
  const page = await context.newPage()
  await page.goto(FIXTURE_URL)
  await page.waitForFunction(() => window.__kui !== undefined)

  await checkControlCases(page, check)

  // Discover every preset whose primitive declares a `perspective` parameter.
  const catalog = await page.evaluate(() => {
    const registry = window.__registry
    return registry
      .names()
      .map((effect) => ({ effect, ...registry.resolve(effect) }))
      .filter((entry) => entry.primitive?.parameters?.perspective !== undefined)
      .map((entry) => ({ effect: entry.effect, renderer: entry.primitive.renderer }))
  })
  check('the fixture sees at least one perspective-claiming effect to check', catalog.length > 0, `${catalog.length} found`)

  const cssKeyframeEffects = catalog.filter((e) => e.renderer === 'css-keyframes').map((e) => e.effect)
  const other = catalog.filter((e) => e.renderer !== 'css-keyframes').map((e) => e.effect)
  const unaccounted = other.filter((effect) => !EXCLUDED.has(effect))
  check(
    'every non-css-keyframes perspective-claiming effect is a named, reasoned exclusion, not a silent gap',
    unaccounted.length === 0,
    unaccounted.length === 0
      ? `${other.length} excluded (${other.join(', ')}), all accounted for in EXCLUDED`
      : `unaccounted for: ${unaccounted.join(', ')} — add to EXCLUDED with a reason, or cover them`,
  )

  for (const effect of cssKeyframeEffects) {
    const usesParentPerspective = effect === 'tween' || effect === 'tween-from'
    const sample = await installAndSample(page, effect, ASSERTION_FRACTION, usesParentPerspective)
    check(`${effect} installs an animation on its own element`, sample.installed === true, JSON.stringify(sample))
    if (!sample.installed) continue

    // Record the frame at the same point the assertion reads.
    await snap(page, `${effect}-at-25pct`)

    if (usesParentPerspective) {
      // Parent perspective projects the element after its own transform, so measure its bounds.
      const depthFraction = effect === 'tween-from' ? 1 - ASSERTION_FRACTION : ASSERTION_FRACTION
      const depth = TWEEN_DEPTH * depthFraction
      const expectedWidth = sample.layoutWidth * TWEEN_PERSPECTIVE / (TWEEN_PERSPECTIVE - depth)
      check(
        `${effect} projects its Z motion through the parent's perspective`,
        sample.perspective === `${TWEEN_PERSPECTIVE}px` && Math.abs(sample.projectedWidth - expectedWidth) < 1,
        `parent perspective=${sample.perspective}, projected width=${sample.projectedWidth.toFixed(2)}px, expected=${expectedWidth.toFixed(2)}px`,
      )
    } else {
      check(
        `${effect} carries a real, non-zero perspective term mid-rotation (not just a bare rotate())`,
        perspectiveOf(sample.resolved) > 0,
        `implied perspective=${perspectiveOf(sample.resolved).toFixed(0)}px from ${sample.resolved}`,
      )
    }

    // Take a second frame later in the animation to make the depth easier to see.
    const dramatic = await installAndSample(page, effect, VISIBLE_FRACTION, usesParentPerspective)
    if (dramatic.installed) await snap(page, `${effect}-at-45pct-visibly-foreshortened`)
  }

  const rest = await page.evaluate(() => {
    const stage = document.getElementById('stage')
    stage.classList.add('kui-book-spread')
    const sample = (declaration, children = '') => {
      const el = document.createElement('div')
      el.style.cssText = 'width: 80%; height: 100px'
      el.innerHTML = children
      el.setAttribute('data-kui', declaration)
      stage.replaceChildren(el)
      window.__kui.process(el)
      const animation = el.getAnimations()[0]
      animation.pause()
      animation.currentTime = 0
      const container = stage.getBoundingClientRect()
      const left = el.getBoundingClientRect().left - container.left
      animation.currentTime = animation.effect.getComputedTiming().endTime
      const facing = new DOMMatrix(getComputedStyle(el).transform).m11
      return { left, middle: container.width / 2, facing }
    }
    return {
      single: sample('cube-rotate on:load'),
      cube: sample('cube-rotate parts:cube on:load', '<i></i>'.repeat(6)),
      book: sample('book-page-turn on:load'),
      returnPage: sample('book-page-turn on:load repeat:2 yoyo:true'),
    }
  })
  check('a stand-alone cube rotate settles facing front', rest.single.facing > 0.999, JSON.stringify(rest.single))
  check('a six-face cube still turns a quarter revolution', Math.abs(rest.cube.facing) < 0.001, JSON.stringify(rest.cube))
  check('the book spine is centered and holds its authored turn',
    Math.abs(rest.book.left - rest.book.middle) < 1 && rest.book.facing < 0, JSON.stringify(rest.book))
  check('a page turn followed by its yoyo settles facing front', rest.returnPage.facing > 0.999, JSON.stringify(rest.returnPage))

  await context.close()
  return results
}
