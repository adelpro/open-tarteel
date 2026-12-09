#!/usr/bin/env node
/**
 * Verify the committed output against its manifest, without network access.
 *
 * Checks: per-file digests, totals, basmala counts, annotation bounds, corpus
 * digest, and the special ayat the alignment depends on. Exits non-zero on any
 * mismatch, so it can gate CI.
 */

import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import {
  EXPECTED,
  EXPECTED_LAYOUT,
  EXPECTED_WARSH,
  EXPECTED_WARSH_LAYOUT,
  LAYOUT,
  LAYOUT_OUTPUT_DIR,
  OUTPUT_DIR,
  WARSH_EULA,
  WARSH_FONT,
  WARSH_LAYOUT,
  WARSH_LAYOUT_OUTPUT_DIR,
  WARSH_OUTPUT_DIR,
  WARSH_TAJWEED,
  WARSH_TEXT,
} from './sources.mjs';

const sha256 = (value) => createHash('sha256').update(value).digest('hex');

const wordSpans = (text) => {
  const spans = [];
  let start = -1;
  for (let index = 0; index <= text.length; index++) {
    const isSpace = index === text.length || text[index] === ' ';
    if (!isSpace && start === -1) start = index;
    else if (isSpace && start !== -1) {
      spans.push([start, index]);
      start = -1;
    }
  }
  return spans;
};

const normalise = (value) =>
  value
    .replace(/[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/[^\u0621-\u064A]/g, '');

const BASMALA = ['بسم', 'الله', 'الرحمن', 'الرحيم'];

const failures = [];
const check = (label, actual, expected) => {
  if (actual !== expected) {
    failures.push(`${label}: expected ${expected}, got ${actual}`);
  }
};

const manifest = JSON.parse(
  await readFile(join(OUTPUT_DIR, 'manifest.json'), 'utf8')
);

let ayahs = 0;
let words = 0;
let basmalaWords = 0;
let surahsWithBasmala = 0;
let invalidRanges = 0;
const corpus = [];
const special = new Map([
  ['1:1', { w: 4, b: 0 }],
  ['9:1', { w: 9, b: 0 }],
  ['112:1', { w: 8, b: 4 }],
  ['2:181', { w: 13, b: 0 }],
  ['8:6', { w: 11, b: 0 }],
  ['13:37', { w: 19, b: 0 }],
  ['37:130', { w: 4, b: 0 }],
]);
const seenSpecial = new Set();
const ayahCounts = new Map();

for (const file of manifest.files) {
  const path = join(OUTPUT_DIR, `${file.surah}.json`);
  const payload = await readFile(path);
  check(`file ${file.surah} digest`, sha256(payload), file.sha256);

  const data = JSON.parse(payload.toString('utf8'));
  check(`file ${file.surah} surah`, data.surah, file.surah);
  check(`file ${file.surah} ayah count`, data.ayahs.length, file.ayahs);

  for (const [index, ayah] of data.ayahs.entries()) {
    const ayahNumber = index + 1;
    ayahs++;
    words += ayah.w;
    basmalaWords += ayah.b;

    const spans = wordSpans(ayah.t);
    if (spans.length !== ayah.w) {
      failures.push(
        `${file.surah}:${ayahNumber}: stored w=${ayah.w}, split=${spans.length}`
      );
    }

    const expectedBasmala =
      ayahNumber === 1 && file.surah !== 1 && file.surah !== 9
        ? spans
            .slice(0, 4)
            .map(([start, end]) => normalise(ayah.t.slice(start, end)))
            .every((word, index) => word === BASMALA[index])
          ? 4
          : 0
        : 0;
    if (expectedBasmala !== ayah.b) {
      failures.push(
        `${file.surah}:${ayahNumber}: stored b=${ayah.b}, detected=${expectedBasmala}`
      );
    }
    if (ayah.b === 4 && ayahNumber === 1) surahsWithBasmala++;

    for (const [, start, end] of ayah.r) {
      if (!(start >= 0 && end > start && end <= ayah.t.length)) {
        invalidRanges++;
      }
    }

    const key = `${file.surah}:${ayahNumber}`;
    ayahCounts.set(key, { w: ayah.w, b: ayah.b });
    if (special.has(key)) {
      seenSpecial.add(key);
      const want = special.get(key);
      if (ayah.w !== want.w || ayah.b !== want.b) {
        failures.push(
          `${key}: expected w=${want.w} b=${want.b}, got w=${ayah.w} b=${ayah.b}`
        );
      }
    }

    corpus.push(ayah.t);
  }
}

check('total ayahs', ayahs, EXPECTED.ayahs);
check('total words', words, EXPECTED.words);
check('basmala words', basmalaWords, EXPECTED.basmalaWords);
check('provider words', words - basmalaWords, EXPECTED.providerWords);
check('surahs with basmala', surahsWithBasmala, EXPECTED.surahsWithBasmala);
check('corpus digest', sha256(corpus.join('\n')), EXPECTED.corpusSha256);
check('invalid ranges', invalidRanges, 0);
check('special ayat seen', seenSpecial.size, special.size);
check('manifest ayahs', manifest.totals.ayahs, ayahs);
check('manifest words', manifest.totals.words, words);

/** Verify one committed 114-surah mushaf layout bundle against its corpus counts. */
const verifyLayout = async ({
  label,
  outputDir,
  expected,
  sourceSha256,
  countsByAyah,
}) => {
  const layoutManifest = JSON.parse(
    await readFile(join(dirname(outputDir), 'manifest.json'), 'utf8')
  );
  const seenLineWords = new Set();
  const seenLineMarkers = new Set();
  let lines = 0;
  let words = 0;
  let markers = 0;

  check(`${label} schema`, layoutManifest.schema, 1);
  check(`${label} source digest`, layoutManifest.sourceSha256, sourceSha256);
  check(`${label} files`, layoutManifest.files.length, 114);
  check(`${label} total pages`, layoutManifest.totals.pages, expected.pages);
  check(`${label} total lines`, layoutManifest.totals.lines, expected.lines);
  check(`${label} total ayahs`, layoutManifest.totals.ayahs, expected.ayahs);
  check(`${label} total words`, layoutManifest.totals.words, expected.words);
  check(
    `${label} total markers`,
    layoutManifest.totals.markers,
    expected.markers
  );

  for (const file of layoutManifest.files) {
    const payload = await readFile(join(outputDir, `${file.surah}.json`));
    check(`${label} file ${file.surah} digest`, sha256(payload), file.sha256);

    const data = JSON.parse(payload.toString('utf8'));
    check(`${label} file ${file.surah} surah`, data.surah, file.surah);
    check(`${label} file ${file.surah} lines`, data.lines.length, file.lines);

    let fileWords = 0;
    let fileMarkers = 0;

    for (const line of data.lines) {
      lines++;
      for (const [ayah, ordinal] of line.words) {
        const key = `${file.surah}:${ayah}`;
        const counts = countsByAyah.get(key);
        if (!counts) {
          failures.push(`${label} line for ${key}: unknown ayah`);
          continue;
        }

        if (ordinal === 0) {
          fileMarkers++;
          if (seenLineMarkers.has(key)) {
            failures.push(`${label} ${key}: duplicate marker`);
          }
          seenLineMarkers.add(key);
        } else {
          fileWords++;
          const wordKey = `${key}:${ordinal}`;
          if (seenLineWords.has(wordKey)) {
            failures.push(`${label} ${wordKey}: duplicate word`);
          }
          seenLineWords.add(wordKey);
          if (ordinal < 1 || ordinal > counts.w - counts.b) {
            failures.push(
              `${label} ${wordKey}: ordinal outside 1..${counts.w - counts.b}`
            );
          }
        }
      }
    }

    check(`${label} file ${file.surah} words`, fileWords, file.words);
    check(`${label} file ${file.surah} markers`, fileMarkers, file.markers);
    words += fileWords;
    markers += fileMarkers;
  }

  check(`${label} lines`, lines, expected.lines);
  check(`${label} words`, words, expected.words);
  check(`${label} markers`, markers, expected.markers);
  check(`${label} word refs`, seenLineWords.size, expected.words);
  check(`${label} marker refs`, seenLineMarkers.size, expected.markers);

  return { lines, words, markers, files: layoutManifest.files.length };
};

/* Printed mushaf lines, generated from the pinned Hafs layout source. */
const hafsLayout = await verifyLayout({
  label: 'layout',
  outputDir: LAYOUT_OUTPUT_DIR,
  expected: EXPECTED_LAYOUT,
  sourceSha256: LAYOUT.sha256,
  countsByAyah: ayahCounts,
});

/* Warsh text bundle, ayah map and the committed Warsh face. */
const warshManifest = JSON.parse(
  await readFile(join(WARSH_OUTPUT_DIR, 'manifest.json'), 'utf8')
);
check('warsh source digest', warshManifest.text.sha256, WARSH_TEXT.sha256);
check(
  'warsh tajweed source digest',
  warshManifest.tajweed?.sha256,
  WARSH_TAJWEED.sha256
);
check(
  'warsh tajweed canon digest',
  warshManifest.tajweed?.canonDigest,
  WARSH_TAJWEED.canonDigest
);
check('warsh tajweed tariq', warshManifest.tajweed?.tariq, WARSH_TAJWEED.tariq);
check('warsh tajweed blocked', warshManifest.tajweed?.blocked, 0);
check(
  'warsh tajweed annotated verses',
  warshManifest.tajweed?.annotatedVerses,
  EXPECTED_WARSH.annotatedVerses
);
check(
  'warsh tajweed annotations',
  warshManifest.tajweed?.annotations,
  EXPECTED_WARSH.annotations
);
check('warsh files', warshManifest.files.length, 114);
check('warsh verses', warshManifest.totals.verses, EXPECTED_WARSH.verses);
check('warsh words', warshManifest.totals.words, EXPECTED_WARSH.words);
check('warsh map keys', warshManifest.totals.mapKeys, EXPECTED_WARSH.mapKeys);
check('warsh basmala words', warshManifest.totals.basmalaWords, 0);

const warshAllowedRules = new Set(EXPECTED_WARSH.allowedRules);
const warshCorpus = [];
const warshAyahCounts = new Map();
let warshVerses = 0;
let warshWords = 0;
let warshAnnotatedVerses = 0;
let warshAnnotations = 0;
let warshInvalidRanges = 0;
let warshUnknownRules = 0;
for (const file of warshManifest.files) {
  const payload = await readFile(join(WARSH_OUTPUT_DIR, `${file.surah}.json`));
  check(`warsh file ${file.surah} digest`, sha256(payload), file.sha256);
  const data = JSON.parse(payload.toString('utf8'));
  check(`warsh file ${file.surah} surah`, data.surah, file.surah);
  check(`warsh file ${file.surah} verses`, data.ayahs.length, file.ayahs);
  for (const [index, ayah] of data.ayahs.entries()) {
    warshAyahCounts.set(`${file.surah}:${index + 1}`, { w: ayah.w, b: ayah.b });
    check(`warsh ${file.surah}: b`, ayah.b, 0);
    check(`warsh ${file.surah}: w`, ayah.w, wordSpans(ayah.t).length);
    if (ayah.r.length > 0) warshAnnotatedVerses++;
    warshAnnotations += ayah.r.length;
    for (const [rule, start, end] of ayah.r) {
      if (!warshAllowedRules.has(rule)) warshUnknownRules++;
      if (
        !Number.isInteger(start) ||
        !Number.isInteger(end) ||
        start < 0 ||
        end <= start ||
        end > ayah.t.length
      ) {
        warshInvalidRanges++;
      }
    }
    warshCorpus.push(ayah.t);
    warshWords += ayah.w;
    warshVerses++;
  }
}
check(
  'warsh corpus digest',
  sha256(warshCorpus.join('\n')),
  warshManifest.corpusSha256
);
check('warsh counted verses', warshVerses, EXPECTED_WARSH.verses);
check('warsh counted words', warshWords, EXPECTED_WARSH.words);
check(
  'warsh counted annotated verses',
  warshAnnotatedVerses,
  EXPECTED_WARSH.annotatedVerses
);
check(
  'warsh counted annotations',
  warshAnnotations,
  EXPECTED_WARSH.annotations
);
check('warsh invalid ranges', warshInvalidRanges, 0);
check('warsh unknown rules', warshUnknownRules, 0);

const ayahMap = JSON.parse(
  await readFile(join(WARSH_OUTPUT_DIR, 'ayah-map.json'), 'utf8')
);
check('warsh map schema', ayahMap.schema, 1);
check(
  'warsh map size',
  Object.keys(ayahMap.mapping).length,
  EXPECTED_WARSH.mapKeys
);
for (const [key, value] of Object.entries(ayahMap.mapping)) {
  const ayah = Number(key.split(':')[1]);
  if (value !== ayah)
    failures.push(`warsh map ${key}: expected ${ayah}, got ${value}`);
}

/* Minimal TrueType cmap reader: format 4 and format 12 coverage. */
const fontCodepoints = (buffer) => {
  const tables = buffer.readUInt16BE(4);
  let cmap = -1;
  for (let index = 0; index < tables; index++) {
    const at = 12 + index * 16;
    if (buffer.toString('latin1', at, at + 4) === 'cmap') {
      cmap = buffer.readUInt32BE(at + 8);
      break;
    }
  }
  if (cmap < 0) throw new Error('KFGQPC Warsh: no cmap table');
  const count = buffer.readUInt16BE(cmap + 2);
  let sub = -1;
  for (let index = 0; index < count; index++) {
    const at = cmap + 4 + index * 8;
    const offset = cmap + buffer.readUInt32BE(at + 4);
    const format = buffer.readUInt16BE(offset);
    if (format === 4 || format === 12) {
      sub = offset;
      if (format === 12) break;
    }
  }
  if (sub < 0) throw new Error('KFGQPC Warsh: no supported cmap subtable');
  const points = new Set();
  const format = buffer.readUInt16BE(sub);
  if (format === 4) {
    const segments = buffer.readUInt16BE(sub + 6) / 2;
    const ends = sub + 14;
    const starts = ends + segments * 2 + 2;
    for (let index = 0; index < segments; index++) {
      const end = buffer.readUInt16BE(ends + index * 2);
      const start = buffer.readUInt16BE(starts + index * 2);
      if (end === 0xffff) continue;
      for (let code = start; code <= end; code++) points.add(code);
    }
  } else {
    const groups = buffer.readUInt32BE(sub + 12);
    for (let index = 0; index < groups; index++) {
      const at = sub + 16 + index * 12;
      const start = buffer.readUInt32BE(at);
      const end = buffer.readUInt32BE(at + 4);
      for (let code = start; code <= end; code++) points.add(code);
    }
  }
  return points;
};

const warshFontBuffer = await readFile(WARSH_FONT.path);
check('warsh font digest', sha256(warshFontBuffer), WARSH_FONT.sha256);
check(
  'warsh eula digest',
  sha256(await readFile(WARSH_EULA.path)),
  WARSH_EULA.sha256
);
const warshFont = fontCodepoints(warshFontBuffer);
const used = new Set();
for (const text of warshCorpus) {
  for (const char of text) {
    if (char !== ' ') used.add(char.codePointAt(0));
  }
}
const uncovered = [...used].filter((code) => !warshFont.has(code));
if (uncovered.length > 0) {
  failures.push(
    `KFGQPC Warsh font missing ${uncovered.length} codepoint(s): ` +
      uncovered
        .slice(0, 10)
        .map((code) => `U+${code.toString(16).toUpperCase()}`)
        .join(', ')
  );
}

const warshLayout = await verifyLayout({
  label: 'warsh layout',
  outputDir: WARSH_LAYOUT_OUTPUT_DIR,
  expected: EXPECTED_WARSH_LAYOUT,
  sourceSha256: WARSH_LAYOUT.sha256,
  countsByAyah: warshAyahCounts,
});

if (failures.length > 0) {
  console.error(`verify failed with ${failures.length} problem(s):`);
  for (const failure of failures.slice(0, 20)) console.error(`  ${failure}`);
  process.exit(1);
}

console.log(
  `ok: ${ayahs} ayahs, ${words} words, ${basmalaWords} basmala, ` +
    `${surahsWithBasmala} surahs with a prefix, ${manifest.files.length} files`
);
console.log(
  `ok: ${hafsLayout.lines} printed lines, ${hafsLayout.words} word refs, ` +
    `${hafsLayout.markers} markers, ${hafsLayout.files} files`
);
console.log(
  `ok: Warsh ${warshVerses} verses, ${warshWords} words, ` +
    `${warshAnnotations} tajweed annotations across ${warshAnnotatedVerses} verses, ` +
    `${warshManifest.totals.mapKeys} map keys, ${used.size} font codepoints covered`
);
console.log(
  `ok: Warsh ${warshLayout.lines} printed lines, ${warshLayout.words} word refs, ` +
    `${warshLayout.markers} markers, ${warshLayout.files} files`
);
