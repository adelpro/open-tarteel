# Printed Mushaf Line in Follow-Along — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Render the printed Madani mushaf line that contains the reciting word in the follow-along panel, replacing the per-ayah line while keeping the existing word states, tajweed colours, timing fallbacks, and Amiri text.

**Architecture:** A build-time script fetches the 604-page Quran Foundation line layout, validates it against the Tanzil corpus, pins a compact source, and emits one line file per surah. The panel loads that file with `loadSurah`, resolves the line containing the active word, and builds `QuranLineWord[]` from the existing Tanzil characters. Ayah markers switch to the Ayat Quran 2 font from `open-quran-view`.

**Tech Stack:** Next.js 16, React 19, TypeScript, Vitest, Node 22 scripts, Cloudflare Worker via OpenNext.

**Spec:** `docs/superpowers/specs/2026-11-28-mushaf-line-follow-along-design.md`

## Global Constraints

- Hafs only. The existing follow-along gates stay unchanged.
- Text and tajweed always come from `public/data/quran` (Tanzil). QF supplies line membership only.
- `data:build` output is deterministic: no timestamps, no clock-dependent ordering.
- Generated files are committed, like `public/data/quran`.
- Locales ar/en/de stay in sync.
- No new runtime network calls for layout.
- Markers use `Ayat Quran 2` (elharrak / FontSpace, freeware); no Quranpedia SVG.
- Player column max width is `max-w-lg` (512 px); mobile is full width.

## Review Focus

- An ayah that spans several printed lines: the rendered line must follow the active word across lines, not freeze on the ayah's first line.
- Ayah 1 of a basmala-prefixed surah: the first rendered word must be the ayah (`الم` for 2:1), never the basmala.
- 37:130: QF's single `إل ياسين` word must stay visible and become current when either Tanzil word is active.
- Missing or broken layout data: the panel must show the old ayah line, not blank or error.
- The longest line (16 refs) on a 320 px content width: it must shrink or justify without wrapping into two rows.

---

### Task 1: Fetch and pin the mushaf layout source

**Files:**

- Create: `scripts/quran-data/fetch-mushaf-layout.mjs`
- Create: `data/sources/mushaf-layout.json` (generated)
- Modify: `scripts/quran-data/sources.mjs`
- Modify: `package.json` (scripts)

**Interfaces:**

- Produces `LAYOUT = { id: 'mushaf-layout', api, path, sha256 }` in `sources.mjs`.
- Produces `EXPECTED_LAYOUT = { pages: 604, lines: 8820, ayahs: 6236, words: 77429, markers: 6236 }`.
- Source shape: `{ api: string, pages: [{ page: number, lines: [{ line: number, words: [surah, ayah, ordinal][] }] }] }`, where `ordinal === 0` is an ayah end marker.

- [ ] **Step 1: Write the fetch script**

Create `scripts/quran-data/fetch-mushaf-layout.mjs`. It must:

- resolve the base as `process.env.QURAN_FOUNDATION_PUBLIC_API_BASE ?? 'https://api.quran.com/api/v4'`;
- fetch pages 1..604 from `${base}/verses/by_page/${n}?words=true&per_page=50&word_fields=line_number,page_number,position,char_type_name,text_qpc_hafs` with 8 workers and up to 4 retries;
- collect words in a `Map<word.id, {surah, ayah, position, type, text, page, line}>` (dedupe by id, as `open-quran-view` does not);
- assign ordinals per ayah from the sorted `position` of `char_type_name === 'word'` entries, 1-based; markers get ordinal 0;
- group refs by `page_number`, then `line_number`, sorted ascending;
- reject any line containing two surahs;
- validate against `public/data/quran/{surah}.json`:
  - 604 pages, 8,820 lines, 6,236 ayat, 77,429 word refs, 6,236 marker refs;
  - every ayah 1..6236 present exactly once;
  - per-ayah QF word count `L` satisfies `L <= ayah.w - ayah.b`; the only `L !== ayah.w - ayah.b` is `37:130` (3 vs 4);
  - normalized letter audit: strip diacritics (`\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640`), unify `أإآٱ -> ا`, `ى -> ي`, `ؤ -> و`, `ئ -> ي`, drop `\u0621`, keep `\u0621-\u064A`; compare each ordinal's `text_qpc_hafs` to the matching Tanzil word. Allowed exceptions exactly `37:130`, `12:39`, `12:41`;
- write deterministic JSON, one page per line, sorted by page/line, ending with a newline;
- print `sha256` and byte size;
- support `--check`, which verifies the existing file against `LAYOUT.sha256` without fetching and exits non-zero on mismatch.

- [ ] **Step 2: Add the pinned source entry**

In `scripts/quran-data/sources.mjs` append:

```js
export const LAYOUT = {
  id: 'mushaf-layout',
  api: 'https://api.quran.com/api/v4',
  path: 'data/sources/mushaf-layout.json',
  sha256: 'FILL_AFTER_FIRST_FETCH',
};

export const EXPECTED_LAYOUT = {
  pages: 604,
  lines: 8820,
  ayahs: 6236,
  words: 77429,
  markers: 6236,
};

export const LAYOUT_OUTPUT_DIR = 'public/data/mushaf/lines';
```

Add to `package.json` scripts:

```json
"data:fetch:layout": "node scripts/quran-data/fetch-mushaf-layout.mjs"
```

- [ ] **Step 3: Generate the source and pin the digest**

Run: `yarn data:fetch:layout`

Expected: a printed digest and `data/sources/mushaf-layout.json` of roughly 1 MB. Replace `FILL_AFTER_FIRST_FETCH` with the printed digest.

- [ ] **Step 4: Verify the pin**

Run: `yarn data:fetch:layout --check`

Expected: `ok: mushaf-layout ...` and exit 0.

- [ ] **Step 5: Commit**

```bash
git add scripts/quran-data/fetch-mushaf-layout.mjs scripts/quran-data/sources.mjs data/sources/mushaf-layout.json package.json docs/superpowers/specs/2026-11-28-mushaf-line-follow-along-design.md
git commit -m "feat(data): fetch and pin the mushaf line layout"
```

---

### Task 2: Emit and verify per-surah line files

**Files:**

- Modify: `scripts/quran-data/build.mjs`
- Modify: `scripts/quran-data/verify.mjs`
- Create: `src/services/quran-text/layout-data.test.ts`
- Create: `public/data/mushaf/manifest.json` and `public/data/mushaf/lines/{1..114}.json` (generated)
- Modify: `.prettierignore`

**Interfaces:**

- Produces runtime file shape `{ surah: number, lines: [{ page: number, line: number, words: [ayah, ordinal][] }] }`.
- Produces `public/data/mushaf/manifest.json` with `{ schema: 1, sourceSha256, api, totals: { pages, lines, ayahs, words, markers }, files: [{ surah, lines, words, markers, sha256 }] }`.

- [ ] **Step 1: Write the failing data test**

Create `src/services/quran-text/layout-data.test.ts`:

```ts
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { SurahData } from './types';

const DIR = join(process.cwd(), 'public/data/mushaf');
const manifest = JSON.parse(readFileSync(join(DIR, 'manifest.json'), 'utf8'));

describe('generated mushaf layout data', () => {
  it('has the expected totals', () => {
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

  it('covers every ayah and marker exactly once', () => {
    const seenWords = new Set<string>();
    const seenMarkers = new Set<string>();
    let lines = 0;

    for (const file of manifest.files) {
      const data = JSON.parse(
        readFileSync(join(DIR, 'lines', `${file.surah}.json`), 'utf8')
      );
      const quran: SurahData = JSON.parse(
        readFileSync(
          join(process.cwd(), 'public/data/quran', `${file.surah}.json`),
          'utf8'
        )
      );
      for (const line of data.lines) {
        lines++;
        for (const [ayah, ordinal] of line.words) {
          const key = `${file.surah}:${ayah}`;
          if (ordinal === 0) {
            seenMarkers.add(key);
          } else {
            seenWords.add(`${key}:${ordinal}`);
            const a = quran.ayahs[ayah - 1];
            expect(ordinal).toBeLessThanOrEqual(a.w - a.b);
          }
        }
      }
    }

    expect(lines).toBe(8820);
    expect(seenMarkers.size).toBe(6236);
    expect(seenWords.size).toBe(77429);
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `yarn vitest run src/services/quran-text/layout-data.test.ts`

Expected: FAIL with `ENOENT` for `public/data/mushaf/manifest.json`.

- [ ] **Step 3: Emit the files in `build.mjs`**

After the Quran loop and before the final manifest write:

- read `LAYOUT.path`, verify `sha256 === LAYOUT.sha256` (fail with the pinned-vs-received message pattern used by `readSource`);
- parse and validate the source totals against `EXPECTED_LAYOUT`;
- build `bySurah: Map<number, { page, line, words }[]>`; assert each line has one surah;
- remove and recreate `LAYOUT_OUTPUT_DIR`;
- write `lines/{surah}.json` with `JSON.stringify({ surah, lines }) + '\n'`, compact;
- write `manifest.json` pretty-printed, sorted, with per-file `sha256`, `lines`, `words`, `markers`.

Add `public/data/mushaf` and `data/sources/mushaf-layout.json` to `.prettierignore` with the same comment style as `public/data/quran`.

- [ ] **Step 4: Run the build and the test**

Run: `yarn data:build && yarn vitest run src/services/quran-text/layout-data.test.ts`

Expected: PASS.

- [ ] **Step 5: Extend `verify.mjs`**

While the existing loop reads each Quran surah, collect `ayahCounts: Map<"s:a", { w, b }>`. Then, after the Quran checks:

- read `public/data/mushaf/manifest.json`;
- verify each file digest, surah number, line count, word count, marker count;
- assert each word ref's ordinal is `1..w-b` (allow 37:130), each marker ref is `0`, and every `(surah, ayah)` marker appears exactly once;
- assert totals `604 / 8820 / 6236 / 77429 / 6236`;
- push a single `ok: ... mushaf lines` line on success.

- [ ] **Step 6: Run verification**

Run: `yarn data:verify`

Expected: `ok:` lines for both Quran and mushaf lines, exit 0.

- [ ] **Step 7: Commit**

```bash
git add scripts/quran-data/build.mjs scripts/quran-data/verify.mjs src/services/quran-text/layout-data.test.ts public/data/mushaf .prettierignore
git commit -m "feat(data): emit per-surah mushaf lines"
```

---

### Task 3: Add the `mushaf-lines` service

**Files:**

- Create: `src/services/mushaf-lines/index.ts`
- Create: `src/services/mushaf-lines/index.test.ts`

**Interfaces:**

- Consumes: `AyahData`, `SurahData` from `@/services/quran-text/types`; `QuranLineWord` (type-only) from `@/components/quran-line`; `WordState` from `@/services/follow-along`.
- Produces:

```ts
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
export async function loadSurahLines(
  surah: number,
  options?: { signal?: AbortSignal; basePath?: string }
): Promise<SurahLines>;

export function indexLines(data: SurahLines): SurahLineIndex;

export function ordinalRange(
  ayah: AyahData,
  layoutCount: number,
  ordinal: number
): [number, number];

export function storedToOrdinal(
  ayah: AyahData,
  layoutCount: number,
  stored: number
): number;

export function lineAt(
  index: SurahLineIndex,
  surahData: SurahData,
  ayah: number,
  stored: number | null
): { line: MushafLine; lineIndex: number } | null;

export function buildMushafLineWords(args: {
  line: MushafLine;
  index: SurahLineIndex;
  surahData: SurahData;
  active: { ayah: number; stored: number | null };
}): QuranLineWord[] | null;
```

- [ ] **Step 1: Write the failing tests**

Create `src/services/mushaf-lines/index.test.ts` with:

- `ordinalRange`:
  - 2:1 (`w=5, b=4`, `layoutCount=1`, ordinal 1) → `[5, 5]`;
  - 37:130 (`w=4, b=0`, `layoutCount=3`) → ordinal 1 `[1,1]`, 2 `[2,2]`, 3 `[3,4]`;
  - 2:2 (`w=7, b=0`, `layoutCount=7`) → ordinal 7 `[7,7]`.
- `storedToOrdinal`: 2:1 stored 5 → 1; 37:130 stored 3 → 3, stored 4 → 3.
- `indexLines`: a surah fixture with two lines (`[[1,1],[1,0],[2,1],[2,2]]` and `[[2,3],[2,4],[2,5],[2,6],[2,7]]`) reports `layoutCount` 1 for ayah 1 and 7 for ayah 2.
- `lineAt`: with that index, active `{ayah: 2, stored: 2}` returns the first line; `stored: null` for ayah 2 returns the first line; unknown ayah returns null.
- `buildMushafLineWords`:
  - states: refs before the active ref `spoken`, active `current`, after `upcoming`;
  - the marker ref returns `markerNumber`;
  - marker that opens a line (`[[30,0],[31,1]]`) keeps its ayah number;
  - 37:130 merged word returns chars from stored 3 and 4 separated by one space;
  - returns null when the active ayah is not on the line.
- `loadSurahLines`: stub `fetch` returning a payload; assert the URL `/data/mushaf/lines/2.json`; reject on 404.

Use `ayah('...')` helpers built from `AyahData` literals with exact `t`, `w`, `b`.

- [ ] **Step 2: Run the tests to verify they fail**

Run: `yarn vitest run src/services/mushaf-lines/index.test.ts`

Expected: FAIL, module not found.

- [ ] **Step 3: Implement the service**

Algorithm notes the signatures and tests do not determine:

- `ordinalRange`: `start = b + floor(((ordinal - 1) * (w - b)) / L) + 1`, `end = b + floor((ordinal * (w - b)) / L)`.
- `storedToOrdinal`: `min(L, max(1, ceil(((stored - b) * L) / (w - b))))`.
- `indexLines`: `layoutCount` is the maximum ordinal seen for the ayah; `lineIndexes` are unique ascending indexes.
- `lineAt`: ordinal is 1 when `stored` is null; scan `lineIndexes` for the ref `[ayah, ordinal]`.
- `buildMushafLineWords`: cache `ayahWordChars` per ayah; marker refs (`ordinal === 0`) are `{ id: 'm-'+ayah, chars: [], markerNumber: ayah }`; word ids are `${ayah}-${ordinal}`; when a range spans several stored words, join their char arrays with one `{ ch: ' ' }`.
- `loadSurahLines`: fetch `${basePath ?? LINES_PATH}/${surah}.json`, throw `new Error('lines ' + surah + ': HTTP ' + status)` on failure.

- [ ] **Step 4: Run the tests to verify they pass**

Run: `yarn vitest run src/services/mushaf-lines/index.test.ts`

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/services/mushaf-lines
git commit -m "feat(follow-along): resolve printed mushaf lines"
```

---

### Task 4: Replace the Quranpedia marker with the Ayat Quran 2 font

**Files:**

- Create: `public/fonts/ayat-quran-2.ttf` (copy from `open-quran-view`)
- Modify: `src/components/quran-line.tsx`
- Modify: `src/components/follow-along.module.css`
- Modify: `src/components/quran-line.test.tsx`
- Delete: `src/components/ayah-marker.tsx`, `src/components/ayah-marker.test.tsx`, `public/ayah-marker.svg`

**Interfaces:**

- `QuranLineWord.markerNumber` keeps its meaning; rendering changes only.
- CSS adds `@font-face { font-family: 'AyatMarker'; ... }` and `.marker`.

- [ ] **Step 1: Copy the font**

```bash
mkdir -p public/fonts
cp /tmp/opencode/open-quran-view/src/data/fonts/hafs-unicode/AyatQuran2-PVKGm.ttf public/fonts/ayat-quran-2.ttf
```

- [ ] **Step 2: Update the marker test to fail**

In `src/components/quran-line.test.tsx`, replace the old assertion with:

```tsx
it('renders an ayah marker in the AyatMarker face', () => {
  const { container } = render(
    <QuranLine words={[{ id: 9, chars: [], markerNumber: 112 }]} />
  );
  const marker = screen.getByText('﴾112﴿');
  expect(marker).toHaveAttribute('aria-hidden', 'true');
  const css = readFileSync(
    join(process.cwd(), 'src/components/follow-along.module.css'),
    'utf8'
  );
  expect(css).toContain("font-family: 'AyatMarker'");
  expect(css).toContain("url('/fonts/ayat-quran-2.ttf')");
  expect(css).not.toContain('/ayah-marker.svg');
});
```

Run: `yarn vitest run src/components/quran-line.test.tsx`

Expected: FAIL (SVG marker still rendered).

- [ ] **Step 3: Implement the font marker**

In `follow-along.module.css`:

- add the `@font-face` rule;
- replace `.marker`, `.markerArt`, `.markerNumber` with:

```css
.marker {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-family: 'AyatMarker', var(--font-amiri), serif;
  font-size: 1.6em;
  line-height: 1;
  vertical-align: middle;
  white-space: nowrap;
  color: var(--warm-ink);
}
```

In `quran-line.tsx`, import nothing from `./ayah-marker`; render:

```tsx
<span className={styles.marker} aria-hidden="true">
  ﴾{word.markerNumber}﴿
</span>
```

Delete the three Quranpedia files.

- [ ] **Step 4: Run the test to verify it passes**

Run: `yarn vitest run src/components/quran-line.test.tsx`

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add public/fonts/ayat-quran-2.ttf src/components/quran-line.tsx src/components/follow-along.module.css src/components/quran-line.test.tsx
git rm src/components/ayah-marker.tsx src/components/ayah-marker.test.tsx public/ayah-marker.svg
git commit -m "feat(follow-along): use the Ayat Quran 2 marker face"
```

---

### Task 5: Make `QuranLine` shrink instead of wrap and add justification

**Files:**

- Modify: `src/components/quran-line.tsx`
- Modify: `src/components/follow-along.module.css`
- Modify: `src/components/quran-line.test.tsx`

**Interfaces:**

- `QuranLineProps` gains `justify?: boolean`.
- `.line[data-justify='true'] { justify-content: space-between; }`.

- [ ] **Step 1: Write the failing tests**

Add to `quran-line.test.tsx`:

```tsx
it('shrinks a long line instead of returning the maximum size', () => {
  const scroll = vi
    .spyOn(Element.prototype, 'scrollWidth', 'get')
    .mockReturnValue(600);
  const client = vi
    .spyOn(Element.prototype, 'clientWidth', 'get')
    .mockReturnValue(400);
  const { container } = render(
    <QuranLine words={words} maxFontSize={21} minFontSize={14} />
  );
  const line = container.querySelector('[lang="ar"]') as HTMLElement;
  expect(line.style.fontSize).toBe('14px');
  scroll.mockRestore();
  client.mockRestore();
});

it('marks a justified line', () => {
  const { container } = render(<QuranLine words={words} justify />);
  const line = container.querySelector('[lang="ar"]') as HTMLElement;
  expect(line).toHaveAttribute('data-justify', 'true');
});
```

Run: `yarn vitest run src/components/quran-line.test.tsx`

Expected: the shrink test FAILS (`21px`), the justify test FAILS (no attribute).

- [ ] **Step 2: Implement the measurement and the attribute**

In `quran-line.tsx`:

- add `justify` to props and destructuring;
- add `data-justify={justify ? 'true' : undefined}`;
- in `useLayoutEffect`, before measuring, set `element.style.whiteSpace = 'nowrap'` and `element.style.flexWrap = 'nowrap'`; after reading `scrollWidth/clientWidth`, restore `whiteSpace = ''` and `flexWrap = ''`, then apply the font size.

In `follow-along.module.css`, add:

```css
.line[data-justify='true'] {
  justify-content: space-between;
}
```

- [ ] **Step 3: Run the tests to verify they pass**

Run: `yarn vitest run src/components/quran-line.test.tsx`

Expected: PASS.

- [ ] **Step 4: Commit**

```bash
git add src/components/quran-line.tsx src/components/quran-line.test.tsx src/components/follow-along.module.css
git commit -m "fix(follow-along): measure unwrapped width and justify lines"
```

---

### Task 6: Render the active printed line in the panel

**Files:**

- Modify: `src/components/follow-along-panel.tsx`
- Modify: `src/components/follow-along-panel.test.tsx`
- Modify: `src/locales/ar.json`, `src/locales/en.json`, `src/locales/de.json`

**Interfaces:**

- Consumes `loadSurahLines`, `indexLines`, `lineAt`, `buildMushafLineWords` from Task 3.
- Produces `followAlong.line` locale key.
- Panel uses `QuranLine` with `maxFontSize={20}`, `minFontSize={12}`, and `justify` when the line has at least 5 non-marker words.

- [ ] **Step 1: Write the failing panel tests**

Refactor the fixture so a test can swap the loaded surah:

```tsx
const fixtures = vi.hoisted(() => ({ surah: null as SurahData | null }));
vi.mock('@/services/quran-text', () => ({
  loadSurah: vi.fn(() => Promise.resolve(fixtures.surah)),
}));
vi.mock('@/services/mushaf-lines', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/services/mushaf-lines')>()),
  loadSurahLines: vi.fn(),
}));
```

Set `fixtures.surah = surah` in `beforeEach`. Then add:

1. **Multi-ayah line:** a two-ayah fixture (`2:1` and `2:2`), `loadSurahLines` resolving `{ surah: 2, lines: [{ page: 2, line: 3, words: [[1,1],[1,0],[2,1],[2,2],[2,3]] }] }`. Assert:
   - label `Line 3`;
   - text contains `الم` (never `بسم`);
   - texts `﴾1﴿` and `﴾2﴿` appear as markers;
   - the line renders both ayat without a current-word crash. Word-state selection is covered by Task 3.
2. **Layout failure fallback:** `loadSurahLines` rejects; assert `Ayah 1` renders and the text still contains the ayah.

The 85% timing fallback is unchanged and already covered by the existing panel tests; it keeps using the ayah builder.

Run: `yarn vitest run src/components/follow-along-panel.test.tsx`

Expected: FAIL (no line mode, old label).

- [ ] **Step 2: Implement the panel branch**

- Load `loadSurahLines(surah, { signal }).catch(() => null)` in the existing `Promise.all`; store it on `data` as `lines`.
- `const index = useMemo(() => (data?.lines ? indexLines(data.lines) : null), [data?.lines]);`
- `const printed = useMemo(() => { if (!data || !index || active.fallback) return null; const found = lineAt(index, data.surah, active.ayah, active.stored); if (!found) return null; const words = buildMushafLineWords({ line: found.line, index, surahData: data.surah, active }); return words ? { words, line: found.line } : null; }, [active, data, index]);`
- Keep the existing ayah builder as a function; when `printed` is null, return it.
- Pass `justify={printed != null && printed.words.filter((w) => w.markerNumber == null).length >= 5}`.
- Label: `printed ? formatMessage({ id: 'followAlong.line', defaultMessage: 'Line {line}' }, { line: printed.line.line }) : formatMessage({ id: 'followAlong.ayah', ... }, { ayah: active.ayah })`.
- `minFontSize={12}`.

- [ ] **Step 3: Add the locale keys**

Add next to `followAlong.ayah`:

- ar: `"followAlong.line": "السطر {line}"`
- en: `"followAlong.line": "Line {line}"`
- de: `"followAlong.line": "Zeile {line}"`

- [ ] **Step 4: Run the panel tests**

Run: `yarn vitest run src/components/follow-along-panel.test.tsx`

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/components/follow-along-panel.tsx src/components/follow-along-panel.test.tsx src/locales
git commit -m "feat(follow-along): render the printed mushaf line"
```

---

### Task 7: Document the line mode and the marker font

**Files:**

- Modify: `docs/follow-along/README.md`
- Create: `docs/follow-along/mushaf-lines.md`
- Modify: `docs/follow-along/decisions.md`

- [ ] **Step 1: Write `docs/follow-along/mushaf-lines.md`**

Cover: endpoint, page/line/ordinal model, the 604/8820/6236/77429/6236 totals, `yarn data:fetch:layout`, `yarn data:build`, `yarn data:verify`, the 37:130 merge, 12:39/12:41 spelling exceptions, the 566 markers that open the next line, per-surah files, and the Ayat Quran 2 font credit (`elharrak`, FontSpace, freeware).

- [ ] **Step 2: Update README and decisions**

- README scope: the line now follows the printed line; "no full mushaf page view" stays.
- decisions: add D23 with the line unit, QF ordinal mapping, 37:130 alignment, marker font, and ayah fallback.

- [ ] **Step 3: Format and commit**

Run: `yarn format`

Expected: no errors.

```bash
git add docs/follow-along
git commit -m "docs(follow-along): document the printed line mode"
```

---

### Task 8: Full check and Cloudflare Worker deploy

**Files:** none (verification and deployment only)

- [ ] **Step 1: Run the full check**

Run: `yarn check`

Expected: format check, `data:verify`, lint, knip, type-check, tests, and Next build all pass. Fix anything that fails before deploying.

- [ ] **Step 2: Build for the Worker**

Run:

```bash
CF_BUILD=true \
NEXT_PUBLIC_APP_URL=https://open-tarteel.adelpro.workers.dev \
NEXT_PUBLIC_ENABLE_FOLLOW_ALONG=true \
NEXT_PUBLIC_IS_PREVIEW=true \
NEXT_PUBLIC_DISABLE_GUN=true \
SEO_NOINDEX=true \
corepack yarn build:cf
```

Expected: `.open-next/worker.js` and `.open-next/assets` are produced.

- [ ] **Step 3: Deploy**

Run: `corepack yarn deploy:cf`

Expected: Wrangler prints the deployed Worker URL. Record it.

- [ ] **Step 4: Smoke-test the deployment**

Run:

```bash
curl -sI https://open-tarteel.adelpro.workers.dev/ | head -1
curl -s https://open-tarteel.adelpro.workers.dev/data/mushaf/lines/1.json | head -c 120
curl -s https://open-tarteel.adelpro.workers.dev/data/mushaf/manifest.json | head -c 200
```

Expected: HTTP 200 for all; the line payload starts with `{"surah":1`; the manifest totals show 604/8820/6236/77429/6236.

- [ ] **Step 5: Manual check**

Open the deployed player with a Quran Foundation reciter, enable follow-along, and confirm:

- the line changes at printed line boundaries;
- the current word scales and previous words fade;
- markers render in the Ayat Quran 2 face;
- no horizontal wrap on a phone viewport.

- [ ] **Step 6: Report**

Post the deployed URL, the smoke-test results, and any deviation from the plan. Do not claim success without the command output.
