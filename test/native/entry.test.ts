import * as entry from '../../src/native/index'

describe('kuinetic/native source entry', () => {
  it('imports under jest-expo without a DOM', () => {
    expect(typeof (globalThis as { document?: unknown }).document).toBe('undefined')
    // Type-only today (`export type`): the runtime module has no value exports yet (babel's
    // interop adds only `default`). When `Kui`/`useKui` land this fails on purpose and is
    // replaced by their tests.
    expect(Object.keys(entry).filter((key) => key !== 'default')).toEqual([])
  })
})
