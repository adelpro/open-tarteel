#!/usr/bin/env node
/**
 * Build public/data/quran/warsh from the pinned QUD word corpus.
 *
 * Output per surah: { surah, ayahs: [{ t, w, b, r }] } — same shape as the
 * Hafs bundle. The Warsh corpus has no basmala inside ayah 1, so b is always 0.
 * No tajweed annotations ship yet, so r is always empty.
 */

import { createHash } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { EXPECTED_WARSH, WARSH_OUTPUT_DIR, WARSH_TEXT } from './sources.mjs';

const sha256 = (value) => createHash('sha256').update(value).digest('hex');

const fail = (message) => {
  throw new Error(message);
};

export const buildWarsh = async () => {
  const buffer = await readFile(WARSH_TEXT.path);
  const digest = sha256(buffer);
  if (digest !== WARSH_TEXT.sha256) {
    fail(
      `${WARSH_TEXT.id}: ${WARSH_TEXT.path} does not match the pinned hash\n` +
        `  expected ${WARSH_TEXT.sha256}\n  received ${digest}\n` +
        `  run: yarn data:fetch:warsh`
    );
  }

  const records = Object.values(JSON.parse(buffer.toString('utf8')));
  if (!records.length) fail('warsh corpus is empty');

  const bySurah = new Map();
  for (const record of records) {
    const surah = Number(record.surah);
    const ayah = Number(record.ayah);
    if (!Number.isInteger(surah) || !Number.isInteger(ayah) || !record.text) {
      fail(`warsh corpus: bad word record ${JSON.stringify(record)}`);
    }
    const byAyah = bySurah.get(surah) ?? new Map();
    const words = byAyah.get(ayah) ?? [];
    words.push(record);
    byAyah.set(ayah, words);
    bySurah.set(surah, byAyah);
  }

  if (bySurah.size !== 114)
    fail(`warsh surahs: expected 114, got ${bySurah.size}`);

  await rm(WARSH_OUTPUT_DIR, { recursive: true, force: true });
  await mkdir(WARSH_OUTPUT_DIR, { recursive: true });

  const files = [];
  const mapping = {};
  const corpus = [];
  let verses = 0;
  let words = 0;

  for (let surah = 1; surah <= 114; surah++) {
    const byAyah = bySurah.get(surah);
    if (!byAyah) fail(`warsh surah ${surah}: no verses`);
    const ayahs = [];
    const numbers = [...byAyah.keys()].sort((a, b) => a - b);
    for (const ayah of numbers) {
      const list = byAyah.get(ayah).sort((a, b) => a.id - b.id);
      const text = list.map((word) => word.text).join(' ');
      if (list.some((word) => word.text.includes(' '))) {
        fail(`${surah}:${ayah}: word text contains a space`);
      }
      ayahs.push({ t: text, w: list.length, b: 0, r: [] });
      mapping[`${surah}:${ayah}`] = ayah;
      corpus.push(text);
      verses++;
      words += list.length;
    }

    const payload = `${JSON.stringify({ surah, ayahs })}\n`;
    await writeFile(join(WARSH_OUTPUT_DIR, `${surah}.json`), payload);
    files.push({
      surah,
      ayahs: ayahs.length,
      words: ayahs.reduce((total, ayah) => total + ayah.w, 0),
      sha256: sha256(payload),
    });
  }

  const mapPayload = `${JSON.stringify({ schema: 1, mapping }, null, 2)}\n`;
  await writeFile(join(WARSH_OUTPUT_DIR, 'ayah-map.json'), mapPayload);

  const manifest = {
    schema: 1,
    text: {
      name: 'King Fahd Warsh word corpus (QUD normalized)',
      url: WARSH_TEXT.url,
      sha256: WARSH_TEXT.sha256,
      verses: EXPECTED_WARSH.verses,
      words: EXPECTED_WARSH.words,
      license: 'upstream URL and license not recorded by QUD; see docs',
    },
    totals: {
      verses,
      words,
      basmalaWords: EXPECTED_WARSH.basmalaWords,
      mapKeys: Object.keys(mapping).length,
    },
    corpusSha256: sha256(corpus.join('\n')),
    files,
  };
  await writeFile(
    join(WARSH_OUTPUT_DIR, 'manifest.json'),
    `${JSON.stringify(manifest, null, 2)}\n`
  );

  for (const [label, actual, expected] of [
    ['verses', verses, EXPECTED_WARSH.verses],
    ['words', words, EXPECTED_WARSH.words],
    ['mapKeys', Object.keys(mapping).length, EXPECTED_WARSH.mapKeys],
  ]) {
    if (actual !== expected)
      fail(`${label}: expected ${expected}, got ${actual}`);
  }

  return { manifest, mapping };
};
