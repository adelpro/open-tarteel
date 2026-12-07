#!/usr/bin/env node
/**
 * Build public/data/quran/warsh from the pinned QUD word corpus and pinned
 * Warsh (tariq al-Azraq) tajweed annotations.
 *
 * Output per surah: { surah, ayahs: [{ t, w, b, r }] } — same shape as the
 * Hafs bundle. The Warsh corpus has no basmala inside ayah 1, so b is always 0.
 * Tajweed annotations store raw rule IDs verified against the exact verse text.
 */

import { createHash } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import {
  EXPECTED_WARSH,
  WARSH_OUTPUT_DIR,
  WARSH_TAJWEED,
  WARSH_TEXT,
} from './sources.mjs';

const sha256 = (value) => createHash('sha256').update(value).digest('hex');

const fail = (message) => {
  throw new Error(message);
};

export const buildWarsh = async () => {
  const [buffer, tajweedBuffer] = await Promise.all([
    readFile(WARSH_TEXT.path),
    readFile(WARSH_TAJWEED.path),
  ]);
  const digest = sha256(buffer);
  if (digest !== WARSH_TEXT.sha256) {
    fail(
      `${WARSH_TEXT.id}: ${WARSH_TEXT.path} does not match the pinned hash\n` +
        `  expected ${WARSH_TEXT.sha256}\n  received ${digest}\n` +
        `  run: yarn data:fetch:warsh`
    );
  }
  const tajweedDigest = sha256(tajweedBuffer);
  if (tajweedDigest !== WARSH_TAJWEED.sha256) {
    fail(
      `${WARSH_TAJWEED.id}: ${WARSH_TAJWEED.path} does not match the pinned hash\n` +
        `  expected ${WARSH_TAJWEED.sha256}\n  received ${tajweedDigest}\n` +
        `  run: yarn data:generate:warsh-tajweed`
    );
  }

  const tajweedData = JSON.parse(tajweedBuffer.toString('utf8'));
  if (tajweedData.textSha256 !== WARSH_TEXT.sha256) {
    fail(
      `warsh tajweed textSha256 mismatch: expected ${WARSH_TEXT.sha256}, got ${tajweedData.textSha256}`
    );
  }
  if (tajweedData.canonDigest !== WARSH_TAJWEED.canonDigest) {
    fail(
      `warsh tajweed canonDigest mismatch: expected ${WARSH_TAJWEED.canonDigest}, got ${tajweedData.canonDigest}`
    );
  }
  if (!Array.isArray(tajweedData.blocked) || tajweedData.blocked.length !== 0) {
    fail(
      `warsh tajweed has ${tajweedData.blocked?.length ?? 'invalid'} blocked verses`
    );
  }

  const allowedRules = new Set(EXPECTED_WARSH.allowedRules);
  const annotationsByKey = new Map();
  for (const verse of tajweedData.verses ?? []) {
    annotationsByKey.set(
      `${verse.surah}:${verse.ayah}`,
      verse.annotations ?? []
    );
  }
  if (annotationsByKey.size !== EXPECTED_WARSH.verses) {
    fail(
      `warsh tajweed verses: expected ${EXPECTED_WARSH.verses}, got ${annotationsByKey.size}`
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
  let annotations = 0;
  let annotatedVerses = 0;

  for (let surah = 1; surah <= 114; surah++) {
    const byAyah = bySurah.get(surah);
    if (!byAyah) fail(`warsh surah ${surah}: no verses`);
    const ayahs = [];
    const numbers = [...byAyah.keys()].sort((a, b) => a - b);
    for (const ayah of numbers) {
      const list = byByAyahSort(byAyah.get(ayah));
      const text = list.map((word) => word.text).join(' ');
      if (list.some((word) => word.text.includes(' '))) {
        fail(`${surah}:${ayah}: word text contains a space`);
      }
      const key = `${surah}:${ayah}`;
      const rules = annotationsByKey.get(key);
      if (!Array.isArray(rules)) {
        fail(`warsh tajweed missing verse ${key}`);
      }
      for (const entry of rules) {
        if (!Array.isArray(entry) || entry.length !== 3) {
          fail(`${key}: invalid warsh tajweed entry ${JSON.stringify(entry)}`);
        }
        const [rule, start, end] = entry;
        if (!allowedRules.has(rule)) {
          fail(`${key}: unexpected warsh tajweed rule ${rule}`);
        }
        if (
          !Number.isInteger(start) ||
          !Number.isInteger(end) ||
          start < 0 ||
          end <= start ||
          end > text.length
        ) {
          fail(
            `${key}: out-of-range warsh tajweed [${start}, ${end}) for len=${text.length}`
          );
        }
      }
      if (rules.length > 0) annotatedVerses++;
      annotations += rules.length;
      ayahs.push({ t: text, w: list.length, b: 0, r: rules });
      mapping[key] = ayah;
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
      name: 'King Fahd Warsh word corpus (QUD normalized, tariq al-Azraq)',
      url: WARSH_TEXT.url,
      sha256: WARSH_TEXT.sha256,
      verses: EXPECTED_WARSH.verses,
      words: EXPECTED_WARSH.words,
      license: 'upstream URL and license not recorded by QUD; see docs',
    },
    tajweed: {
      generator: 'quranic-phonemizer',
      version: WARSH_TAJWEED.phonemizer,
      tariq: WARSH_TAJWEED.tariq,
      canonDigest: WARSH_TAJWEED.canonDigest,
      sha256: WARSH_TAJWEED.sha256,
      license: WARSH_TAJWEED.license,
      verses,
      annotatedVerses,
      annotations,
      blocked: 0,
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
    ['annotatedVerses', annotatedVerses, EXPECTED_WARSH.annotatedVerses],
    ['annotations', annotations, EXPECTED_WARSH.annotations],
  ]) {
    if (actual !== expected)
      fail(`${label}: expected ${expected}, got ${actual}`);
  }

  return { manifest, mapping };
};

const byByAyahSort = (list) => [...list].sort((a, b) => a.id - b.id);
