import * as entry from '../../src/native/index'

describe('kuinetic/native source entry', () => {
  it('imports under jest-expo without a DOM and exports Kui with its statics and hooks', () => {
    expect(typeof (globalThis as { document?: unknown }).document).toBe('undefined')
    expect(Object.keys(entry).filter((key) => key !== 'default')).toEqual(['Kui', 'useKui', 'useKuiAudioBands'])
    expect(entry.Kui.displayName).toBe('Kui')
    expect(entry.Kui.Text.displayName).toBe('Kui.Text')
    expect(entry.Kui.Pressable.displayName).toBe('Kui.Pressable')
    expect(typeof entry.Kui.Provider).toBe('function')
    expect(typeof entry.useKui).toBe('function')
    expect(typeof entry.useKuiAudioBands).toBe('function')
  })
})
