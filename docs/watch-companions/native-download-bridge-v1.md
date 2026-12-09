# Native download bridge v1

The PWA owns browser-cache lookup and streams one user-selected download to the
paired phone host. The host writes a temporary file in its private app storage,
then sends that file through the platform's native watch transfer API. The
original Cache API entry and IndexedDB record are read-only throughout this
flow.

## Browser surface

The host may expose `window.OpenTarteelWatch` with these synchronous methods:

```ts
type OpenTarteelNative = {
  postMessage(messageJson: string): void;
  addEventListener(
    type: 'message',
    listener: (event: MessageEvent) => void
  ): void;
};
```

The PWA wraps this request/reply transport as `window.OpenTarteelWatch`. Each
request includes a unique `requestId`; the host replies with
`{ requestId, ok, result? }` through the transport's `message` event. The PWA
waits for each reply before sending the next chunk. The host signals readiness
with the `open-tarteel-native-ready` window event after page load.

`metadataJson` encodes `{ transferId, trackId, track, bytes }`, where `track`
uses the `track` definition from `protocol-v1.schema.json`. `trackId` is the
stable tuple of reciter, moshaf, and surah IDs. Audio is never placed in a
protocol JSON message.

The PWA streams the response body in chunks of at most 24 KiB before base64
encoding. It calls `beginTrack` once, sends chunks sequentially, then calls
`finishTrack` with the exact byte count. Each bridge request has a 30 second
timeout. A failed write or cancellation calls
`cancelTrack`; the host discards the partial file. The host rejects unknown
transfer IDs, malformed metadata, out-of-order lifecycle calls, and any write
that exceeds available phone storage. The host verifies the final byte count
before making the staged file available to the platform transfer service.

## Native host requirements

- Bind the bridge only to the trusted Open Tarteel origin. Restrict top-level
  navigation to that origin and open external links in the system browser.
- Validate metadata against protocol v1 again at the native boundary.
- Keep writes sequential and bounded in memory; never assemble the full audio
  file as a base64 string or JSON payload.
- Stage under a generated private filename, not a user-supplied path. Delete
  partial files on cancel, failure, and process recovery; delete completed
  staging files after the platform transfer API confirms completion.
- Check phone free space before staging when the expected size is known, and
  enforce a running size limit when it is unknown. The initial Android host
  reserves 32 MiB for the OS and caps one staged track at 2 GiB.
- Send only catalog and transfer status over Watch Connectivity or Wear OS
  Data Layer messages. Transfer audio as a file or Data Layer asset.

## Platform notes

The Android host uses a WebView bridge restricted to the application origin;
the Wear OS Data Layer carries track metadata and `Asset` references. Small
Data Layer payloads are limited to 100 KB, so audio bytes must use assets.
The iOS host uses a `WKScriptMessageHandler` counterpart and stages the file
in its app container before `WCSession` file transfer. Both platforms preserve
the phone's browser download if watch transfer fails or is cancelled.
