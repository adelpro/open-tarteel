import {
  getChapterAudioFile,
  getSurahTahfeezSegments,
} from '@/services/reciters/quran-foundation.provider';
import type { Moshaf } from '@/types';

import type {
  AyahTiming,
  TimingProvider,
  WordTiming,
  WordTimingProvider,
} from './types';
import { parseQuranFoundationWords } from './word-timings';

/**
 * Fetch ayah and word timings together in a single `chapter_recitations` call
 * so follow-along never consumes two OAuth-paced requests per surah.
 */
export async function getQuranFoundationTimingBundle(
  moshaf: Moshaf,
  surah: number
): Promise<{ timings: AyahTiming[]; words: WordTiming[] }> {
  const audioFile = await getChapterAudioFile(Number(moshaf.id), surah);
  const timestamps = audioFile.timestamps ?? [];
  const timings: AyahTiming[] = timestamps.map((timestamp) => {
    const [, ayahString] = timestamp.verse_key.split(':');
    return {
      ayah: Number(ayahString),
      startMs: timestamp.timestamp_from,
      endMs: timestamp.timestamp_to,
    };
  });
  return {
    timings,
    words: parseQuranFoundationWords(timestamps),
  };
}

export const quranFoundationTimings: TimingProvider = {
  async getSurahTimings(moshaf, surah): Promise<AyahTiming[]> {
    const segments = await getSurahTahfeezSegments(Number(moshaf.id), surah);
    if (!segments) return [];
    return segments.map((segment) => ({
      ayah: segment.ayah,
      startMs: segment.startMs,
      endMs: segment.endMs,
    }));
  },
};

/**
 * Per-word timings. A recitation without timestamps returns an empty list
 * rather than throwing, so the caller can fall back to ayah highlighting.
 */
export const quranFoundationWordTimings: WordTimingProvider = {
  async getSurahWordTimings(moshaf, surah) {
    const bundle = await getQuranFoundationTimingBundle(moshaf, surah);
    return bundle.words;
  },
};
