# kUInetic Native example

This Expo SDK 58 New Architecture app exercises the public `kuinetic/native` package entry.
The landing screen lists the families. **Find a preset in the catalog** searches the actual
support manifest by effect name and opens the selected declaration in its family.
Use that family's controls to replay or interact with the sample. Unsupported rows show the reason and
do not open a demo. See the [native guide](../../docs/native.md).

## Run the packed example

From the repository root in the cloud or another authorized build environment, run:

```sh
KUI_KEEP_TMP=1 npm run verify:native
```

This builds and installs the tarball in an isolated copy of this app, checks TypeScript and
exports the iOS and Android Metro bundles. It also checks the ordinary web import in a separate
install without React Native peers. The printed temp directory contains `app/` with the installed
tarball. From that app directory on a machine with the native toolchains, use
`npm run ios -- --device` or `npm run android -- --device` for a development build.
Allow the app to finish native compilation before starting the checks below.

Most screens use synthetic geometry, frames and fake media inputs. Use the Media decks URL
field with a direct video source you can test, and the Audio example's generated playback tone
for the Expo sampling path. There are no bundled binary media or font samples and no microphone
demo.

## Device checklist

**All items are pending.** Run on physical iOS and Android devices with the SDK 58 tuple.
Record the commit, OS/device, preset, expected and observed behavior. Jest and Metro are software
checks and do not satisfy this checklist.

| Start in | Verify on both platforms |
| --- | --- |
| Preset catalog, Basics, Tween, Layout | Install and launch the packed build. Search for `scene` and open Scenes. Search for `shaders` and check the reason with no launch action. Switch families while a demo is active. Check declaration shapes, controller seek/reverse, composition, keyed cascade and Fabric measurement during reorder/resize. |
| Visibility, Lists, Scroll, Gestures | Check activation and cadence as rows enter, leave and recycle. Exercise nearest-scroller clipping, insets and RTL snapping. Drag in a nested scroll host, cancel, re-grab and check release and translated hit targets using real RNGH. |
| Carousel, Spatial | Swipe, reorder and rotate the device. Check mixed-width seams, projected paint and hit order on iOS, Android's flat fallbacks, and which slide or face takes focus and taps. |
| Text, Numbers, Forms, Navigation, Pages, Feedback | Use large type and bidirectional text, an app-supplied variable font, VoiceOver/TalkBack and a hardware keyboard where available. Check shaping, focus handoff and return, announcements, submission, Back, copy and refresh. |
| SVG, Path, Meters, Media, Ambient, Interaction, Widgets | Inspect path/guide alignment, masks and filter repaint, layout after rotation, press origins, clipping and live image flights. Check the comparison divider versus parent scroll, keyboard dismissal and modal focus with screen readers. |
| Media decks, Showcase controls, Audio, Scenes, Simulation | Use a real video source and playback samples. Check seek/mute, surface stacking, interruption and resume, touch response and audio-to-scene latency. Profile frame time and battery/thermal cost during sustained playback. Check idle teardown on exit or backgrounding. |
| Across families | Toggle OS reduced motion live and switch focus or background the app. Verify holds and resume without catch-up, the intended settled pose, no orphaned frame work and usable controls. |

Use the [progress ledger](../../docs/plans/native-progress.md#device-verification-pending) for
the original plan rows 1–10 and the per-batch and review regression scenarios.
