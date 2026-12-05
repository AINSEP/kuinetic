import type { ComponentType } from 'react'
import { Button, Text, TextInput } from 'react-native'
import { act, create } from 'react-test-renderer'
import type { ReactTestRenderer } from 'react-test-renderer'
import * as worklets from 'react-native-worklets'
import { Kui, nativeCatalog } from '../../src/native/index'
import type { EffectName, Fx, KuiController } from '../../src/native/index'
import { normalizeFx } from '../../src/shared/fx'

// The Jest job precedes the package build. The Expo fixture separately checks the real subpath.
jest.mock('kuinetic/native', () => jest.requireActual('../../src/native/index'), { virtual: true })
jest.mock('expo-video', () => ({}), { virtual: true })
jest.mock('expo-audio', () => ({}), { virtual: true })
const { default: Catalog } = jest.requireActual('../../examples/native/screens/Catalog')

jest.mock('react-native-reanimated', () => {
  const { useRef } = jest.requireActual('react')
  return { ...jest.requireActual('react-native-reanimated'), __esModule: true,
    useFrameCallback: () => useRef({ setActive() {} }).current }
})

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
    expect(openExample).toHaveBeenCalledWith('MediaDecks', 'video-hero')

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

it('passes the selected rotate-in-left preset to Basics and paints its distinct pose in the example', () => {
  const ui = jest.spyOn(worklets, 'scheduleOnUI').mockImplementation((fn: (...args: unknown[]) => void, ...args: unknown[]) => fn(...args))
  const { default: Basics } = jest.requireActual('../../examples/native/screens/Basics')
  const openExample = jest.fn()
  let picker!: ReactTestRenderer
  let preview!: ReactTestRenderer
  act(() => { picker = create(<Catalog openExample={openExample} exampleTitle={() => 'Basics'} />) })
  try {
    act(() => picker.root.findByType(TextInput).props.onChangeText('rotate-in-left'))
    const button = picker.root.findAllByType(Button).find(({ props }) => props.accessibilityLabel === 'Open the rotate-in-left family example')!
    act(() => button.props.onPress())
    expect(openExample.mock.calls).toEqual([['Basics', 'rotate-in-left']])
    act(() => { preview = create(<Basics preset="rotate-in-left" />) })
    act(() => preview.root.findAllByType(Button).find(({ props }) => props.title === 'Seek selected preset to 50%')!.props.onPress())
    const pose = preview.root.findAll(({ props }) => props.testID === 'selected-preset' && props.jestAnimatedStyle)[0]!.props.jestAnimatedStyle.value
    expect(pose.transform).toContainEqual({ rotate: '-22.5deg' })
  } finally {
    act(() => { preview?.unmount(); picker.unmount() })
    ui.mockRestore()
  }
})


const byFamily = new Map<string, EffectName[]>()
for (const entry of nativeCatalog) {
  if (entry.status !== 'unsupported') byFamily.set(entry.example, [...(byFamily.get(entry.example) ?? []), entry.name])
}
const hosts = new Set([Kui, Kui.Text, Kui.Pressable, Kui.ScrollView, Kui.FlatList, Kui.Carousel])

function usesPreset(tree: ReactTestRenderer, preset: EffectName) {
  return tree.root.findAll(({ type, props }) => {
    if (!hosts.has(type as typeof Kui)) return false
    const motion = props.motion as KuiController | undefined
    const fx = (props['data-kui'] ?? props.fx) as Fx | undefined
    const declaration = motion?.declaration?.parsed ?? (fx === undefined ? undefined : normalizeFx(fx))
    return declaration?.specs.some(({ name }) => name === preset) ?? false
  }).length > 0
}

it.each([...byFamily])('opens a mounted preset declaration for every supported name in %s', (family, entries) => {
  const { default: Screen } = jest.requireActual<{ default: ComponentType<{ preset: EffectName }> }>(`../../examples/native/screens/${family}`)
  const missing: string[] = []
  for (const name of entries) {
    let tree!: ReactTestRenderer
    const warn = jest.fn()
    try {
      act(() => { tree = create(<Kui.Provider reporter={{ warn }}><Screen preset={name} /></Kui.Provider>) })
      if (!usesPreset(tree, name)) missing.push(name)
      missing.push(...warn.mock.calls.flat().filter((message: string) => message.startsWith(`"${name}":`)))
    } finally {
      act(() => tree?.unmount())
    }
  }
  expect(missing).toEqual([])
})
