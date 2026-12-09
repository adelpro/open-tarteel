import { WARSH_LINES_PATH } from '@/services/mushaf-lines';
import {
  offlineTimingKey,
  putOfflineTimings,
} from '@/services/offline/database';
import type { OfflineTimingRecord } from '@/services/offline/types';
import { type AyahTiming, type WordTiming } from '@/services/timings';
import { parseMp3quranV4PositionWords } from '@/services/timings/word-timings';
import { LinkSource, type Moshaf, Riwaya } from '@/types';

const RELEASES_URL = 'https://api.mp3quran.net/v4/timing-releases';
const FALLBACK_RELEASE = '2026.10.8';
const FALLBACK_BUNDLE_TEMPLATE =
  'https://cdn.mp3quran.net/timings/2026.10.8/recitations/{recitation_id}.json';
const QURAN_DATA_CACHE = 'quran-data-v1';

type TimingReleaseMeta = {
  release?: string;
  recitation_url_template?: string | null;
};

type RawSurahEntry = {
  ayah_timings?: { ayahs?: unknown };
  word_timings?: {
    alignment?: { text_source?: { edition?: unknown } };
    ayahs?: unknown;
  };
};

type RawBundle = {
  release?: unknown;
  surahs?: unknown;
};

function parseAyahTimingsArray(rows: unknown): AyahTiming[] {
  if (!Array.isArray(rows)) return [];
  const ayahs: AyahTiming[] = [];
  for (const row of rows) {
    if (!Array.isArray(row) || row.length < 3) continue;
    const [ayah, startMs, endMs] = row;
    if (
      typeof ayah !== 'number' ||
      !Number.isInteger(ayah) ||
      ayah < 1 ||
      typeof startMs !== 'number' ||
      !Number.isFinite(startMs) ||
      typeof endMs !== 'number' ||
      !Number.isFinite(endMs)
    ) {
      continue;
    }
    ayahs.push({ ayah, startMs, endMs });
  }
  return ayahs;
}

/**
 * Convert an immutable MP3Quran v4 CDN recitation bundle into per-surah
 * {@link OfflineTimingRecord} rows verified against the expected mushaf
 * text edition (`hafs` or `warsh`).
 */
export function parseMp3QuranV4TimingBundle(
  bundle: unknown,
  moshaf: Pick<Moshaf, 'id' | 'riwaya'>,
  source: LinkSource = LinkSource.MP3QURAN_V4
): OfflineTimingRecord[] {
  if (!bundle || typeof bundle !== 'object' || Array.isArray(bundle)) return [];
  const raw = bundle as RawBundle;
  if (
    !raw.surahs ||
    typeof raw.surahs !== 'object' ||
    Array.isArray(raw.surahs)
  ) {
    return [];
  }

  const expectedEdition = moshaf.riwaya === Riwaya.Warsh ? 'warsh' : 'hafs';
  const release = typeof raw.release === 'string' ? raw.release : undefined;
  const cachedAt = Date.now();
  const records: OfflineTimingRecord[] = [];

  for (const [surahKey, value] of Object.entries(raw.surahs)) {
    const surah = Number(surahKey);
    if (!Number.isInteger(surah) || surah < 1 || surah > 114) continue;
    if (!value || typeof value !== 'object' || Array.isArray(value)) continue;

    const entry = value as RawSurahEntry;
    const edition = entry.word_timings?.alignment?.text_source?.edition;
    if (typeof edition === 'string' && edition !== expectedEdition) {
      continue;
    }

    const words = parseMp3quranV4PositionWords(entry.word_timings?.ayahs);
    if (words.length === 0) continue;

    const timings = parseAyahTimingsArray(entry.ayah_timings?.ayahs);
    records.push({
      key: offlineTimingKey(source, moshaf.id, surah),
      source,
      moshafId: moshaf.id,
      surah,
      timings,
      words,
      ...(release ? { release } : {}),
      cachedAt,
    });
  }

  return records;
}

async function resolveLatestReleaseTemplate(
  signal?: AbortSignal
): Promise<{ release: string; template: string }> {
  try {
    const response = await fetch(RELEASES_URL, { signal });
    if (response.ok) {
      const payload = (await response.json()) as { data?: TimingReleaseMeta[] };
      const latest = payload.data?.[0];
      if (latest?.recitation_url_template) {
        return {
          release: latest.release ?? FALLBACK_RELEASE,
          template: latest.recitation_url_template,
        };
      }
    }
  } catch {
    // Fall back to pinned release template below.
  }

  return {
    release: FALLBACK_RELEASE,
    template: FALLBACK_BUNDLE_TEMPLATE,
  };
}

/**
 * Best-effort download and IndexedDB import of an entire MP3Quran v4
 * recitation's immutable timing bundle (1 CDN fetch for all 114 surahs).
 */
export async function cacheMp3QuranV4ReciterTimings(
  moshaf: Pick<Moshaf, 'id' | 'riwaya'>,
  signal?: AbortSignal
): Promise<string[]> {
  try {
    const { template } = await resolveLatestReleaseTemplate(signal);
    const bundleUrl = template.replace(
      '{recitation_id}',
      encodeURIComponent(moshaf.id)
    );
    const response = await fetch(bundleUrl, { mode: 'cors', signal });
    if (!response.ok) return [];

    const payload: unknown = await response.json();
    const records = parseMp3QuranV4TimingBundle(
      payload,
      moshaf,
      LinkSource.MP3QURAN_V4
    );
    if (records.length === 0) return [];

    const saved = await putOfflineTimings(records);
    return saved ? records.map((record) => record.key) : [];
  } catch {
    return [];
  }
}

/**
 * Best-effort cache of one surah's timing bundle from `/api/timings/...`
 * for single-surah downloads and Quran Foundation reciters.
 */
export async function cacheSingleSurahTiming(
  source: LinkSource,
  moshafId: string,
  surah: number,
  signal?: AbortSignal
): Promise<string | null> {
  if (!Number.isInteger(surah) || surah < 1 || surah > 114) return null;
  try {
    const response = await fetch(
      `/api/timings/${encodeURIComponent(source)}/${encodeURIComponent(
        moshafId
      )}/${surah}`,
      { signal }
    );
    if (!response.ok) return null;

    const payload = (await response.json()) as {
      timings?: AyahTiming[];
      words?: WordTiming[];
    };
    if (!Array.isArray(payload.words) || payload.words.length === 0) {
      return null;
    }

    const key = offlineTimingKey(source, moshafId, surah);
    const saved = await putOfflineTimings([
      {
        key,
        source,
        moshafId,
        surah,
        timings: Array.isArray(payload.timings) ? payload.timings : [],
        words: payload.words,
        cachedAt: Date.now(),
      },
    ]);
    return saved ? key : null;
  } catch {
    return null;
  }
}

/**
 * Best-effort pre-warm of static scripture JSON assets needed by FollowAlongPanel
 * so cold-start offline playback renders both verse text and line/ayah maps.
 */
export async function cacheOfflineFollowAlongAssets(
  riwaya: Riwaya | undefined,
  surah: number,
  signal?: AbortSignal
): Promise<void> {
  if (typeof caches === 'undefined') return;
  if (!Number.isInteger(surah) || surah < 1 || surah > 114) return;

  const urls =
    riwaya === Riwaya.Warsh
      ? [
          '/data/quran/warsh/ayah-map.json',
          `/data/quran/warsh/${surah}.json`,
          `${WARSH_LINES_PATH}/${surah}.json`,
        ]
      : [`/data/quran/${surah}.json`, `/data/mushaf/lines/${surah}.json`];

  try {
    const cache = await caches.open(QURAN_DATA_CACHE);
    for (const url of urls) {
      try {
        if (await cache.match(url)) continue;
        const response = await fetch(url, { signal });
        if (response.ok) {
          await cache.put(url, response);
        }
      } catch {
        // Static text warming is best-effort and must never fail audio downloads.
      }
    }
  } catch {
    // Ignore Cache Storage errors in restricted environments.
  }
}
