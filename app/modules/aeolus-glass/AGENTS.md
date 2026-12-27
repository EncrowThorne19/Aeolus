# Glass for Android

A local Expo module in Kotlin. It draws glass over a live React Native
subtree and follows a finger over a row of tabs, both without JavaScript in
between. `src/ui/Glass.android.tsx` is its only caller. It knows no state of
Aeolus, no label and no screen.

| File | Owns |
| --- | --- |
| `GlassModule.kt` | The three views and their properties |
| `GlassSourceView.kt` | The content below. Records its drawing for the glass |
| `Backdrop.kt` | Which source a glass has and where it lies, looked up before each frame |
| `GlassView.kt` | One pane, and how it gives way to a finger |
| `GlassTabsView.kt`, `Tabs.kt` | The bar, its travelling selection and the lens under a finger |
| `GlassMaterial.kt`, `GlassLayers.kt`, `GlassShader.kt`, `Shapes.kt` | How a pane is drawn |
| `GlassStyle.kt`, `GlassTone.kt` | The numbers of the material, and what keeps text readable |
| `GlassQuality.kt` | Which form the system and the user allow |
| `Motion.kt` | Springs and their frames |

- Put a glass beside its source and after it. A glass inside a source would
  have to show itself, so it finds none and shows a plain veil.
- Android 13 and later bend the light. Android 12 blurs under an even veil.
  Older systems, battery saver, high contrast text and reduced blur get a
  solid tint. It is one material, so look at a change in all three.
- Ask for no frame at rest. A backdrop that changes records one list of
  commands again. Only a pane that a finger holds or releases makes a new
  effect in each frame, because Android's effects cannot change.
- Android 12 keeps a blurred picture until its effect is another object.
- A source that is `covered` tells no glass about its changes. A spinner below
  a sheet would otherwise filter the bar again in each frame.
- Change `GLASS_SHADER` and `GlassTone.kt` together. Text and icons on glass
  need the tone `ink` or `body`. The veil does not carry a lighter one.
- A tap stays a press of the child. Cancel it in React Native before the bar
  takes a gesture over, and report a selection only for a gesture taken over.
- Name each view in `GlassModule.kt`. A release build renames the classes.
- Keep pure functions free of views. No unit tests exist for Kotlin here.
- Keep [NOTICE](NOTICE) current when more of Janus is used.

## Verify

`node --test tests/client-glass.test.ts` compares the names on both sides and
`app/scripts/build-android.sh` looks for the shader in the APK. Build the
[gallery for Android](../../../docs/development/testing.md#mobile-client) and
open *Glass*. Scroll, tap, slide, leave the bar with the finger and come back.
Its counter grows by one for each selection. Check light and dark, reduced
motion, battery saver, and an emulator with Android 12, 13 and 9. Capture a
scroll while it moves: a stale backdrop looks right again at rest.
`dumpsys gfxinfo` must count no frame at rest. A software GPU says nothing
about smoothness.

See the [app](../../AGENTS.md) and the
[visual rules](../../../docs/development/client-design.md#layers).
