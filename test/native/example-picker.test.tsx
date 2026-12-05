import { Button, Text, TextInput } from 'react-native'
import { act, create } from 'react-test-renderer'
import type { ReactTestRenderer } from 'react-test-renderer'

// The Jest job precedes the package build. The Expo fixture separately checks the real subpath.
jest.mock('kuinetic/native', () => jest.requireActual('../../src/native/index'), { virtual: true })
const { default: Catalog } = jest.requireActual('../../examples/native/screens/Catalog')

it('opens the family for a supported preset, explains a cut preset, and handles an empty search', () => {
  const openExample = jest.fn()
  const exampleTitle = jest.fn(() => 'Media decks')
  let tree!: ReactTestRenderer
  act(() => { tree = create(<Catalog openExample={openExample} exampleTitle={exampleTitle} />) })
  const search = (query: string) => act(() => tree.root.findByType(TextInput).props.onChangeText(query))
  const launchers = () => tree.root.findAllByType(Button).filter(({ props }) => props.accessibilityLabel)
  const labels = () => tree.root.findAllByType(Text).filter(({ props }) => props.selectable)
    .map(({ props }) => props.children.join(''))

  try {
    search('  VIDEO-HERO  ')
    expect(labels()).toContain('video-hero · adapted')
    const launch = launchers().find(({ props }) => props.accessibilityLabel === 'Open the video-hero family example')
    expect(launch?.props.title).toBe('Open Media decks')
    act(() => launch!.props.onPress())
    expect(exampleTitle).toHaveBeenCalledWith('MediaDecks')
    expect(openExample).toHaveBeenCalledTimes(1)
    expect(openExample).toHaveBeenCalledWith('MediaDecks')

    search('youtube')
    expect(labels()).toEqual(['youtube · unsupported · inline YouTube embeds require a web player'])
    expect(launchers()).toHaveLength(0)

    search('not-an-effect')
    expect(tree.root.findAllByType(Text).some(({ props }) => props.children === 'No matching presets.')).toBe(true)
    expect(launchers()).toHaveLength(0)
  } finally {
    act(() => tree.unmount())
  }
})
