import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import * as database from '@/services/offline/database';
import { LinkSource, Riwaya } from '@/types';

import {
  cacheMp3QuranV4ReciterTimings,
  cacheOfflineFollowAlongAssets,
  cacheSingleSurahTiming,
  parseMp3QuranV4TimingBundle,
} from './timings';

describe('offline timings importer', () => {
  beforeEach(() => {
    vi.spyOn(database, 'putOfflineTimings').mockResolvedValue(true);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('parses valid surahs matching the moshaf edition and skips mismatches', () => {
    const records = parseMp3QuranV4TimingBundle(
      {
        release: '2026.10.8',
        recitation_id: 14,
        surahs: {
          '1': {
            ayah_timings: {
              ayahs: [
                [0, 7849, 12150],
                [1, 13385, 18240],
              ],
            },
            word_timings: {
              alignment: { text_source: { edition: 'warsh' } },
              ayahs: {
                '1': {
                  '1': [[13385, 14228, 1]],
                },
              },
            },
          },
          '2': {
            ayah_timings: { ayahs: [[1, 1000, 2000]] },
            word_timings: {
              alignment: { text_source: { edition: 'hafs' } },
              ayahs: { '1': { '1': [[1000, 1500, 1]] } },
            },
          },
        },
      },
      { id: '14', riwaya: Riwaya.Warsh }
    );

    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({
      key: 'mp3quran.v4:14:1',
      surah: 1,
      release: '2026.10.8',
      timings: [{ ayah: 1, startMs: 13385, endMs: 18240 }],
      words: [{ ayah: 1, word: 1, startMs: 13385, endMs: 14228 }],
    });
  });

  it('falls back to pinned release template if timing-releases fails', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn((input: string | URL) => {
        const url = String(input);
        if (url.includes('/v4/timing-releases')) {
          return Promise.resolve({ ok: false, status: 503 } as Response);
        }
        return Promise.resolve({
          ok: true,
          json: () =>
            Promise.resolve({
              release: '2026.10.8',
              surahs: {
                '1': {
                  ayah_timings: { ayahs: [[1, 100, 500]] },
                  word_timings: {
                    alignment: { text_source: { edition: 'warsh' } },
                    ayahs: { '1': { '1': [[100, 500, 1]] } },
                  },
                },
              },
            }),
        } as Response);
      })
    );

    const saved = await cacheMp3QuranV4ReciterTimings({
      id: '14',
      riwaya: Riwaya.Warsh,
    });

    expect(saved).toEqual(['mp3quran.v4:14:1']);
    expect(database.putOfflineTimings).toHaveBeenCalledTimes(1);
  });

  it('caches a single surah timing record cleanly and swallows failures safely', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValueOnce({
        ok: true,
        json: () =>
          Promise.resolve({
            timings: [{ ayah: 1, startMs: 0, endMs: 1000 }],
            words: [{ ayah: 1, word: 1, startMs: 0, endMs: 500 }],
          }),
      } as Response)
    );

    const key = await cacheSingleSurahTiming(
      LinkSource.QURAN_FOUNDATION,
      '7',
      1
    );
    expect(key).toBe('quran.foundation:7:1');

    vi.stubGlobal('fetch', vi.fn().mockRejectedValueOnce(new Error('offline')));
    await expect(
      cacheSingleSurahTiming(LinkSource.QURAN_FOUNDATION, '7', 2)
    ).resolves.toBeNull();
  });

  it('warms static scripture and layout assets into quran-data-v1 and skips cached entries', async () => {
    const store = new Map<string, Response>([
      ['/data/quran/warsh/ayah-map.json', new Response('{}')],
    ]);
    const put = vi.fn((url: string, response: Response) => {
      store.set(url, response);
      return Promise.resolve();
    });
    const match = vi.fn((url: string) => Promise.resolve(store.get(url)));
    const open = vi.fn().mockResolvedValue({ match, put });
    const fetchMock = vi.fn(() =>
      Promise.resolve(new Response('{"surah":1}', { status: 200 }))
    );

    vi.stubGlobal('caches', { open });
    vi.stubGlobal('fetch', fetchMock);

    await cacheOfflineFollowAlongAssets(Riwaya.Warsh, 1);
    expect(open).toHaveBeenCalledWith('quran-data-v1');
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock).toHaveBeenNthCalledWith(1, '/data/quran/warsh/1.json', {
      signal: undefined,
    });
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      '/data/mushaf/warsh/lines/1.json',
      {
        signal: undefined,
      }
    );
    expect(put).toHaveBeenCalledTimes(2);

    fetchMock.mockClear();
    put.mockClear();

    await cacheOfflineFollowAlongAssets(Riwaya.Hafs, 1);
    expect(fetchMock).toHaveBeenNthCalledWith(1, '/data/quran/1.json', {
      signal: undefined,
    });
    expect(fetchMock).toHaveBeenNthCalledWith(2, '/data/mushaf/lines/1.json', {
      signal: undefined,
    });
    expect(put).toHaveBeenCalledTimes(2);
  });
});
