import { afterEach, expect, it, vi } from 'vitest'
// @ts-expect-error The browser suite is plain JavaScript outside the TS project.
import { lineHostReady } from './browser/page-resize-lines.test.mjs'

afterEach(() => { vi.unstubAllGlobals() })

it('rechecks a missed landing and still requires the selected heading to split', () => {
  let top = 1800
  const host = {
    getBoundingClientRect: () => ({ top, bottom: top + 60 }),
    scrollIntoView: vi.fn(),
    querySelector: vi.fn().mockReturnValue(null),
  }
  vi.stubGlobal('window', { innerHeight: 900, __lineHosts: [host] })

  expect(lineHostReady(0)).toBe(false)
  expect(lineHostReady(0)).toBe(false)
  expect(host.scrollIntoView).toHaveBeenCalledTimes(2)
  top = 420
  expect(lineHostReady(0)).toBe(false)
  expect(host.querySelector).toHaveBeenCalledWith(':scope > .kui-split-decorative .kui-split-line')
  host.querySelector.mockReturnValue({})
  expect(lineHostReady(0)).toBe(true)
  expect(host.scrollIntoView).toHaveBeenCalledTimes(2)

  top = -120
  expect(lineHostReady(0)).toBe(false)
  expect(host.scrollIntoView).toHaveBeenCalledTimes(3)
})
