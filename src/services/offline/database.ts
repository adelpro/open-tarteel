import type { LinkSource } from '@/types';

import type { OfflineDownloadRecord, OfflineTimingRecord } from './types';

const DB_NAME = 'open-tarteel-offline';
const STORE_NAME = 'downloads';
const TIMINGS_STORE = 'timings';
const DB_VERSION = 2;

let databasePromise: Promise<IDBDatabase | null> | null = null;

/** Test helper: clears the cached IDB connection across simulated reloads. */
export function resetOfflineDatabaseCache(): void {
  databasePromise = null;
}

export const offlineTimingKey = (
  source: LinkSource,
  moshafId: string,
  surah: number
): string => `${source}:${moshafId}:${surah}`;

function openDatabase(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  if (databasePromise) return databasePromise;

  databasePromise = new Promise((resolve) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(STORE_NAME)) {
        database.createObjectStore(STORE_NAME, { keyPath: 'url' });
      }
      if (!database.objectStoreNames.contains(TIMINGS_STORE)) {
        database.createObjectStore(TIMINGS_STORE, { keyPath: 'key' });
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => {
      databasePromise = null;
      resolve(null);
    };
    request.onblocked = () => resolve(null);
  });

  return databasePromise;
}

function requestToPromise<T>(request: IDBRequest<T>): Promise<T | null> {
  return new Promise((resolve) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => resolve(null);
  });
}

async function runWriteTransaction(
  storeNames: string[],
  work: (_stores: Record<string, IDBObjectStore>) => void
): Promise<boolean> {
  const database = await openDatabase();
  if (!database) return false;

  const active = storeNames.filter((name) =>
    database.objectStoreNames.contains(name)
  );
  if (active.length === 0) return false;

  const transaction = database.transaction(active, 'readwrite');
  const stores: Record<string, IDBObjectStore> = {};
  for (const name of active) {
    stores[name] = transaction.objectStore(name);
  }
  work(stores);

  return new Promise((resolve) => {
    transaction.oncomplete = () => resolve(true);
    transaction.onerror = () => resolve(false);
    transaction.onabort = () => resolve(false);
  });
}

export async function getAllDownloads(): Promise<OfflineDownloadRecord[]> {
  const database = await openDatabase();
  if (!database || !database.objectStoreNames.contains(STORE_NAME)) return [];

  const transaction = database.transaction(STORE_NAME, 'readonly');
  const request = transaction.objectStore(STORE_NAME).getAll();
  const rows = await requestToPromise<OfflineDownloadRecord[]>(request);
  return rows ?? [];
}

export async function putDownload(
  record: OfflineDownloadRecord
): Promise<boolean> {
  return putDownloads([record]);
}

export async function putDownloads(
  records: OfflineDownloadRecord[]
): Promise<boolean> {
  if (records.length === 0) return true;
  return runWriteTransaction([STORE_NAME], ({ [STORE_NAME]: store }) => {
    for (const record of records) store.put(record);
  });
}

export async function deleteDownloads(urls: string[]): Promise<boolean> {
  if (urls.length === 0) return true;
  return runWriteTransaction([STORE_NAME], ({ [STORE_NAME]: store }) => {
    for (const url of urls) store.delete(url);
  });
}

export async function clearDownloads(): Promise<boolean> {
  return runWriteTransaction(
    [STORE_NAME, TIMINGS_STORE],
    ({ [STORE_NAME]: downloads, [TIMINGS_STORE]: timings }) => {
      downloads?.clear();
      timings?.clear();
    }
  );
}

export async function getOfflineTiming(
  source: LinkSource,
  moshafId: string,
  surah: number
): Promise<OfflineTimingRecord | null> {
  const database = await openDatabase();
  if (!database || !database.objectStoreNames.contains(TIMINGS_STORE)) {
    return null;
  }

  const transaction = database.transaction(TIMINGS_STORE, 'readonly');
  const request = transaction
    .objectStore(TIMINGS_STORE)
    .get(offlineTimingKey(source, moshafId, surah));
  return (
    (await requestToPromise<OfflineTimingRecord | undefined>(request)) ?? null
  );
}

export async function getAllOfflineTimingKeys(): Promise<string[]> {
  const database = await openDatabase();
  if (!database || !database.objectStoreNames.contains(TIMINGS_STORE)) {
    return [];
  }

  const transaction = database.transaction(TIMINGS_STORE, 'readonly');
  const request = transaction.objectStore(TIMINGS_STORE).getAllKeys();
  const keys = await requestToPromise(request);
  return (keys ?? []).map(String);
}

export async function putOfflineTimings(
  records: OfflineTimingRecord[]
): Promise<boolean> {
  if (records.length === 0) return true;
  return runWriteTransaction([TIMINGS_STORE], ({ [TIMINGS_STORE]: store }) => {
    for (const record of records) store.put(record);
  });
}

export async function deleteOfflineTimings(keys: string[]): Promise<boolean> {
  if (keys.length === 0) return true;
  return runWriteTransaction([TIMINGS_STORE], ({ [TIMINGS_STORE]: store }) => {
    for (const key of keys) store.delete(key);
  });
}
