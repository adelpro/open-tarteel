#!/usr/bin/env node
/**
 * Fetch the Quran Foundation printed-line layout into a pinned source.
 *
 * The source says which words belong to each Madani mushaf line. It carries no
 * text: the app renders Tanzil characters and only reuses QF's line membership.
 *
 * Output: data/sources/mushaf-layout.json
 *   { api, pages: [{ page, lines: [{ line, words: [[surah, ayah, ordinal]] }] }] }
 * `ordinal` is 1-based among the ayah's word entries; 0 marks its end marker.
 *
 * Run with `--check` to verify the pinned digest without network access.
 * See docs/follow-along/mushaf-lines.md.
 */

import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { EXPECTED_LAYOUT, LAYOUT } from './sources.mjs';

const BASE =
  process.env.QURAN_FOUNDATION_PUBLIC_API_BASE ??
  'https://api.quran.com/api/v4';
const PAGE_COUNT = 604;
const CONCURRENCY = 8;
const WORD_FIELDS =
  'line_number,page_number,position,char_type_name,text_qpc_hafs';
const QURAN_DIR = join(process.cwd(), 'public/data/quran');

/** Count mismatches that are real, not orthographic. */
const COUNT_EXCEPTIONS = new Set(['37:130']);
const TEXT_EXCEPTIONS = new Set(['37:130', '12:39', '12:41']);

const sha256 = (value) => createHash('sha256').update(value).digest('hex');

const fail = (message) => {
  throw new Error(message);
};

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const normalise = (value) =>
  value
    .replace(/[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/[\u0621]/g, '')
    .replace(/[^\u0621-\u064A]/g, '');

async function fetchPage(page, attempt = 0) {
  const url =
    `${BASE}/verses/by_page/${page}?words=true&per_page=50` +
    `&word_fields=${WORD_FIELDS}`;
  const response = await fetch(url);

  if (!response.ok) {
    const retryable = response.status === 429 || response.status >= 500;
    if (retryable && attempt < 4) {
      await sleep(500 * (attempt + 1));
      return fetchPage(page, attempt + 1);
    }
    fail(`page ${page}: HTTP ${response.status}`);
  }

  return response.json();
}

async function fetchAllPages() {
  const pages = new Array(PAGE_COUNT);
  let next = 1;

  async function worker() {
    while (next <= PAGE_COUNT) {
      const page = next++;
      pages[page - 1] = await fetchPage(page);
    }
  }

  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  return pages;
}

/** One entry per QF word id; responses can repeat crossing words. */
function collectWords(pages) {
  const words = new Map();

  for (const [index, body] of pages.entries()) {
    const page = index + 1;

    for (const verse of body.verses ?? []) {
      const [surah, ayah] = String(verse.verse_key).split(':').map(Number);
      if (!Number.isInteger(surah) || !Number.isInteger(ayah)) {
        fail(`bad verse key: ${verse.verse_key}`);
      }

      for (const word of verse.words ?? []) {
        if (word.char_type_name !== 'word' && word.char_type_name !== 'end') {
          fail(
            `${verse.verse_key}: unexpected char type ${word.char_type_name}`
          );
        }
        if (
          !Number.isInteger(word.line_number) ||
          word.line_number < 1 ||
          word.line_number > 15
        ) {
          fail(
            `${verse.verse_key}: bad line ${word.line_number} on page ${page}`
          );
        }
        if (!Number.isFinite(word.position)) {
          fail(`${verse.verse_key}: bad position ${word.position}`);
        }

        const existing = words.get(word.id);
        if (existing) {
          if (
            existing.page !== page ||
            existing.line !== word.line_number ||
            existing.type !== word.char_type_name
          ) {
            fail(
              `duplicate word ${word.id}: ` +
                `${existing.page}/${existing.line}/${existing.type} vs ` +
                `${page}/${word.line_number}/${word.char_type_name}`
            );
          }
          continue;
        }

        // `word.page_number` is occasionally the page the verse was requested
        // from rather than the page it prints on. The response page is the
        // reliable one; the line number inside it is already page-local.
        words.set(word.id, {
          id: word.id,
          surah,
          ayah,
          page,
          line: word.line_number,
          position: word.position,
          type: word.char_type_name,
          text: word.text_qpc_hafs ?? '',
        });
      }
    }
  }

  return [...words.values()];
}

/** Assign each word its 1-based ordinal inside its ayah. */
function assignOrdinals(words) {
  const byAyah = new Map();

  for (const word of words) {
    const key = `${word.surah}:${word.ayah}`;
    const list = byAyah.get(key) ?? [];
    list.push(word);
    byAyah.set(key, list);
  }

  for (const list of byAyah.values()) {
    list.sort((a, b) => a.position - b.position || a.id - b.id);
    let ordinal = 0;
    for (const word of list) {
      if (word.type === 'word') {
        word.ordinal = ++ordinal;
      } else {
        word.ordinal = 0;
      }
    }
  }

  return byAyah;
}

/** Group references by page, then line, in reading order. */
function groupLines(words) {
  const pages = new Map();

  for (const word of words) {
    const lines = pages.get(word.page) ?? new Map();
    const references = lines.get(word.line) ?? [];
    references.push(word);
    lines.set(word.line, references);
    pages.set(word.page, lines);
  }

  const output = [];

  for (let page = 1; page <= PAGE_COUNT; page++) {
    const lines = pages.get(page);
    if (!lines) fail(`page ${page}: no words`);

    const ordered = [...lines.entries()]
      .sort(([a], [b]) => a - b)
      .map(([line, references]) => {
        references.sort(
          (a, b) =>
            a.surah - b.surah ||
            a.ayah - b.ayah ||
            (a.ordinal === 0 ? Number.MAX_SAFE_INTEGER : a.ordinal) -
              (b.ordinal === 0 ? Number.MAX_SAFE_INTEGER : b.ordinal)
        );

        const surahs = new Set(references.map((ref) => ref.surah));
        if (surahs.size > 1) {
          fail(
            `page ${page} line ${line}: mixes surahs ${[...surahs]} ` +
              `(${references
                .map((ref) => `${ref.surah}:${ref.ayah}#${ref.position}`)
                .join(' ')})`
          );
        }

        return {
          line,
          words: references.map((ref) => [ref.surah, ref.ayah, ref.ordinal]),
        };
      });

    if (ordered.length > 15) {
      fail(`page ${page}: ${ordered.length} lines`);
    }

    output.push({ page, lines: ordered });
  }

  return output;
}

async function validate(pages, byAyah) {
  if (pages.length !== EXPECTED_LAYOUT.pages) {
    fail(`pages: expected ${EXPECTED_LAYOUT.pages}, got ${pages.length}`);
  }

  const lineCount = pages.reduce((total, page) => total + page.lines.length, 0);
  if (lineCount !== EXPECTED_LAYOUT.lines) {
    fail(`lines: expected ${EXPECTED_LAYOUT.lines}, got ${lineCount}`);
  }

  let wordCount = 0;
  let markerCount = 0;
  for (const page of pages) {
    for (const line of page.lines) {
      for (const [, , ordinal] of line.words) {
        if (ordinal === 0) markerCount++;
        else wordCount++;
      }
    }
  }

  if (wordCount !== EXPECTED_LAYOUT.words) {
    fail(`words: expected ${EXPECTED_LAYOUT.words}, got ${wordCount}`);
  }
  if (markerCount !== EXPECTED_LAYOUT.markers) {
    fail(`markers: expected ${EXPECTED_LAYOUT.markers}, got ${markerCount}`);
  }
  if (byAyah.size !== EXPECTED_LAYOUT.ayahs) {
    fail(`ayahs: expected ${EXPECTED_LAYOUT.ayahs}, got ${byAyah.size}`);
  }

  const countMismatches = [];

  for (let surah = 1; surah <= 114; surah++) {
    const data = JSON.parse(
      await readFile(join(QURAN_DIR, `${surah}.json`), 'utf8')
    );

    for (const [index, ayah] of data.ayahs.entries()) {
      const key = `${surah}:${index + 1}`;
      const list = byAyah.get(key);
      if (!list) fail(`${key}: missing from layout`);

      const words = list.filter((word) => word.type === 'word');
      const expected = ayah.w - ayah.b;
      const keyCount = words.length;

      if (keyCount > expected) {
        fail(`${key}: ${keyCount} layout words > ${expected} Tanzil words`);
      }
      if (keyCount !== expected) {
        countMismatches.push(key);
        if (!COUNT_EXCEPTIONS.has(key)) {
          fail(`${key}: ${keyCount} layout words !== ${expected} Tanzil words`);
        }
      }

      if (!TEXT_EXCEPTIONS.has(key)) {
        const tanzil = ayah.t
          .split(' ')
          .slice(ayah.b)
          .map((word) => normalise(word));
        const qf = words.map((word) => normalise(word.text));
        if (qf.length !== tanzil.length) {
          fail(`${key}: cannot compare text, ${qf.length} vs ${tanzil.length}`);
        }
        for (let at = 0; at < qf.length; at++) {
          if (qf[at] !== tanzil[at]) {
            fail(`${key}:${at + 1}: QF ${qf[at]} !== Tanzil ${tanzil[at]}`);
          }
        }
      }
    }
  }

  const unexpected = countMismatches.filter(
    (key) => !COUNT_EXCEPTIONS.has(key)
  );
  if (unexpected.length > 0) {
    fail(`unexpected count mismatches: ${unexpected.join(', ')}`);
  }
}

function render(pages) {
  const body = pages.map((page) => JSON.stringify(page)).join(',\n');
  return `{"api":${JSON.stringify(BASE)},"pages":[\n${body}\n]}\n`;
}

async function main() {
  const check = process.argv.includes('--check');

  if (check) {
    let payload;
    try {
      payload = await readFile(LAYOUT.path);
    } catch {
      fail(`${LAYOUT.path}: missing; run yarn data:fetch:layout`);
    }
    const digest = sha256(payload);
    if (digest !== LAYOUT.sha256) {
      fail(
        `${LAYOUT.id}: hash mismatch\n` +
          `  expected ${LAYOUT.sha256}\n  received ${digest}\n` +
          `  run: yarn data:fetch:layout`
      );
    }
    console.log(`ok: ${LAYOUT.id} ${payload.length} bytes ${digest}`);
    return;
  }

  const generate = async () => {
    const responses = await fetchAllPages();
    const words = collectWords(responses);
    const byAyah = assignOrdinals(words);
    const pages = groupLines(words);
    await validate(pages, byAyah);
    return pages;
  };

  // The content API occasionally labels a verse with the page it was requested
  // from rather than the page it prints on. A second pass settles it; a real
  // data problem fails both passes.
  let pages;
  try {
    pages = await generate();
  } catch (error) {
    console.warn(`first pass failed: ${error.message}`);
    console.warn('retrying once');
    pages = await generate();
  }

  const payload = render(pages);
  const digest = sha256(payload);

  await mkdir(dirname(LAYOUT.path), { recursive: true });
  await writeFile(LAYOUT.path, payload);

  console.log(
    `wrote ${LAYOUT.path}: ${pages.length} pages, ` +
      `${EXPECTED_LAYOUT.lines} lines, ${EXPECTED_LAYOUT.words} words, ` +
      `${EXPECTED_LAYOUT.markers} markers`
  );
  console.log(`sha256 ${digest}`);
  console.log(
    'pin this digest in scripts/quran-data/sources.mjs (LAYOUT.sha256)'
  );
  console.log('then run: yarn data:fetch:layout --check');
}

main().catch((error) => {
  console.error(`fetch-mushaf-layout failed: ${error.message}`);
  process.exit(1);
});
