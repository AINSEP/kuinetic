// @vitest-environment jsdom
import { expect, it, vi } from 'vitest'
import { build, el } from './support/js-effect-harness.js'

const fixture = `<div data-kui="youtube id:IwCxNOOB_qE title:'Scroll demo'"><span>Authored</span></div>`

it('builds a lazy labelled facade without an iframe', () => {
  const animator = build(fixture).start()
  const host = el()
  const poster = host.querySelector('img')!
  const play = host.querySelector('button')!
  expect(poster.src).toBe('https://img.youtube.com/vi/IwCxNOOB_qE/maxresdefault.jpg')
  expect(poster.loading).toBe('lazy')
  expect(poster.alt).toBe('Scroll demo')
  expect(play.type).toBe('button')
  expect(play.getAttribute('aria-label')).toBe('Play: Scroll demo')
  host.click()
  expect(host.querySelector('iframe')).toBeNull()
  animator.destroy()
})

it('labels an untitled facade and player with the default video name', () => {
  const animator = build(fixture.replace(" title:'Scroll demo'", '')).start()
  try {
    const host = el()
    expect(host.querySelector('img')!.alt).toBe('YouTube video')
    const play = host.querySelector('button')!
    expect(play.getAttribute('aria-label')).toBe('Play: YouTube video')
    play.click()
    expect(host.querySelector('iframe')!.title).toBe('YouTube video')
  } finally {
    animator.destroy()
  }
})

it.each([false, true])('restores the previous hook unless another owner replaced it (%s)', (replaced) => {
  const animator = build(fixture)
  const host = el() as HTMLElement & { __restore?: () => void }
  const original = vi.fn()
  const replacement = vi.fn()
  host.__restore = original
  try {
    animator.start()
    expect(host.__restore).not.toBe(original)
    host.querySelector('button')!.click()
    if (replaced) host.__restore = replacement
    animator.reset(host)
    expect(host.querySelector('img, button, iframe')).toBeNull()
    expect(host.__restore).toBe(replaced ? replacement : original)
    expect(original).not.toHaveBeenCalled()
    expect(replacement).not.toHaveBeenCalled()
  } finally {
    animator.destroy()
  }
})

it('loads one titled autoplay iframe and restores a replayable facade', () => {
  const animator = build(fixture).start()
  const host = el() as HTMLElement & { __restore: () => void }
  const poster = host.querySelector('img')!
  const play = host.querySelector('button')!
  play.click()
  play.click()
  expect(host.querySelectorAll('iframe')).toHaveLength(1)
  const player = host.querySelector('iframe')!
  expect(player.src).toBe('https://www.youtube.com/embed/IwCxNOOB_qE?autoplay=1')
  expect(player.title).toBe('Scroll demo')
  expect(player.allow).toBe('accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture')
  expect(player.allowFullscreen).toBe(true)
  expect(host.querySelector('img, button')).toBeNull()
  host.__restore()
  host.__restore()
  expect(host.querySelector('iframe')).toBeNull()
  expect(host.querySelector('img')).toBe(poster)
  expect(host.querySelector('button')).toBe(play)
  play.click()
  expect(host.querySelector('iframe')).not.toBeNull()
  expect(host.querySelector('iframe')).not.toBe(player)
  animator.destroy()
})

it('hidden YouTube restores its poster', () => {
  const animator = build(`<div data-kui="flip-card">
    <div class="kui-face-front">${fixture}<iframe class="kui-youtube-player"></iframe></div>
    <div class="kui-face-back">${fixture}</div>
  </div>`).start()
  try {
    const card = el()
    const front = card.querySelector('.kui-face-front')!
    const back = card.querySelector('.kui-face-back')!
    const unrelated = front.querySelector('iframe')!
    const button = card.querySelector<HTMLButtonElement>('.kui-flip-control')!
    const frontPlay = front.querySelector('button')!
    const backPlay = back.querySelector('button')!
    const frontPoster = front.querySelector('img')!
    const backPoster = back.querySelector('img')!

    backPlay.click()
    expect(back.querySelector('iframe')).toBeNull()
    frontPlay.click()
    expect(front.querySelectorAll('iframe')).toHaveLength(2)
    button.click()
    expect(front.querySelector('img')).toBe(frontPoster)
    expect(front.querySelector('button')).toBe(frontPlay)
    expect([...front.querySelectorAll('iframe')]).toEqual([unrelated])

    backPlay.click()
    expect(back.querySelector('iframe')).not.toBeNull()
    animator.reset(card)
    animator.process(card)
    expect(card.querySelector('.kui-flip-control')!.getAttribute('aria-pressed')).toBe('false')
    expect(back.hasAttribute('inert')).toBe(true)
    expect(back.querySelector('iframe')).toBeNull()
    expect(back.querySelector('img')).toBe(backPoster)
  } finally {
    animator.destroy()
  }
})

it('rejects a missing or invalid ID without generating media', () => {
  for (const id of ['', ' id:short', " id:'x/../embed'"]) {
    const animator = build(`<div data-kui="youtube${id}"><span>Authored</span></div>`).start()
    expect(el().querySelector('img, button, iframe')).toBeNull()
    expect(el()).not.toHaveProperty('__restore')
    expect(el().textContent).toBe('Authored')
    animator.destroy()
  }
})

it('removes playback and owned nodes on reset and destroy without touching authored children', () => {
  const animator = build(fixture).start()
  const host = el()
  const authored = host.firstElementChild
  const play = host.querySelector('button')!
  play.click()
  animator.reset(host)
  expect([...host.children]).toEqual([authored])
  expect(host).not.toHaveProperty('__restore')
  animator.process(host)
  play.click()
  expect(host.querySelector('iframe')).toBeNull()
  host.querySelector('button')!.click()
  expect(host.querySelector('iframe')).not.toBeNull()
  animator.destroy()
  expect([...host.children]).toEqual([authored])
  expect(host).not.toHaveProperty('__restore')
})
