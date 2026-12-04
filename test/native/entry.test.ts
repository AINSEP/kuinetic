import * as entry from '../../src/native/index'

describe('kuinetic/native source entry', () => {
  it('imports under jest-expo without a DOM and exports Kui with its statics', () => {
    expect(typeof (globalThis as { document?: unknown }).document).toBe('undefined')
    expect(Object.keys(entry).filter((key) => key !== 'default')).toEqual(['Kui'])
    expect(entry.Kui.displayName).toBe('Kui')
    expect(entry.Kui.Text.displayName).toBe('Kui.Text')
    expect(typeof entry.Kui.Provider).toBe('function')
  })
})
