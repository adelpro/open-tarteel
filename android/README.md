# Android watch companion

This Android project contains the phone host and the first Wear OS companion
implementation. Debug builds open the local PWA dev server through the
emulator host alias; release builds open the production PWA. The WebView exposes
an origin-scoped `OpenTarteelNative` transport for the download bridge.

For build, emulator installation, pairing, and usage instructions, see
[`docs/watch-companions/android-emulator.md`](../docs/watch-companions/android-emulator.md).

From the repository root, run `yarn android:build` to build both debug APKs.
Use `yarn android:build:phone` or `yarn android:build:wear` to build one app.

## Current implementation

- The PWA enumerates only cached tracks that still exist in `quran-offline-downloads`.
- A selected response body streams through 24 KiB chunks; the phone writes each
  chunk directly to a private temporary file.
- The WebView bridge accepts messages only from
  `https://tarteel.quran.us.kg` and only from the top-level frame. External
  links leave the WebView.
- The phone validates track metadata, reserves 32 MiB of free space, limits a
  single staged track to 2 GiB, checks the running byte count, and removes
  interrupted partial files on startup.
- The phone transfers staged audio as Data Layer assets and publishes paged
  download-library snapshots. Playback commands and acknowledgements use the
  v1 message protocol.
- Wear OS saves received audio in its private library, rejects transfers when
  storage is low, and plays local files through a Media3 media session.
- The Wear launcher includes local library, transfer and retry states, local
  playback controls, phone playback commands, and output-selection guidance.

Remote playback commands run on the phone without an approval step. The watch
shows the accepted state, or a short failure note when the phone rejects the
command or does not answer. Remaining native work includes live phone playback
updates and seek progress in the watch UI, using the system media output
chooser, and exercising transfers and background playback on paired physical
devices. The screen flow follows the approved
`../docs/watch-companions/flow.html`.

The production app URL is currently configured in `phone/src/main/java/us/quran/tarteel/watchhost/PhoneActivity.kt`.
