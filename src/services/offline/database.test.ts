import { afterEach, describe, expect, it, vi } from 'vitest';

import { LinkSource } from '@/types';

import {
  clearDownloads,
  deleteOfflineTimings,
  getAllDownloads,
  getAllOfflineTimingKeys,
  getOfflineTiming,
  offlineTimingKey,
  putDownload,
  putOfflineTimings,
  resetOfflineDatabaseCache,
} from './database';

function installMemoryIndexedDatabase(initialDownloads: unknown[] = []) {
  const stores = new Map<
    string,
    { keyPath: string; data: Map<string, unknown> }
  >();
  if (initialDownloads.length > 0) {
    const map = new Map<string, unknown>();
    for (const row of initialDownloads) {
      map.set((row as { url: string }).url, row);
    }
    stores.set('downloads', { keyPath: 'url', data: map });
  }

  const fakeDatabase = {
    objectStoreNames: {
      contains: (name: string) => stores.has(name),
    },
    createObjectStore: (name: string, options: { keyPath: string }) => {
      const created = {
        keyPath: options.keyPath,
        data: new Map<string, unknown>(),
      };
      stores.set(name, created);
      return created;
    },
    transaction: (_names: string[], _mode: 'readonly' | 'readwrite') => {
      const tx = {
        oncomplete: null as (() => void) | null,
        onerror: null as (() => void) | null,
        onabort: null as (() => void) | null,
        objectStore: (name: string) => {
          const entry = stores.get(name);
          if (!entry) throw new Error(`Missing test store: ${name}`);
          return {
            put: (value: Record<string, unknown>) => {
              entry.data.set(String(value[entry.keyPath]), value);
            },
            delete: (key: string) => {
              entry.data.delete(String(key));
            },
            clear: () => {
              entry.data.clear();
            },
            get: (key: string) => {
              const request = {
                result: entry.data.get(String(key)),
                onsuccess: null as (() => void) | null,
                onerror: null,
              };
              queueMicrotask(() => request.onsuccess?.());
              return request;
            },
            getAll: () => {
              const request = {
                result: [...entry.data.values()],
                onsuccess: null as (() => void) | null,
                onerror: null,
              };
              queueMicrotask(() => request.onsuccess?.());
              return request;
            },
            getAllKeys: () => {
              const request = {
                result: [...entry.data.keys()],
                onsuccess: null as (() => void) | null,
                onerror: null,
              };
              queueMicrotask(() => request.onsuccess?.());
              return request;
            },
          };
        },
      };
      queueMicrotask(() => tx.oncomplete?.());
      return tx;
    },
  };

  vi.stubGlobal('indexedDB', {
    open: () => {
      const request = {
        result: fakeDatabase,
        onupgradeneeded: null as (() => void) | null,
        onsuccess: null as (() => void) | null,
        onerror: null,
        onblocked: null,
      };
      queueMicrotask(() => {
        request.onupgradeneeded?.();
        request.onsuccess?.();
      });
      return request;
    },
  });
}

describe('offline database v2 timings store', () => {
  afterEach(() => {
    resetOfflineDatabaseCache();
    vi.unstubAllGlobals();
  });

  it('preserves v1 downloads during upgrade and reads/writes/deletes timings cleanly', async () => {
    installMemoryIndexedDatabase([
      {
        url: 'https://cdn.mp3quran.net/audio/yassen-jazairi/r1/001.mp3',
        bytes: 562302,
        downloadedAt: 1000,
      },
    ]);
    resetOfflineDatabaseCache();

    const downloads = await getAllDownloads();
    expect(downloads).toHaveLength(1);

    const key = offlineTimingKey(LinkSource.MP3QURAN_V4, '14', 1);
    const saved = await putOfflineTimings([
      {
        key,
        source: LinkSource.MP3QURAN_V4,
        moshafId: '14',
        surah: 1,
        timings: [{ ayah: 1, startMs: 13385, endMs: 18240 }],
        words: [{ ayah: 1, word: 1, startMs: 13385, endMs: 14228 }],
        release: '2026.10.8',
        cachedAt: 2000,
      },
    ]);
    expect(saved).toBe(true);
    expect(await getAllOfflineTimingKeys()).toEqual([key]);
    expect(
      await getOfflineTiming(LinkSource.MP3QURAN_V4, '14', 1)
    ).toMatchObject({
      key,
      surah: 1,
      words: [{ ayah: 1, word: 1, startMs: 13385, endMs: 14228 }],
    });

    await deleteOfflineTimings([key]);
    expect(await getAllOfflineTimingKeys()).toEqual([]);

    await putDownload({
      url: 'https://cdn.mp3quran.net/audio/yassen-jazairi/r1/002.mp3',
      bytes: 100,
      downloadedAt: 3000,
    });
    await clearDownloads();
    expect(await getAllDownloads()).toEqual([]);
  });
});
