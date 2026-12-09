import type { QuranLineChar, QuranLineWord } from '@/components/quran-line';
import type { WordState } from '@/services/follow-along';
import { ayahWordChars } from '@/services/quran-text/rules';
import type { AyahData, SurahData } from '@/services/quran-text/types';
import type { Riwaya } from '@/types';

/** `[ayah, ordinal]`; ordinal 1..n is a QF word, 0 is the ayah marker. */
export type MushafLineRef = [ayah: number, ordinal: number];

export interface MushafLine {
  page: number;
  line: number;
  words: MushafLineRef[];
}

export interface SurahLines {
  surah: number;
  lines: MushafLine[];
}

export interface SurahLineIndex {
  lines: MushafLine[];
  byAyah: Map<number, { layoutCount: number; lineIndexes: number[] }>;
}

export const LINES_PATH = '/data/mushaf/lines';
export const WARSH_LINES_PATH = '/data/mushaf/warsh/lines';

const isRef = (value: unknown): value is MushafLineRef =>
  Array.isArray(value) &&
  value.length === 2 &&
  Number.isInteger(value[0]) &&
  Number.isInteger(value[1]);

const isSurahLines = (value: unknown, surah: number): value is SurahLines => {
  if (!value || typeof value !== 'object') return false;
  const data = value as Partial<SurahLines>;

  return (
    data.surah === surah &&
    Array.isArray(data.lines) &&
    data.lines.every(
      (line) =>
        line != null &&
        Number.isInteger(line.page) &&
        Number.isInteger(line.line) &&
        Array.isArray(line.words) &&
        line.words.every((ref) => isRef(ref))
    )
  );
};

/** One surah's printed lines, lazy like `loadSurah`. */
export async function loadSurahLines(
  surah: number,
  options: { signal?: AbortSignal; basePath?: string } = {}
): Promise<SurahLines> {
  const basePath = options.basePath ?? LINES_PATH;
  const response = await fetch(`${basePath}/${surah}.json`, {
    signal: options.signal,
  });
  if (!response.ok) {
    throw new Error(`lines ${surah}: HTTP ${response.status}`);
  }
  const data: unknown = await response.json();
  if (!isSurahLines(data, surah)) {
    throw new Error(`lines ${surah}: invalid payload`);
  }
  return data;
}

/** Index one surah so the panel can find an ayah's lines and QF word count. */
export function indexLines(data: SurahLines): SurahLineIndex {
  const byAyah = new Map<
    number,
    { layoutCount: number; lineIndexes: number[] }
  >();

  for (const [lineIndex, line] of data.lines.entries()) {
    for (const [ayah, ordinal] of line.words) {
      if (ordinal <= 0) continue;
      const entry = byAyah.get(ayah) ?? { layoutCount: 0, lineIndexes: [] };
      entry.layoutCount = Math.max(entry.layoutCount, ordinal);
      if (!entry.lineIndexes.includes(lineIndex)) {
        entry.lineIndexes.push(lineIndex);
      }
      byAyah.set(ayah, entry);
    }
  }

  return { lines: data.lines, byAyah };
}

/**
 * The stored indices one QF word covers. Equal counts are one-to-one; when QF
 * merges words they are distributed in order and the last word absorbs the
 * remainder (37:130 is the only case today).
 */
export function ordinalRange(
  ayah: AyahData,
  layoutCount: number,
  ordinal: number
): [number, number] {
  const providerWords = ayah.w - ayah.b;
  const start =
    ayah.b + Math.floor(((ordinal - 1) * providerWords) / layoutCount) + 1;
  const end = ayah.b + Math.floor((ordinal * providerWords) / layoutCount);
  return [start, end];
}

/** Inverse of {@link ordinalRange}: a stored index maps to its QF word. */
export function storedToOrdinal(
  ayah: AyahData,
  layoutCount: number,
  stored: number
): number {
  const providerWords = ayah.w - ayah.b;
  if (providerWords <= 0 || layoutCount <= 0) return 1;
  const providerIndex = stored - ayah.b;
  return Math.min(
    layoutCount,
    Math.max(1, Math.ceil((providerIndex * layoutCount) / providerWords))
  );
}

/** The printed line holding an ayah's stored word, or its first line. */
export function lineAt(
  index: SurahLineIndex,
  surahData: SurahData,
  ayah: number,
  stored: number | null
): { line: MushafLine; lineIndex: number } | null {
  const entry = index.byAyah.get(ayah);
  const ayahData = surahData.ayahs[ayah - 1];
  if (!entry || !ayahData) return null;

  const ordinal =
    stored == null ? 1 : storedToOrdinal(ayahData, entry.layoutCount, stored);

  for (const lineIndex of entry.lineIndexes) {
    const line = index.lines[lineIndex];
    if (
      line?.words.some(
        ([refAyah, refOrdinal]) => refAyah === ayah && refOrdinal === ordinal
      )
    ) {
      return { line, lineIndex };
    }
  }

  return null;
}

/**
 * Turn the active printed line into the same word list `QuranLine` already
 * renders. Text and tajweed still come from Tanzil; the layout only orders the
 * refs and places the markers.
 */
export function buildMushafLineWords({
  line,
  index,
  surahData,
  active,
  riwaya,
}: {
  line: MushafLine;
  index: SurahLineIndex;
  surahData: SurahData;
  active: { ayah: number; stored: number | null };
  riwaya?: Riwaya;
}): QuranLineWord[] | null {
  const activeAyahData = surahData.ayahs[active.ayah - 1];
  const activeEntry = index.byAyah.get(active.ayah);
  if (!activeAyahData || !activeEntry) return null;

  const activeOrdinal =
    active.stored == null
      ? null
      : storedToOrdinal(activeAyahData, activeEntry.layoutCount, active.stored);

  const activeIndex = line.words.findIndex(
    ([ayah, ordinal]) =>
      ayah === active.ayah &&
      (activeOrdinal == null ? ordinal > 0 : ordinal === activeOrdinal)
  );
  if (activeIndex === -1) return null;

  const charsByAyah = new Map<number, ReturnType<typeof ayahWordChars>>();
  const words: QuranLineWord[] = [];

  for (let wordIndex = 0; wordIndex < line.words.length; wordIndex++) {
    const [ayah, ordinal] = line.words[wordIndex];
    const state: WordState =
      wordIndex < activeIndex
        ? 'spoken'
        : wordIndex === activeIndex && activeOrdinal != null
          ? 'current'
          : 'upcoming';

    if (ordinal === 0) {
      words.push({
        id: `m-${ayah}`,
        chars: [],
        markerNumber: ayah,
        state,
      });
      continue;
    }

    const ayahData = surahData.ayahs[ayah - 1];
    const entry = index.byAyah.get(ayah);
    if (!ayahData || !entry) return null;

    const [start, end] = ordinalRange(ayahData, entry.layoutCount, ordinal);

    let ayahWords = charsByAyah.get(ayah);
    if (!ayahWords) {
      ayahWords = ayahWordChars(ayahData, riwaya);
      charsByAyah.set(ayah, ayahWords);
    }

    const parts = ayahWords.slice(start - 1, end);
    if (parts.length === 0) return null;

    const chars: QuranLineChar[] = [];
    for (const [partIndex, part] of parts.entries()) {
      if (partIndex > 0) chars.push({ ch: ' ' });
      chars.push(...part.chars);
    }

    words.push({
      id: `${ayah}-${ordinal}`,
      chars,
      state,
    });
  }

  return words.length === line.words.length ? words : null;
}
