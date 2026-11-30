# Watch companions: feasibility and architecture

Issue: [#116](https://github.com/adelpro/open-tarteel/issues/116)

## Current app boundary

Open Tarteel is a Next.js 15 PWA. The audio element, current track, queue,
playback position, and play/pause state are owned by the browser tab in
`src/components/player.tsx`. Reciter selection is in browser storage via
`selectedReciterAtom`; `PlaylistItem` contains a surah ID, a stream URL, and an
optional timings flag (`src/types/playlist.ts`). There is no native iOS or
Android host project and no server-side playback session or user account.

Offline audio is stored as `Response` objects in the browser Cache API under
`quran-offline-downloads`; `OfflineDownloadRecord` metadata is in IndexedDB
(`src/hooks/use-offline-download.ts`, `src/services/offline/database.ts`). A
native watch app cannot read those browser-managed files directly. The feature
needs an explicit transfer path that stages a selected cached track in the
phone's native app sandbox before sending it to the watch. Browser storage is
also isolated by app: a native WebView cannot see downloads made by Chrome or
Safari. The first native host therefore reads downloads made in its own PWA
WebView; imports from a separate browser install need a future file-picker or
export flow.

The existing `useMediaSession` hook publishes the current reciter and surah as
system now-playing metadata and handles play, pause, previous, and next media
actions. This gives the operating system a standard media session, but does not
give Open Tarteel a watch app, a watch-specific now-playing view, or a way for a
watch client to read and control the browser's queue and position.

## Platform findings

- **Apple Watch:** Apple Watch Connectivity is the platform channel for an
  iPhone app and its paired watch app. Immediate commands require the counterpart
  to be reachable; the apps should also synchronize the latest small state for
  later delivery. This requires an iOS host app alongside the watchOS app.
- **Wear OS paired with Android:** The Wear OS Data Layer is designed for
  phone/watch remote control and state synchronization. It requires an Android
  phone app and a Wear OS app.
- **Wear OS paired with iPhone:** The Data Layer is unavailable. Supporting this
  pairing requires the watch to use network endpoints directly, with an
  authenticated cloud rendezvous/session service. The current app has neither
  accounts nor that service.

References: [Apple Watch Connectivity](https://developer.apple.com/documentation/watchconnectivity),
[Wear OS Data Layer overview](https://developer.android.com/training/wearables/data/overview),
[Wear OS Data Layer events](https://developer.android.com/training/wearables/data/events),
[Transferring files with Watch Connectivity](https://developer.apple.com/documentation/watchconnectivity/transferring-data-with-watch-connectivity),
[Wear OS media app guidance](https://developer.android.com/media/implement/surfaces/wear-os).

## Recommended first release

Build companion pairs for iPhone + Apple Watch and Android phone + Wear OS.
Support both remote control of phone playback and a watch-local library made
from audio already downloaded in Open Tarteel. The watch-local library lets the
user choose a recitation and start playback while away from the phone.

The two native pairs should share a versioned, platform-neutral playback state
and command vocabulary, while using each platform's native communication and
media APIs:

- iOS uses AVPlayer / the system media session and Watch Connectivity. The
  iPhone host reads selected downloaded tracks from the PWA's Cache API through
  a native bridge, stages them in app storage, and transfers them to Apple
  Watch. File transfer carries the audio; Watch Connectivity messages/context
  carry small catalog and playback-state updates.
- Android uses Media3 / MediaSession and the Wear OS Data Layer. The Android
  host bridges selected PWA downloads into app storage and transfers track
  files as Data Layer assets; small catalog/state updates use messages or data
  items.
- Both hosts obtain reciter metadata and playlists from `/api/reciters` and
  `/api/reciters/{id}/{moshafId}`. The native bridge stages only tracks the
  user chooses for watch transfer. Phone originals remain in the PWA cache.
  The bridge lifecycle and bounded chunk format are specified in
  `native-download-bridge-v1.md`.
- The watch lists successfully transferred tracks, checks available storage,
  shows transfer progress and failures, and plays its local copy with the
  platform media session. The phone remains authoritative only for a remote
  phone playback session; watch-local playback has its own state.
- A watch-local playback screen opens the operating system's output chooser.
  Available outputs are discovered at runtime and the active route is shown in
  the player. The watch speaker appears only when the device and OS support it.

This first release does not cover Wear OS paired with iPhone, catalog discovery
from the cloud, streaming directly to the watch, complications, or tiles. Wear
OS paired with iPhone still needs a cloud account/pairing path.

## Shared protocol draft

Use the versioned contract in `protocol-v1.schema.json` for state, paged
download-library snapshots, and remote commands. Never send audio bytes in
JSON; native platform transfer APIs carry track files. `sequence` orders
playback and library snapshots. Commands carry unique IDs so a retried `next`
command cannot skip more than one track.

```json
{
  "version": 1,
  "type": "state",
  "sessionId": "b8695e4a-55a6-4b70-9500-e6001f9a6a00",
  "sequence": 42,
  "sentAt": "2026-11-25T09:30:00Z",
  "playback": "playing",
  "source": "watch",
  "track": {
    "reciterId": "mp3quran-123",
    "moshafId": "mp3quran-456",
    "surahId": "18",
    "surahName": "Al-Kahf",
    "reciterName": "Mishary Rashid Alafasy",
    "hasTimings": true
  },
  "positionSeconds": 83,
  "durationSeconds": 2160
}
```

Remote commands are `play`, `pause`, `next`, `previous`, and `seek` with a
`positionSeconds` value from 0 through 86,400 seconds. Watch-local playback controls go directly to the
watch's native player and do not travel through the phone command channel. The
phone deduplicates remote command retries by ID and returns either an
acknowledgement with the newer state or an explicit failure. Native code
validates the schema again at the transport boundary.

`surahName`, reciter name, and time values are presentation data; stable IDs are
the authority. Ayah display is available only when the active track has usable
timings. The first release can omit ayah position until the native player can
reuse the existing timing endpoints reliably.

## Delivery sequence

1. Review the updated watch flow artifact at `flow.html` and settle the library,
   transfer, playback, and output-selection behavior.
2. Implement the native bridge for enumerating browser-cached tracks and
   staging a user-selected file using `native-download-bridge-v1.md`. Confirm
   transfer size limits and storage handling on each platform.
3. Finalize the shared state/command schema, then implement Android host + Wear
   OS with Media3 and Data Layer; implement iOS host + watchOS with AVPlayer
   and Watch Connectivity.
4. Verify library transfer, interruption/retry, output changes, and background
   playback on physical devices before enabling store distribution.

## Build environment constraint

This checkout currently contains only the web/PWA project. Android native work
can live in the monorepo, but iOS/watchOS targets require Xcode on macOS to
generate, sign, and run. The Windows workspace cannot validate an Apple build.

## Audio output behavior

- **watchOS:** Use the native long-form audio route picker. On supported Apple
  Watch models running watchOS 11 or later, the system can route long-form audio
  to the built-in speaker; it is unavailable for this use while charging.
  Otherwise the system prompts for a Bluetooth output. Let the system picker
  reflect the routes currently available instead of fabricating a device list.
- **Wear OS:** Detect audio outputs at runtime and expose the system media
  output switcher. Wear OS 5+ provides the media output chooser; on supported
  Wear OS devices targeting Android 15/API 35, the watch speaker can appear as
  a selectable route. Bluetooth and BLE routes appear when connected. If no
  output is available, leave playback paused and offer the system
  route/Bluetooth selection flow.

The user starts playback explicitly. The app may use the currently selected
system route, but it must show which device is playing audio and let the user
open the native route chooser at any time.

Additional references: [watchOS background audio and route selection](https://developer.apple.com/documentation/watchkit/playing-background-audio),
[watchOS audio session activation and speaker constraints](https://developer.apple.com/documentation/avfaudio/avaudiosession/activate%28options%3Acompletionhandler%3A),
[Wear OS audio output and route selection](https://developer.android.com/training/wearables/apps/audio),
[Android media output routing](https://developer.android.com/media/routing).
