import { isMp3QuranV4Enabled } from '@/services/reciters/flags';
import { LinkSource } from '@/types';

/**
 * Providers a user can turn on or off, in the order Settings and the filter
 * sheet list them. The two word-timing providers lead because they are the
 * defaults.
 */
export const PROVIDER_SOURCES: readonly LinkSource[] = [
  LinkSource.QURAN_FOUNDATION,
  ...(isMp3QuranV4Enabled() ? [LinkSource.MP3QURAN_V4] : []),
  LinkSource.MP3QURAN,
  LinkSource.ITQAN,
  LinkSource.QURANAI,
];
