import type { LinkSource } from './link-source';
import type { Playlist } from './playlist';
import type { Riwaya } from './riwaya';

export type RecitationStyle = 'murattal' | 'mujawwad' | 'muallim';

export type Moshaf = {
  id: string;
  name: string;
  riwaya: Riwaya;
  server: string;
  surah_total: string;
  /** Compact source list for lazy playlist generation (e.g. MP3Quran). */
  surahIds?: string;
  /** Stable recitation code for timing endpoints (MP3Quran v4). */
  recitationCode?: string;
  /** Whether this specific moshaf has timing data. */
  hasTimings?: boolean;
  /** Optional recitation transmission path code (e.g. `azraq`, `asbahani`). */
  tariqCode?: string;
  /** Localized transmission path name from upstream when present. */
  tariqName?: string;
  /** Normalized Qur'anic recitation style (omitting editorial/archival buckets). */
  style?: RecitationStyle;
  /** Optional filename pattern from MP3Quran v4 (`{surah:03d}.mp3`). */
  audioFilePattern?: string;
  playlist: Playlist;
};

export type Reciter = {
  id: string;
  name: string;
  moshaf: Moshaf;
  source: LinkSource;
};
