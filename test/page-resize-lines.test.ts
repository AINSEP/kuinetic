import { afterEach, expect, it, vi } from 'vitest'
// @ts-expect-error The browser suite is plain JavaScript outside the TS project.
import { lineHostActivated, lineHostReady, lineHostSnapshot } from './browser/page-resize-lines.test.mjs'

afterEach(() => { vi.unstubAllGlobals() })

it('reports the timed-out host state and lines even outside the expected wrapper', () => {
  const rect = { top: 420, bottom: 480 }
  const host = {
    isConnected: false,
    getAttribute: vi.fn().mockReturnValue('finished'),
    getBoundingClientRect: () => ({ toJSON: () => rect }),
    querySelectorAll: vi.fn().mockReturnValue([{}]),
    outerHTML: '<h2>' + 'x'.repeat(500) + '</h2>',
  }
  vi.stubGlobal('window', { innerWidth: 1440, innerHeight: 900, __lineHosts: [null, host] })

  expect(lineHostSnapshot(1)).toEqual({
    connected: false,
    state: 'finished',
    rect,
    viewport: [1440, 900],
    lines: 1,
    html: host.outerHTML.slice(0, 400),
  })
  expect(host.getAttribute).toHaveBeenCalledWith('data-kui-state')
  expect(host.querySelectorAll).toHaveBeenCalledWith('.kui-split-line')
})

it('rechecks a missed landing and still requires the selected heading to split', () => {
  let top = 1800
  const host = {
    getBoundingClientRect: () => ({ top, bottom: top + 60 }),
    scrollIntoView: vi.fn(),
    getAttribute: vi.fn().mockReturnValue('ready'),
    querySelector: vi.fn().mockReturnValue(null),
  }
  vi.stubGlobal('window', { innerHeight: 900, __lineHosts: [host] })

  expect(lineHostActivated(0)).toBe(false)
  expect(lineHostActivated(0)).toBe(false)
  expect(host.scrollIntoView).toHaveBeenCalledTimes(2)
  top = 420
  expect(lineHostActivated(0)).toBe(false)
  expect(host.getAttribute).toHaveBeenCalledWith('data-kui-state')
  host.getAttribute.mockReturnValue('running')
  expect(lineHostActivated(0)).toBe(true)
  host.getAttribute.mockReturnValue('finished')
  expect(lineHostActivated(0)).toBe(true)
  expect(lineHostReady(0)).toBe(false)
  expect(host.querySelector).toHaveBeenCalledWith(':scope > .kui-split-decorative .kui-split-line')
  host.querySelector.mockReturnValue({})
  expect(lineHostReady(0)).toBe(true)
  expect(host.scrollIntoView).toHaveBeenCalledTimes(2)

  top = -120
  expect(lineHostActivated(0)).toBe(false)
  expect(host.scrollIntoView).toHaveBeenCalledTimes(3)
})
