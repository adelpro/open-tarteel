import type { Language } from '@/constants/language';
import { SURAHS } from '@/constants/surah';
import { getAllDownloads } from '@/services/offline/database';
import type { OfflineDownloadRecord } from '@/services/offline/types';
import { getSurahDisplayName } from '@/utils/surah-name';

import {
  parseWatchMessage,
  type WatchAcknowledgement,
  type WatchCommand,
  type WatchLibrarySnapshot,
  type WatchPalette,
  type WatchPlaybackState,
  type WatchThemeMessage,
  type WatchTrack,
} from './protocol-v1';

const CACHE_NAME = 'quran-offline-downloads';
const BRIDGE_CHUNK_BYTES = 24 * 1024;
let nativeTransportBound = false;
let librarySessionId: string | null = null;
let librarySequence = 0;
let phoneStateSequence = 0;
let playbackStateSessionId: string | null = null;
let playbackStateSequence = 0;
let lastPublishedStateJson = '';
let lastPublishedThemeKey = '';
const completedCommands = new Map<string, WatchAcknowledgement>();
// The WebView can receive a command before the player has mounted (page load,
// reciter change). Hold those commands briefly instead of losing them to the
// native 30 second timeout, then replay them when the player is listening.
const PLAYBACK_QUEUE_TTL_MS = 20_000;
const MAX_QUEUED_PLAYBACK_COMMANDS = 8;
let playbackListenerReady = false;
const queuedPlaybackCommands: { command: WatchCommand; receivedAt: number }[] =
  [];

type NativeDownloadBridge = {
  beginTrack(
    transferId: string,
    metadataJson: string,
    signal?: AbortSignal
  ): Promise<boolean>;
  appendTrackChunk(
    transferId: string,
    base64Chunk: string,
    signal?: AbortSignal
  ): Promise<boolean>;
  finishTrack(
    transferId: string,
    totalBytes: number,
    signal?: AbortSignal
  ): Promise<boolean>;
  cancelTrack(transferId: string): Promise<void>;
  reportTransferProgress(
    trackId: string,
    sentBytes: number,
    totalBytes: number | null
  ): Promise<boolean>;
  publishLibrary(snapshotJson: string): Promise<boolean>;
  publishPlaybackState(stateJson: string): Promise<boolean>;
  publishTheme(themeJson: string): Promise<boolean>;
  sendCommandResult(ackJson: string): Promise<boolean>;
};

type NativeMessageTransport = {
  postMessage(message: string): void;
  onmessage?: ((event: MessageEvent) => void) | null;
  addEventListener?: (
    type: 'message',
    listener: (event: MessageEvent) => void
  ) => void;
};

type NativeBridgeResponse = {
  requestId: string;
  ok: boolean;
  result?: boolean;
};

type PendingRequest = {
  resolve: (result: boolean) => void;
  reject: (error: unknown) => void;
  timeoutId: number;
  signal?: AbortSignal;
  abortHandler?: () => void;
};

const pendingRequests = new Map<string, PendingRequest>();

declare global {
  interface Window {
    OpenTarteelWatch?: NativeDownloadBridge;
    OpenTarteelNative?: NativeMessageTransport;
  }
}

if (typeof window !== 'undefined') {
  window.addEventListener('open-tarteel-native-ready', () => {
    const transport = window.OpenTarteelNative;
    if (!transport || nativeTransportBound) return;
    nativeTransportBound = true;
    const handleMessage = (event: MessageEvent) => {
      let response: NativeBridgeResponse;
      try {
        response = JSON.parse(String(event.data)) as NativeBridgeResponse;
      } catch {
        return;
      }
      settleRequest(response);
    };
    if (typeof transport.addEventListener === 'function') {
      transport.addEventListener('message', handleMessage);
    } else {
      // AndroidX WebMessageListener injects an onmessage property instead of
      // the DOM EventTarget API. Keep the addEventListener path for other hosts.
      transport.onmessage = handleMessage;
    }
    window.OpenTarteelWatch = createNativeDownloadBridge();
  });
  if (window.OpenTarteelNative) {
    window.dispatchEvent(new Event('open-tarteel-native-ready'));
  }
  window.addEventListener('open-tarteel-watch-command', (event) => {
    const commandJson = (event as CustomEvent<string>).detail;
    const message = parseWatchMessage(commandJson);
    if (message?.type === 'command') void handleWatchCommand(message);
  });
  window.addEventListener('open-tarteel-watch-playback-ready', () => {
    playbackListenerReady = true;
    flushQueuedPlaybackCommands();
  });
}

function settleRequest(response: NativeBridgeResponse): void {
  const pending = pendingRequests.get(response?.requestId);
  if (!pending) return;
  clearPendingRequest(response.requestId);
  pending.resolve(response.ok && response.result !== false);
}

export type WatchDownload = {
  trackId: string;
  track: WatchTrack;
  bytes: number;
  downloadedAt: number;
};

export type WatchTransferProgress = {
  sentBytes: number;
  totalBytes: number | null;
};

/** Read-only bridge availability check. The browser's own cache remains usable without a host. */
export function canTransferToWatch(): boolean {
  return (
    typeof window !== 'undefined' &&
    Boolean(window.OpenTarteelNative && window.OpenTarteelWatch)
  );
}

/** Build the transferable library from records whose audio still exists in Cache API. */
export async function getWatchDownloads(
  locale: Language
): Promise<WatchDownload[] | null> {
  if (typeof caches === 'undefined') return null;

  try {
    const [cache, records] = await Promise.all([
      caches.open(CACHE_NAME),
      getAllDownloads(),
    ]);
    const keys = new Set((await cache.keys()).map((request) => request.url));
    return records
      .filter((record) => isTransferableRecord(record))
      .filter((record) => keys.has(record.url))
      .map((record) => {
        const surah = SURAHS[Number(record.surahId) - 1];
        if (!surah) return null;
        return {
          trackId: makeTrackId(record),
          track: {
            reciterId: record.reciterId,
            moshafId: record.moshafId,
            surahId: record.surahId,
            surahName: getSurahDisplayName(surah, locale),
            reciterName: record.reciterName,
            hasTimings: record.hasTimings ?? false,
          },
          bytes: record.bytes,
          downloadedAt: record.downloadedAt,
        } satisfies WatchDownload;
      })
      .filter((download): download is WatchDownload => download !== null)
      .sort((a, b) => b.downloadedAt - a.downloadedAt);
  } catch {
    return null;
  }
}

/** Publish small, paged library snapshots; cached audio stays out of JSON. */
export async function syncWatchLibrary(locale: Language): Promise<boolean> {
  const bridge = typeof window !== 'undefined' ? window.OpenTarteelWatch : null;
  if (!bridge) return false;
  const downloads = await getWatchDownloads(locale);
  if (!downloads) return false;

  librarySessionId ??= crypto.randomUUID();
  const totalPages = Math.ceil(downloads.length / 50);
  const pages =
    totalPages === 0
      ? [[]]
      : Array.from({ length: totalPages }, (_, page) =>
          downloads.slice(page * 50, (page + 1) * 50)
        );

  for (const [page, items] of pages.entries()) {
    const snapshot: WatchLibrarySnapshot = {
      version: 1,
      type: 'library',
      sessionId: librarySessionId,
      sequence: librarySequence++,
      sentAt: new Date().toISOString(),
      page,
      totalPages,
      tracks: items.map((item) => ({
        trackId: item.trackId,
        track: item.track,
        phoneDownloaded: true,
        watchStatus: 'not-downloaded',
        bytes: item.bytes,
      })),
    };
    if (!(await bridge.publishLibrary(JSON.stringify(snapshot)))) return false;
  }
  return true;
}

/** Return the resulting phone playback state after a remote command. */
export async function acknowledgeWatchCommand(
  command: WatchCommand,
  state: Omit<
    WatchPlaybackState,
    'sequence' | 'sessionId' | 'sentAt' | 'version' | 'type'
  >,
  result: WatchAcknowledgement['result'] = 'accepted',
  reason?: WatchAcknowledgement['reason']
): Promise<void> {
  const acknowledgement: WatchAcknowledgement = {
    version: 1,
    type: 'ack',
    sessionId: command.sessionId,
    commandId: command.commandId,
    result,
    ...(reason ? { reason } : {}),
    state: {
      version: 1,
      type: 'state',
      sessionId: command.sessionId,
      sequence: phoneStateSequence++,
      sentAt: new Date().toISOString(),
      ...state,
    },
  };
  completedCommands.set(command.commandId, acknowledgement);
  while (completedCommands.size > 128) {
    const oldestId = completedCommands.keys().next().value;
    if (oldestId) completedCommands.delete(oldestId);
  }
  const bridge = typeof window !== 'undefined' ? window.OpenTarteelWatch : null;
  if (bridge) await bridge.sendCommandResult(JSON.stringify(acknowledgement));
}

/**
 * Push the phone's playback state so the watch mirrors the phone without the
 * user opening a watch screen or sending a command first.
 */
export function publishWatchPlaybackState(
  state: Omit<
    WatchPlaybackState,
    'sequence' | 'sessionId' | 'sentAt' | 'version' | 'type'
  >
): void {
  const bridge = typeof window !== 'undefined' ? window.OpenTarteelWatch : null;
  if (!bridge) return;
  playbackStateSessionId ??= crypto.randomUUID();
  const message: WatchPlaybackState = {
    version: 1,
    type: 'state',
    sessionId: playbackStateSessionId,
    sequence: playbackStateSequence++,
    sentAt: new Date().toISOString(),
    ...state,
  };
  const stateKey = JSON.stringify({ ...message, sequence: 0, sentAt: '' });
  // A paused player re-renders often; do not repeat an unchanged state.
  if (stateKey === lastPublishedStateJson) return;
  lastPublishedStateJson = stateKey;
  void bridge.publishPlaybackState(JSON.stringify(message)).catch(() => {
    // A failed push must not break playback.
  });
}

/** Stream one selected cached audio response into the native host's temporary staging file. */
export async function stageWatchDownload(
  download: WatchDownload,
  options: {
    signal?: AbortSignal;
    onProgress?: (progress: WatchTransferProgress) => void;
  } = {}
): Promise<boolean> {
  const bridge = typeof window !== 'undefined' ? window.OpenTarteelWatch : null;
  if (!bridge || typeof caches === 'undefined') return false;

  const record = (await getAllDownloads()).find(
    (candidate) => makeTrackId(candidate) === download.trackId
  );
  if (!record || !isTransferableRecord(record)) return false;

  const cache = await caches.open(CACHE_NAME);
  const response = await cache.match(record.url);
  if (!response?.body) return false;

  const transferId = crypto.randomUUID();
  const metadata = JSON.stringify({
    transferId,
    trackId: download.trackId,
    track: download.track,
    bytes: download.bytes > 0 ? download.bytes : null,
  });
  if (!(await bridge.beginTrack(transferId, metadata, options.signal))) {
    return false;
  }

  const reader = response.body.getReader();
  let sentBytes = 0;
  const totalBytes =
    download.bytes > 0
      ? download.bytes
      : Number(response.headers.get('content-length')) || null;

  try {
    for (;;) {
      options.signal?.throwIfAborted();
      const { done, value } = await reader.read();
      if (done) break;

      for (
        let offset = 0;
        offset < value.byteLength;
        offset += BRIDGE_CHUNK_BYTES
      ) {
        options.signal?.throwIfAborted();
        const chunk = value.subarray(
          offset,
          Math.min(offset + BRIDGE_CHUNK_BYTES, value.byteLength)
        );
        if (
          !(await bridge.appendTrackChunk(
            transferId,
            encodeBase64(chunk),
            options.signal
          ))
        ) {
          throw new Error('Native host rejected an audio chunk');
        }
        sentBytes += chunk.byteLength;
        options.onProgress?.({ sentBytes, totalBytes });
      }
    }

    if (!(await bridge.finishTrack(transferId, sentBytes, options.signal))) {
      throw new Error('Native host could not finalize the staged track');
    }
    return true;
  } catch (error) {
    await bridge.cancelTrack(transferId);
    await reader.cancel().catch(() => undefined);
    if (options.signal?.aborted) throw error;
    return false;
  } finally {
    reader.releaseLock();
  }
}

function isTransferableRecord(
  record: OfflineDownloadRecord
): record is OfflineDownloadRecord & {
  reciterId: string;
  moshafId: string;
  surahId: string;
  reciterName: string;
} {
  return Boolean(
    record.reciterId &&
    record.moshafId &&
    record.surahId &&
    record.reciterName &&
    /^(?:[1-9]|[1-9][0-9]|10[0-9]|11[0-4])$/.test(record.surahId)
  );
}

function makeTrackId(record: OfflineDownloadRecord): string {
  return [record.reciterId, record.moshafId, record.surahId]
    .map((id) => encodeURIComponent(id ?? ''))
    .join(':');
}

function encodeBase64(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function createNativeDownloadBridge(): NativeDownloadBridge {
  return {
    beginTrack: (transferId, metadataJson, signal) =>
      sendNativeRequest(
        { method: 'beginTrack', transferId, metadataJson },
        signal
      ),
    appendTrackChunk: (transferId, base64Chunk, signal) =>
      sendNativeRequest(
        {
          method: 'appendTrackChunk',
          transferId,
          base64Chunk,
        },
        signal
      ),
    finishTrack: (transferId, totalBytes, signal) =>
      sendNativeRequest(
        { method: 'finishTrack', transferId, totalBytes },
        signal
      ),
    cancelTrack: async (transferId) => {
      await sendNativeRequest({ method: 'cancelTrack', transferId });
    },
    reportTransferProgress: (trackId, sentBytes, totalBytes) =>
      sendNativeRequest({
        method: 'reportTransferProgress',
        trackId,
        sentBytes,
        // -1 tells the host the total size is unknown.
        totalBytes: totalBytes ?? -1,
      }),
    publishLibrary: (snapshotJson) =>
      sendNativeRequest({ method: 'publishLibrary', snapshotJson }),
    publishPlaybackState: (stateJson) =>
      sendNativeRequest({ method: 'publishPlaybackState', stateJson }),
    publishTheme: (themeJson) =>
      sendNativeRequest({ method: 'publishTheme', themeJson }),
    sendCommandResult: (ackJson) =>
      sendNativeRequest({ method: 'commandResult', ackJson }),
  };
}

async function handleWatchCommand(command: WatchCommand): Promise<void> {
  const previous = completedCommands.get(command.commandId);
  if (previous) {
    const bridge = window.OpenTarteelWatch;
    if (bridge) await bridge.sendCommandResult(JSON.stringify(previous));
    return;
  }

  if (command.action !== 'transfer-track') {
    if (!playbackListenerReady) {
      queuedPlaybackCommands.push({ command, receivedAt: Date.now() });
      if (queuedPlaybackCommands.length > MAX_QUEUED_PLAYBACK_COMMANDS) {
        queuedPlaybackCommands.shift();
      }
      return;
    }
    window.dispatchEvent(
      new CustomEvent('open-tarteel-watch-playback-command', {
        detail: command,
      })
    );
    return;
  }

  const locale = (document.documentElement.lang || 'en') as Language;
  const downloads = await getWatchDownloads(locale);
  const download = downloads?.find((item) => item.trackId === command.trackId);
  const state = emptyPhoneState();
  if (!downloads) {
    await acknowledgeWatchCommand(command, state, 'rejected', 'unavailable');
    return;
  }
  if (!download) {
    await acknowledgeWatchCommand(command, state, 'rejected', 'not-downloaded');
    return;
  }
  // Report progress so the watch can show how much of the file arrived. One
  // message per 500 ms or per 256 KB keeps the channel free for audio chunks.
  let lastReportedAt = 0;
  let lastReportedBytes = 0;
  let reportedOnce = false;
  const reportProgress = (sentBytes: number, totalBytes: number | null) => {
    const finished =
      totalBytes !== null && totalBytes > 0 && sentBytes >= totalBytes;
    const now = Date.now();
    // The first message shows the ring at once; later ones are throttled.
    if (reportedOnce && !finished && now - lastReportedAt < 500) return;
    if (reportedOnce && !finished && sentBytes - lastReportedBytes < 256 * 1024)
      return;
    reportedOnce = true;
    lastReportedAt = now;
    lastReportedBytes = sentBytes;
    void window.OpenTarteelWatch?.reportTransferProgress(
      download.trackId,
      sentBytes,
      totalBytes
    );
  };
  const transferred = await stageWatchDownload(download, {
    onProgress: ({ sentBytes, totalBytes }) =>
      reportProgress(sentBytes, totalBytes),
  });
  await acknowledgeWatchCommand(
    command,
    state,
    transferred ? 'accepted' : 'rejected',
    transferred ? undefined : 'unavailable'
  );
}

function flushQueuedPlaybackCommands(): void {
  const now = Date.now();
  while (queuedPlaybackCommands.length > 0) {
    const entry = queuedPlaybackCommands.shift();
    if (!entry || now - entry.receivedAt > PLAYBACK_QUEUE_TTL_MS) continue;
    window.dispatchEvent(
      new CustomEvent('open-tarteel-watch-playback-command', {
        detail: entry.command,
      })
    );
  }
}

/** Send the current phone palette and mode to the watch. */
export function publishWatchTheme(): void {
  const bridge = typeof window !== 'undefined' ? window.OpenTarteelWatch : null;
  if (!bridge || typeof document === 'undefined') return;
  const root = document.documentElement;
  const palettes: readonly WatchPalette[] = ['warm', 'classic', 'night'];
  const palette = palettes.includes(root.dataset.theme as WatchPalette)
    ? (root.dataset.theme as WatchPalette)
    : 'warm';
  const dark = root.classList.contains('dark');
  // Repeats are cheap to skip: the observer fires for unrelated class changes.
  const themeKey = `${palette}:${dark}`;
  if (themeKey === lastPublishedThemeKey) return;
  lastPublishedThemeKey = themeKey;
  const message: WatchThemeMessage = {
    version: 1,
    type: 'theme',
    palette,
    dark,
    sentAt: new Date().toISOString(),
  };
  void bridge.publishTheme(JSON.stringify(message)).catch(() => {
    // A failed push must not break the app.
  });
}

function emptyPhoneState(): Omit<
  WatchPlaybackState,
  'sequence' | 'sessionId' | 'sentAt' | 'version' | 'type'
> {
  return {
    playback: 'idle',
    source: 'phone',
    track: null,
    positionSeconds: null,
    durationSeconds: null,
  };
}

function sendNativeRequest(
  request: Record<string, string | number>,
  signal?: AbortSignal
): Promise<boolean> {
  const transport = window.OpenTarteelNative;
  if (!transport) return Promise.resolve(false);
  if (signal?.aborted) {
    return Promise.reject(new DOMException('Transfer cancelled', 'AbortError'));
  }

  const requestId = crypto.randomUUID();
  return new Promise((resolve, reject) => {
    const timeoutId = window.setTimeout(() => {
      clearPendingRequest(requestId);
      resolve(false);
    }, 30_000);
    const abortHandler = () => {
      clearPendingRequest(requestId);
      reject(new DOMException('Transfer cancelled', 'AbortError'));
    };
    signal?.addEventListener('abort', abortHandler, { once: true });
    pendingRequests.set(requestId, {
      resolve,
      reject,
      timeoutId,
      signal,
      abortHandler,
    });

    try {
      transport.postMessage(JSON.stringify({ ...request, requestId }));
    } catch {
      window.clearTimeout(timeoutId);
      signal?.removeEventListener('abort', abortHandler);
      pendingRequests.delete(requestId);
      resolve(false);
    }
  });
}

function clearPendingRequest(requestId: string): void {
  const pending = pendingRequests.get(requestId);
  if (!pending) return;
  window.clearTimeout(pending.timeoutId);
  const abortHandler = pending.abortHandler;
  if (pending.signal && abortHandler) {
    pending.signal.removeEventListener('abort', abortHandler);
  }
  pendingRequests.delete(requestId);
}
