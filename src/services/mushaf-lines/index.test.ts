import { afterEach, describe, expect, it, vi } from 'vitest';

import type { AyahData, SurahData } from '@/services/quran-text/types';

import {
  buildMushafLineWords,
  indexLines,
  lineAt,
  loadSurahLines,
  ordinalRange,
  storedToOrdinal,
  type SurahLines,
} from './index';

const ayah = (t: string, w: number, b: number): AyahData => ({
  t,
  w,
  b,
  r: [],
});

const fatiha: AyahData = ayah(
  'بِسْمِ ٱللَّهِ ٱلرَّحْمَٰنِ ٱلرَّحِيمِ الٓمٓ',
  5,
  4
);
const baqaraTwo: AyahData = ayah(
  'ذَٰلِكَ ٱلْكِتَٰبُ لَا رَيْبَ فِيهِ هُدًى لِّلْمُتَّقِينَ',
  7,
  0
);
const saffat: AyahData = ayah('سَلَٰمٌ عَلَىٰٓ إِلْ يَاسِينَ', 4, 0);

const saffatSurah: SurahData = {
  surah: 37,
  ayahs: Array.from({ length: 130 }, (_, index) =>
    index === 129 ? saffat : ayah('', 0, 0)
  ),
};

const surahTwo: SurahData = { surah: 2, ayahs: [fatiha, baqaraTwo] };

const lines: SurahLines = {
  surah: 2,
  lines: [
    {
      page: 2,
      line: 1,
      words: [
        [1, 1],
        [1, 0],
        [2, 1],
        [2, 2],
      ],
    },
    {
      page: 2,
      line: 2,
      words: [
        [2, 3],
        [2, 4],
        [2, 5],
        [2, 6],
        [2, 7],
      ],
    },
  ],
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('ordinalRange', () => {
  it('maps an ayah word to its stored index after the basmala', () => {
    expect(ordinalRange(fatiha, 1, 1)).toEqual([5, 5]);
  });

  it('merges the two Tanzil words in 37:130', () => {
    expect(ordinalRange(saffat, 3, 1)).toEqual([1, 1]);
    expect(ordinalRange(saffat, 3, 2)).toEqual([2, 2]);
    expect(ordinalRange(saffat, 3, 3)).toEqual([3, 4]);
  });

  it('keeps one-to-one ayat one-to-one', () => {
    expect(ordinalRange(baqaraTwo, 7, 7)).toEqual([7, 7]);
  });
});

describe('storedToOrdinal', () => {
  it('subtracts the basmala offset', () => {
    expect(storedToOrdinal(fatiha, 1, 5)).toBe(1);
  });

  it('maps both halves of a merged word to the merge', () => {
    expect(storedToOrdinal(saffat, 3, 3)).toBe(3);
    expect(storedToOrdinal(saffat, 3, 4)).toBe(3);
  });
});

describe('indexLines', () => {
  it('records the layout word count and the lines each ayah touches', () => {
    const index = indexLines(lines);

    expect(index.byAyah.get(1)).toEqual({
      layoutCount: 1,
      lineIndexes: [0],
    });
    expect(index.byAyah.get(2)).toEqual({
      layoutCount: 7,
      lineIndexes: [0, 1],
    });
  });
});

describe('lineAt', () => {
  it('finds the line holding the active stored word', () => {
    const found = lineAt(indexLines(lines), surahTwo, 2, 2);
    expect(found?.lineIndex).toBe(0);
    expect(found?.line.words).toContainEqual([2, 2]);
  });

  it('uses the first line of the ayah when no word is active yet', () => {
    expect(lineAt(indexLines(lines), surahTwo, 2, null)?.lineIndex).toBe(0);
  });

  it('follows a long ayah to its second printed line', () => {
    expect(lineAt(indexLines(lines), surahTwo, 2, 5)?.lineIndex).toBe(1);
  });

  it('returns null for an ayah the surah does not have', () => {
    expect(lineAt(indexLines(lines), surahTwo, 3, 1)).toBeNull();
  });
});

describe('buildMushafLineWords', () => {
  it('marks refs before the active word spoken and the rest upcoming', () => {
    const index = indexLines(lines);
    const rendered = buildMushafLineWords({
      line: lines.lines[0],
      index,
      surahData: surahTwo,
      active: { ayah: 2, stored: 2 },
    });

    expect(rendered?.map((word) => word.state)).toEqual([
      'spoken',
      'spoken',
      'spoken',
      'current',
    ]);
    expect(rendered?.[1]).toMatchObject({ markerNumber: 1 });
  });

  it('renders a marker that opens a line with the previous ayah number', () => {
    const index = indexLines(lines);
    const rendered = buildMushafLineWords({
      line: {
        page: 2,
        line: 3,
        words: [
          [1, 0],
          [2, 1],
        ],
      },
      index,
      surahData: surahTwo,
      active: { ayah: 2, stored: 1 },
    });

    expect(rendered?.[0]).toMatchObject({ markerNumber: 1 });
    expect(rendered?.[1]?.state).toBe('current');
  });

  it('renders a merged QF word as one word with a space', () => {
    const merged: SurahLines = {
      surah: 37,
      lines: [
        {
          page: 1,
          line: 1,
          words: [
            [130, 1],
            [130, 2],
            [130, 3],
            [130, 0],
          ],
        },
      ],
    };
    const index = indexLines(merged);
    const rendered = buildMushafLineWords({
      line: merged.lines[0],
      index,
      surahData: saffatSurah,
      active: { ayah: 130, stored: 4 },
    });

    const text = rendered?.[2]?.chars.map((char) => char.ch).join('');
    expect(text).toBe('إِلْ يَاسِينَ');
    expect(rendered?.[2]?.state).toBe('current');
  });

  it('returns null when the active ayah is not on the line', () => {
    const index = indexLines(lines);
    expect(
      buildMushafLineWords({
        line: lines.lines[0],
        index,
        surahData: surahTwo,
        active: { ayah: 3, stored: 1 },
      })
    ).toBeNull();
  });
});

describe('loadSurahLines', () => {
  it('loads the surah line file', async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      json: async () => lines,
    }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(loadSurahLines(2)).resolves.toEqual(lines);
    expect(fetchMock).toHaveBeenCalledWith('/data/mushaf/lines/2.json', {
      signal: undefined,
    });
  });

  it('rejects a missing file', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ ok: false, status: 404 }))
    );

    await expect(loadSurahLines(2)).rejects.toThrow('HTTP 404');
  });

  it('rejects a malformed payload', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ ok: true, json: async () => ({}) }))
    );

    await expect(loadSurahLines(2)).rejects.toThrow('invalid payload');
  });

  it('rejects a payload for another surah', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ ok: true, json: async () => lines }))
    );

    await expect(loadSurahLines(3)).rejects.toThrow('invalid payload');
  });
});
