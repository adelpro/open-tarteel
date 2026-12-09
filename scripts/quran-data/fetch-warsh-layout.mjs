#!/usr/bin/env node
/**
 * Extract the printed Madina Warsh line layout from KFGQPC's own Word file.
 *
 * `UthmanicWarsh V21.docx` (inside `warsh-2.1.zip`) encodes every printed line
 * end as `<w:br/>` and every page end as `<w:br w:type="page"/>`. This script
 * turns those breaks into line membership; it carries no text. The app renders
 * the pinned QUD Warsh corpus and only reuses KFGQPC's line breaks.
 *
 * Output: data/sources/warsh-mushaf-layout.json
 *   { source, docxSha256, pages: [{ page, lines: [{ line, words: [[surah, ayah, ordinal]] }] }] }
 * `ordinal` is 1-based within the ayah; 0 marks its end marker. `line` is the
 * printed line on the page, counting surah header and basmala rows.
 *
 * Run with `--check` to verify the pinned digest without network access.
 * See docs/follow-along/warsh-data-blueprint.md.
 */

import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { inflateRawSync } from 'node:zlib';

import { EXPECTED_WARSH_LAYOUT, WARSH_LAYOUT } from './sources.mjs';

const WARSH_DIR = join(process.cwd(), 'public/data/quran/warsh');

const sha256 = (value) => createHash('sha256').update(value).digest('hex');

const fail = (message) => {
  throw new Error(message);
};

/** Read one member of a ZIP archive through its central directory. */
function unzipMember(archive, name) {
  let eocd = -1;
  for (let at = archive.length - 22; at >= 0; at--) {
    if (archive.readUInt32LE(at) === 0x06_05_4b_50) {
      eocd = at;
      break;
    }
  }
  if (eocd < 0) fail(`zip: no end of central directory (${name})`);

  const entries = archive.readUInt16LE(eocd + 10);
  let cursor = archive.readUInt32LE(eocd + 16);

  for (let index = 0; index < entries; index++) {
    if (archive.readUInt32LE(cursor) !== 0x02_01_4b_50) {
      fail(`zip: bad central directory entry ${index}`);
    }
    const method = archive.readUInt16LE(cursor + 10);
    const compressedSize = archive.readUInt32LE(cursor + 20);
    const nameLength = archive.readUInt16LE(cursor + 28);
    const extraLength = archive.readUInt16LE(cursor + 30);
    const commentLength = archive.readUInt16LE(cursor + 32);
    const localOffset = archive.readUInt32LE(cursor + 42);
    const entryName = archive.toString(
      'utf8',
      cursor + 46,
      cursor + 46 + nameLength
    );

    if (entryName === name) {
      if (archive.readUInt32LE(localOffset) !== 0x04_03_4b_50) {
        fail(`zip: bad local header for ${name}`);
      }
      const start =
        localOffset +
        30 +
        archive.readUInt16LE(localOffset + 26) +
        archive.readUInt16LE(localOffset + 28);
      const data = archive.subarray(start, start + compressedSize);
      if (method === 0) return Buffer.from(data);
      if (method === 8) return inflateRawSync(data);
      fail(`zip: unsupported compression ${method} for ${name}`);
    }

    cursor += 46 + nameLength + extraLength + commentLength;
  }

  return fail(`zip: member not found: ${name}`);
}

const decodeXml = (value) =>
  value
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&apos;', "'")
    .replaceAll('&amp;', '&');

const PARAGRAPH = /<w:p(?=[\s>])[^>]*>([\s\S]*?)<\/w:p>/g;
const RUN_PART =
  /<w:t(?=[\s>])[^>]*>([^<]*)<\/w:t>|<w:br(?=[\s/>])([^>]*)\/?>/g;
const DIGITS = /[٠-٩]/u;

/**
 * Pages of printed rows: `{ kind, surah, text }`. `kind` is `header`,
 * `basmala` or `ayahs`; the row index on the page is the printed line.
 */
function readPages(xml) {
  const pages = [[]];
  let surah = 0;

  for (const [, inner] of xml.matchAll(PARAGRAPH)) {
    const parts = [...inner.matchAll(RUN_PART)];
    const full = parts
      .map(([, text]) => (text == null ? '' : decodeXml(text)))
      .join('')
      .trim();
    const isHeader = full.startsWith('سُورَةُ');
    const isBasmala =
      full.startsWith('بِسْمِ') &&
      full.split(/\s+/u).length <= 5 &&
      !DIGITS.test(full);
    const kind = isHeader ? 'header' : isBasmala ? 'basmala' : 'ayahs';
    if (isHeader) surah++;

    let buffer = '';
    const flush = () => {
      const text = buffer.trim();
      if (text) pages.at(-1).push({ kind, surah, text });
      buffer = '';
    };

    for (const [, text, brAttributes] of parts) {
      if (text != null) {
        buffer += decodeXml(text);
      } else if (/w:type="page"/.test(brAttributes)) {
        flush();
        pages.push([]);
      } else {
        flush();
      }
    }
    flush();
  }

  return pages;
}

const ARABIC_DIGITS = '٠١٢٣٤٥٦٧٨٩';
const toNumber = (value) =>
  Number([...value].map((digit) => ARABIC_DIGITS.indexOf(digit)).join(''));
const ORNAMENT = /^[۞۩]+$/u;
const MARKER = /^[٠-٩]+$/u;
const TRAILING_MARKER = /^(.+?)([٠-٩]+)$/u;

/** Turn printed rows into `[surah, ayah, ordinal]` refs and per-ayah words. */
function buildLayout(pages) {
  const out = [];
  const ayahWords = new Map();
  let currentSurah = 0;
  let ayah = 1;
  let ordinal = 0;

  const closeAyah = (surah, references, number, page, line) => {
    if (number !== ayah) {
      fail(`${page}:${line}: marker ${number}, expected ${surah}:${ayah}`);
    }
    references.push([surah, ayah, 0]);
    ayah++;
    ordinal = 0;
  };

  const addWord = (surah, references, text) => {
    ordinal++;
    references.push([surah, ayah, ordinal]);
    const key = `${surah}:${ayah}`;
    const list = ayahWords.get(key) ?? [];
    list.push(text);
    ayahWords.set(key, list);
  };

  for (const [pageIndex, rows] of pages.entries()) {
    const page = pageIndex + 1;
    const lines = [];

    for (const [rowIndex, row] of rows.entries()) {
      if (row.kind !== 'ayahs') continue;
      const line = rowIndex + 1;
      if (row.surah !== currentSurah) {
        currentSurah = row.surah;
        ayah = 1;
        ordinal = 0;
      }

      const references = [];
      for (const token of row.text.split(/\s+/u)) {
        if (!token || ORNAMENT.test(token)) continue;
        if (MARKER.test(token)) {
          closeAyah(row.surah, references, toNumber(token), page, line);
          continue;
        }
        const trailing = TRAILING_MARKER.exec(token);
        if (trailing) {
          if (!ORNAMENT.test(trailing[1])) {
            addWord(row.surah, references, trailing[1]);
          }
          closeAyah(row.surah, references, toNumber(trailing[2]), page, line);
          continue;
        }
        addWord(row.surah, references, token);
      }

      if (references.length === 0) fail(`${page}:${line}: empty printed line`);
      lines.push({ line, words: references });
    }

    out.push({ page, lines });
  }

  return { pages: out, ayahWords };
}

const letters = (value) =>
  value.replace(/[^\u0621-\u063A\u0641-\u064A\u0671\u06D2]/gu, '');

async function validate(rawPages, layout) {
  const { pages, ayahWords } = layout;

  if (rawPages.length !== EXPECTED_WARSH_LAYOUT.pages) {
    fail(
      `pages: expected ${EXPECTED_WARSH_LAYOUT.pages}, got ${rawPages.length}`
    );
  }
  for (const [index, rows] of rawPages.entries()) {
    const expected = index < 2 ? 8 : 15;
    if (rows.length !== expected) {
      fail(`page ${index + 1}: ${rows.length} rows, expected ${expected}`);
    }
  }

  let lines = 0;
  let words = 0;
  let markers = 0;
  const ayahs = new Set();
  const surahs = new Set();

  for (const page of pages) {
    for (const line of page.lines) {
      lines++;
      const lineSurahs = new Set(line.words.map(([surah]) => surah));
      if (lineSurahs.size !== 1) {
        fail(`${page.page}:${line.line}: mixes surahs ${[...lineSurahs]}`);
      }
      for (const [surah, ayah, ordinal] of line.words) {
        surahs.add(surah);
        ayahs.add(`${surah}:${ayah}`);
        if (ordinal === 0) markers++;
        else words++;
      }
    }
  }

  for (const [label, actual, expected] of [
    ['lines', lines, EXPECTED_WARSH_LAYOUT.lines],
    ['ayahs', ayahs.size, EXPECTED_WARSH_LAYOUT.ayahs],
    ['words', words, EXPECTED_WARSH_LAYOUT.words],
    ['markers', markers, EXPECTED_WARSH_LAYOUT.markers],
    ['surahs', surahs.size, 114],
  ]) {
    if (actual !== expected) {
      fail(`${label}: expected ${expected}, got ${actual}`);
    }
  }

  for (let surah = 1; surah <= 114; surah++) {
    const data = JSON.parse(
      await readFile(join(WARSH_DIR, `${surah}.json`), 'utf8')
    );
    for (const [index, ayah] of data.ayahs.entries()) {
      const key = `${surah}:${index + 1}`;
      const docx = ayahWords.get(key);
      if (!docx) fail(`${key}: missing from layout`);
      const corpus = ayah.t.split(' ');
      if (docx.length !== corpus.length || docx.length !== ayah.w) {
        fail(`${key}: ${docx.length} layout words, ${corpus.length} corpus`);
      }
      if (letters(docx.join(' ')) !== letters(ayah.t)) {
        fail(`${key}: letters differ from the corpus`);
      }
    }
  }
}

function render(pages) {
  const body = pages.map((page) => JSON.stringify(page)).join(',\n');
  return (
    `{"source":${JSON.stringify(WARSH_LAYOUT.docxMember)},` +
    `"docxSha256":${JSON.stringify(WARSH_LAYOUT.docxSha256)},` +
    `"pages":[\n${body}\n]}\n`
  );
}

async function main() {
  if (process.argv.includes('--check')) {
    let payload;
    try {
      payload = await readFile(WARSH_LAYOUT.path);
    } catch {
      fail(`${WARSH_LAYOUT.path}: missing; run yarn data:fetch:warsh-layout`);
    }
    const digest = sha256(payload);
    if (digest !== WARSH_LAYOUT.sha256) {
      fail(
        `${WARSH_LAYOUT.id}: hash mismatch\n` +
          `  expected ${WARSH_LAYOUT.sha256}\n  received ${digest}\n` +
          `  run: yarn data:fetch:warsh-layout`
      );
    }
    console.log(`ok: ${WARSH_LAYOUT.id} ${payload.length} bytes ${digest}`);
    return;
  }

  const response = await fetch(WARSH_LAYOUT.zipUrl);
  if (!response.ok) fail(`${WARSH_LAYOUT.zipUrl}: HTTP ${response.status}`);
  const zip = Buffer.from(await response.arrayBuffer());
  const zipDigest = sha256(zip);
  if (zipDigest !== WARSH_LAYOUT.zipSha256) {
    fail(`zip: expected ${WARSH_LAYOUT.zipSha256}, got ${zipDigest}`);
  }

  const docx = unzipMember(zip, WARSH_LAYOUT.docxMember);
  const docxDigest = sha256(docx);
  if (docxDigest !== WARSH_LAYOUT.docxSha256) {
    fail(`docx: expected ${WARSH_LAYOUT.docxSha256}, got ${docxDigest}`);
  }

  const xml = unzipMember(docx, 'word/document.xml').toString('utf8');
  const rawPages = readPages(xml);
  const layout = buildLayout(rawPages);
  await validate(rawPages, layout);

  const payload = render(layout.pages);
  const digest = sha256(payload);
  await mkdir(dirname(WARSH_LAYOUT.path), { recursive: true });
  await writeFile(WARSH_LAYOUT.path, payload);

  console.log(
    `wrote ${WARSH_LAYOUT.path}: ${layout.pages.length} pages, ` +
      `${EXPECTED_WARSH_LAYOUT.lines} lines, ${EXPECTED_WARSH_LAYOUT.words} words, ` +
      `${EXPECTED_WARSH_LAYOUT.markers} markers`
  );
  console.log(`sha256 ${digest}`);
  console.log(
    'pin this digest in scripts/quran-data/sources.mjs (WARSH_LAYOUT.sha256)'
  );
}

main().catch((error) => {
  console.error(`fetch-warsh-layout failed: ${error.message}`);
  process.exit(1);
});
