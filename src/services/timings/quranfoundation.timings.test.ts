import { beforeEach, describe, expect, it, vi } from 'vitest';

import * as provider from '@/services/reciters/quran-foundation.provider';
import { LinkSource, type Moshaf, Riwaya } from '@/types';

import { getSurahTimingBundle } from './index';

vi.mock('@/services/reciters/quran-foundation.provider', () => ({
  getChapterAudioFile: vi.fn(),
  getSurahTahfeezSegments: vi.fn(),
}));

describe('getSurahTimingBundle', () => {
  const moshaf: Moshaf = {
    id: '7',
    name: 'Al-Afasy',
    riwaya: Riwaya.Hafs,
    server: '',
    surah_total: '114',
    playlist: [],
  };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('fetches chapter_recitations once to return both ayah timings and word segments for QF', async () => {
    const getChapterAudioFileMock = vi.mocked(provider.getChapterAudioFile);
    getChapterAudioFileMock.mockResolvedValueOnce({
      id: 1,
      chapter_id: 1,
      audio_url: 'https://example.com/1.mp3',
      timestamps: [
        {
          verse_key: '1:1',
          timestamp_from: 0,
          timestamp_to: 5000,
          duration: 5000,
          segments: [
            [1, 0, 1200],
            [2, 1200, 5000],
          ],
        },
      ],
    });

    const bundle = await getSurahTimingBundle(
      LinkSource.QURAN_FOUNDATION,
      moshaf,
      1
    );

    expect(getChapterAudioFileMock).toHaveBeenCalledTimes(1);
    expect(getChapterAudioFileMock).toHaveBeenCalledWith(7, 1);
    expect(bundle).toEqual({
      timings: [{ ayah: 1, startMs: 0, endMs: 5000 }],
      words: [
        { ayah: 1, word: 1, startMs: 0, endMs: 1200 },
        { ayah: 1, word: 2, startMs: 1200, endMs: 5000 },
      ],
    });
  });
});
