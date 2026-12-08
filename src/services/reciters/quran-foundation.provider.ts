import type { TahfeezSegment } from '@/types/tahfeez';

import { qfFetch } from './quran-foundation.client';

/** Raw word segments, shape varies by endpoint; parsed by the caller. */
export interface QfWordTimestamp {
  verse_key: string;
  segments?: unknown;
}

export interface QfChapterReciter {
  id: number;
  name: string;
}

export type QfTimestampSegment = [
  wordIndex: number,
  startMs: number,
  endMs: number,
];

export interface QfVerseTimestamp {
  verse_key: string;
  timestamp_from: number;
  timestamp_to: number;
  duration: number;
  segments?: QfTimestampSegment[] | null;
}

export interface QfChapterAudioFileResponse {
  audio_file: {
    id: number;
    chapter_id: number;
    audio_url: string;
    timestamps?: QfVerseTimestamp[];
  };
}

export async function getChapterReciters(): Promise<QfChapterReciter[]> {
  const response = await qfFetch('/content/api/v4/resources/chapter_reciters');
  if (!response.ok)
    throw new Error(`chapter_reciters failed: ${response.status}`);
  const data: { reciters: QfChapterReciter[] } = await response.json();
  return data.reciters;
}

export async function getChapterAudioFile(
  chapterReciterId: number,
  chapterNumber: number
): Promise<QfChapterAudioFileResponse['audio_file']> {
  const response = await qfFetch(
    `/content/api/v4/chapter_recitations/${chapterReciterId}/${chapterNumber}?segments=true`
  );
  if (!response.ok)
    throw new Error(`chapter_recitations failed: ${response.status}`);
  const data: QfChapterAudioFileResponse = await response.json();
  return data.audio_file;
}

function toSegment(
  timestamp: QfVerseTimestamp,
  surah: number,
  audioSource: string
): TahfeezSegment {
  const [, ayahString] = timestamp.verse_key.split(':');
  return {
    surah,
    ayah: Number(ayahString),
    audioSource,
    startMs: timestamp.timestamp_from,
    endMs: timestamp.timestamp_to,
  };
}

/**
 * Returns ayah segments for one surah, or `null` when the reciter publishes
 * no timestamps (allowing the caller to fall back to Qurani.ai).
 */
export async function getSurahTahfeezSegments(
  chapterReciterId: number,
  chapterNumber: number
): Promise<TahfeezSegment[] | null> {
  const audioFile = await getChapterAudioFile(chapterReciterId, chapterNumber);
  if (!audioFile.timestamps || audioFile.timestamps.length === 0) {
    return null;
  }
  return audioFile.timestamps.map((timestamp) =>
    toSegment(timestamp, chapterNumber, audioFile.audio_url)
  );
}
