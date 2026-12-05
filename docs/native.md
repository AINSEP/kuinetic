# React Native

`kuinetic/native` is a separate entry in the same package. It shares the declaration grammar,
presets and motion math with the web library. Native draws with React Native views, Reanimated 4,
Gesture Handler and react-native-svg. It neither needs kuinetic CSS nor loads the web renderer.

The Expo fixture typechecks and bundles the installed tarball for iOS and Android. No behavior or
native compilation has been verified on a physical device. See the [Expo example and device checklist](../examples/native/README.md).

## Setup

The target baseline is Expo SDK 58 with the New Architecture enabled. The packed fixture uses
this tuple. Other combinations are not covered by this verification.

| Package | Fixture |
| --- | --- |
| `expo` | `58.1.1` |
| `react` | `19.3.0` |
| `react-native` | `0.88.1` |
| `react-native-reanimated` | `4.7.1` |
| `react-native-worklets` | `0.13.0` |
| `react-native-gesture-handler` | `~3.3.0` |
| `react-native-svg` | `15.16.0` |

Install a kuinetic build that contains `./native` and the native peers above in your app. They are
optional in the package manifest so a web-only app does not install them. Enable the
`react-native-worklets/plugin` Babel transform in the app (last in an explicit plugin list).
See the [fixture Babel config](../examples/native/babel.config.js).

```tsx
import { Kui, useKui } from 'kuinetic/native'
import { Button } from 'react-native'

function Demo() {
  const motion = useKui('fade-up 400ms, zoom-in 250ms at:with')

  return (
    <Kui>
      <Kui.Text motion={motion}>Controlled entrance</Kui.Text>
      <Button title="Replay" onPress={motion.restart} />
    </Kui>
  )
}

export default function App() {
  return <Kui.Provider><Demo /></Kui.Provider>
}
```

`Kui.Provider` supplies the gesture root and native context. Put controllers and hosts underneath
it. Pass `focused` from your screen navigation state when needed. App lifecycle and live OS
reduced-motion settings participate in playback. `locale` controls number formatting and
`reporter` receives diagnostics.

## Authoring and playback

| Declaration form | Example |
| --- | --- |
| String | `fx="fade-up 400ms on:enter, zoom-in 250ms at:with"` |
| Flat object | `fx={{ effect: 'fade-up', duration: 400, on: 'enter' }}` |
| Readonly array | `fx={[{ effect: 'fade-up', duration: 400 }, { effect: 'zoom-in', duration: 250, at: 'with' }]}` |

Both `fx` and `data-kui` take all three forms. Native gives `data-kui` precedence and warns in
development if both are set. **Open owner decision** — web `<Kui>` gives `fx` precedence.
The web behavior is unchanged. Set only one when sharing a declaration.

Keep effects, triggers and timing in the declaration. Use `parts` for named React content and
typed `inputs` for app state, sources and callbacks. Put a `cascade:65ms` declaration on a parent
`Kui` to stagger its keyed Kui children. Use `present` and `onExited` for controlled presence.

`useKui(fx)` starts idle and controls the whole declaration on the host that takes
`motion={controller}`. That declaration wins over any declaration props on the same host. Share a controller only
among hosts in the same playback scope. Attachments across different `pause-scope` or
`slow-mo` scopes stay unanimated and report a development diagnostic.
Use `play()`, `pause()`, `restart()`, `cancel()`, `reverse()` and `rate(multiplier)`.
`seek(0…1)` works for a finite run and is a diagnostic no-op on an unbounded run.
`onComplete(listener)` returns an unsubscribe.

## Support by surface

The [native catalog manifest](../src/native/catalog-status.ts) is the source of truth. Its 346
records distinguish **58 full**, **270 adapted** and **18 unsupported** effects. Full describes the
implemented software contract on the named surface, not device certification. Adapted effects
use the listed native surface or app inputs in place of browser behavior. Unsupported effects
report a reason in development and do not stop unrelated valid steps. The example's **Preset
catalog** filters the same manifest and opens the selected declaration in its family.

| Surface | What the native implementation expects or changes |
| --- | --- |
| `Kui` and `Kui.Pressable` | No DOM selector targets, CSS variables or arbitrary CSS expressions. Native `on:press`, `on:release` and `on:tap` are not web trigger aliases. A Pressable style callback stays unanimated when a renderer needs style output. Hover and pointer input depend on the device. Cursor invert uses a solid-dot fallback on Android. |
| `Kui.Text` and numbers | Text effects belong on text hosts. Splits and measured lines use native layout, SVG typography needs SVG artwork, and font-axis effects need an app-supplied variable font. Shaping, baselines and adaptive sizes can differ from the browser. |
| `Kui.ScrollView` and `Kui.FlatList` | Entry visibility intersects the screen and nearest library scroll viewport. Use stable row keys and a consistent row-level viewability threshold. Use the owning scroll host for timelines, pinning, snapping and scrub. For tracked iOS insets use explicit `contentInset` and set `contentInsetAdjustmentBehavior="never"`. |
| Layout, forms and navigation | Supply keyed or measured React content and controlled values, not DOM queries. The app owns form controls, submission, route changes, keyboard policy and focus handoff. Page swaps use explicitly paired live content. |
| `Kui.Carousel` and spatial effects | Use keyed data, `renderItem` and optional `paused` for a managed deck. Spatial effects use individually projected planes, not a scene-wide depth buffer or CSS `preserve-3d`. Android ring and related spatial deck variants use a flat fade, and cube faces switch without projection. |
| SVG, paths, meters and ambient paint | Supply geometry and React SVG content where required. Masks and filters apply to supported SVG image/artwork inputs, not arbitrary native subtrees. Glass can use an explicit `parts.blur` layer, not browser backdrop filtering. |
| Media, widgets and video | Supply the app's images, frames, player surfaces and overlay content. No browser embeds. Select native rendering and fallback surfaces in the app. The app owns player lifecycle integration and permissions. |
| Scenes, audio and simulation | Use keyed native layers and app-supplied input. Particle and fluid effects use bounded SVG drawing, not WebGL. `youtube`, `model-3d` and the 16 shader effects are unsupported. |

## Runtime adapters

- **Video.** Supply a `KuiVideoClip` through `inputs.video` (or keyed `inputs.videos` for a hero
  carousel). Its factory returns a `KuiVideoPlayer` for playback, seek, mute, status and release.
  Its render callback supplies the player view. `video-scrub` can take a seek-only `KuiPlayer`
  through `inputs.player`. See the [Expo video adapter](../examples/native/adapters/video.tsx).
- **Audio.** Supply a `KuiAudioSource` through `inputs.audio`. Subscribe to PCM or spectrum
  frames with a sample rate and return a cleanup function. Inside the declaration's scope,
  `useKuiAudioBands()` exposes `bass`, `mid`, `treble` and `level`. `audio-mic` accepts the
  same app-supplied stream. The library does not capture a mic or request permission. Missing
  or failed input produces silence with a development diagnostic. See the [Expo playback adapter](../examples/native/adapters/audio.tsx).
- **Host actions.** Supply application callbacks in typed `inputs` for copy, refresh, form
  submission, open/close, scroll selection or page commit. Keep keyed labels, stages, frames
  and sections in `parts` where the effect expects them. See the [family examples](../examples/native/screens).
