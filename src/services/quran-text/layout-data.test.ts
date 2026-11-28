import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import type { SurahData } from './types';

const DIR = join(process.cwd(), 'public/data/mushaf');
const QURAN_DIR = join(process.cwd(), 'public/data/quran');

interface Manifest {
  sourceSha256: string;
  totals: {
    pages: number;
    lines: number;
    ayahs: number;
    words: number;
    markers: number;
  };
  files: Array<{
    surah: number;
    lines: number;
    words: number;
    markers: number;
    sha256: string;
  }>;
}

interface LinesFile {
  surah: number;
  lines: Array<{ page: number; line: number; words: [number, number][] }>;
}

const readManifest = (): Manifest =>
  JSON.parse(readFileSync(join(DIR, 'manifest.json'), 'utf8'));

describe('generated mushaf layout data', () => {
  it('has the expected totals', () => {
    const manifest = readManifest();

    expect(manifest.totals).toEqual({
      pages: 604,
      lines: 8820,
      ayahs: 6236,
      words: 77429,
      markers: 6236,
    });
    expect(manifest.files).toHaveLength(114);
    expect(manifest.sourceSha256).toMatch(/^[a-f0-9]{64}$/);
  });

  it('covers every ayah word and marker exactly once', () => {
    const manifest = readManifest();
    const seenWords = new Set<string>();
    const seenMarkers = new Set<string>();
    let lines = 0;

    for (const file of manifest.files) {
      const data: LinesFile = JSON.parse(
        readFileSync(join(DIR, 'lines', `${file.surah}.json`), 'utf8')
      );
      const quran: SurahData = JSON.parse(
        readFileSync(join(QURAN_DIR, `${file.surah}.json`), 'utf8')
      );

      expect(data.surah).toBe(file.surah);

      for (const line of data.lines) {
        lines++;
        for (const [ayah, ordinal] of line.words) {
          const key = `${file.surah}:${ayah}`;
          const ayahData = quran.ayahs[ayah - 1];
          expect(ayahData).toBeDefined();

          if (ordinal === 0) {
            seenMarkers.add(key);
          } else {
            seenWords.add(`${key}:${ordinal}`);
            expect(ordinal).toBeGreaterThan(0);
            expect(ordinal).toBeLessThanOrEqual(ayahData.w - ayahData.b);
          }
        }
      }
    }

    expect(lines).toBe(8820);
    expect(seenWords.size).toBe(77429);
    expect(seenMarkers.size).toBe(6236);
  }, 20_000);
});
