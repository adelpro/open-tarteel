# Follow-along: printed mushaf line

Date: 2026-11-28
Status: proposed

## Intent

Follow-along currently renders the active ayah as one line. An ayah is not the
unit of the printed page: long ayat cross several printed lines, short ayat share
a line. Show the printed Madani mushaf line (15 lines per page) that contains the
word being recited instead, in the same panel and with the same word states.

The timing engine, the word states (`spoken` 0.42, `upcoming` 0.16, `current`
scale 1.08 + background), tajweed colouring, the ahkam key, and the 85% coverage
fallback do not change. Only the list of words handed to `QuranLine` changes,
plus where the ayah markers sit.

## Evidence from exploration

- `open-quran-view` renders pages from a `page -> line -> word` model, where each
  word carries `surah`, `verse`, `position` and `charType`. It fetches that model
  from the Quran Foundation content API.
- A full probe of the public endpoint open-tarteel already configures
  (`QURAN_FOUNDATION_PUBLIC_API_BASE=https://api.quran.com/api/v4`) returned:
  604 pages, 6,236 ayat, 77,429 word refs, 6,236 marker refs, 0 missing ayat,
  0 lines mixing two surahs, at most 16 refs on a line (median 9, p90 11).
  488 pages have 15 text lines; 116 have fewer because a surah header/bismillah
  occupies printed lines.
- Word counts match Tanzil for 6,235 of 6,236 ayat. The only difference is 37:130
  (QF merges `إل ياسين`, 3 words; Tanzil has 4).
- A normalized letter-by-letter audit against `text_qpc_hafs` (diacritics off,
  alef/ya/waw variants unified, standalone hamza dropped) aligns every word
  except the 37:130 merge and two orthographic spellings (12:39, 12:41, where
  Tanzil writes an extra ya). No hidden merge-plus-split pair exists.
- 566 of the 6,236 ayah markers (9.1%) carry the _next_ line number in QF's
  model, so those lines begin with the previous ayah's marker. There are no
  marker-only lines. This is the source's line assignment; `open-quran-view`
  renders it as-is.
- The checked-in `open-quran-view` `pages.json` is not usable as-is: 56 ayat at
  page boundaries are dropped (5:77, 96:13-19, 55:17-18, ...) because the
  generator filters words whose `page_number` differs from the requested page,
  then treats the gap as a surah start and inserts a phantom bismillah line.
  A fresh call to the same endpoint returns those ayat correctly.
- `QuranLine` already accepts an arbitrary word list, inline `markerNumber`
  entries, and per-character tajweed. `follow-along.module.css` owns all state
  styling, so opacity and scale need no change.
- `open-quran-view` renders ayah markers with the freeware **Ayat Quran 2** font
  (`AyatQuran2-PVKGm.ttf`, elharrak, FontSpace): the marker is the text
  `﴾{number}﴿` set in that face, not an SVG. open-tarteel currently draws a
  Quranpedia SVG disc instead.
- `ayahWordChars(ayah)` returns stored words with per-character rules.
  `buildLineStates` compares stored indices and works only inside one ayah.

## Goals

- Render the printed line that contains the active word, including parts of
  neighbouring ayat and their inline ayah markers.
- Keep every existing behaviour: word highlight, hold-on-silence, 85% timing
  fallback, tajweed colours, ahkam key, the `followAlongLine` on/off toggle.
- Keep layout data offline and deterministic.
- Fall back to today's ayah line when line data cannot be used, without a UI
  change.

## Non-goals

- A full page view, page navigation, page frame or page header chrome.
- Changing the timing engine, provider gates, or audio behaviour.
- A user-facing ayah/line switch. The line is the behaviour; per-ayah remains
  only as an internal fallback.
- Other riwayat, other page layouts, or non-Hafs musaf.
- Re-justifying the text beyond what `QuranLine` already does.

## Anti-goals

- A line that does not match the printed mushaf.
- Lighting the wrong glyph because QF and Tanzil segment an ayah differently.
- A runtime network call for layout.
- A line that wraps into two rows on a phone.

## Constraints

- Offline-first. Layout ships as static files in `public/data`, like the surah
  text (which is generated and committed).
- `data:build` must stay deterministic: no timestamps, byte-identical output.
- The panel is narrow (mobile player). The longest line has 16 refs.
- Locales: ar, en, de must stay in sync.
- Hafs-only gate already exists and is unchanged.

## Approaches

1. **Build the layout at build time from the same content API, emit per-surah
   runtime files (chosen).** One script fetches 604 pages once, validates them,
   writes a compact pinned source, and `data:build` emits one small file per
   surah. Trade-off: one generation script and ~1 MB of committed source, but
   no runtime network, no cross-repo dependency, and data we can verify end to
   end.
2. Consume `open-quran-view`'s checked-in `pages.json` at build time. Rejected:
   21 MB, includes QF glyph text we do not need, and 56 missing ayat. Fixing it
   means changing the other repo first.
3. Fetch pages at runtime through an API route. Rejected: breaks offline, adds
   latency and an auth/availability dependency for static data.
4. Regroup the surah's words into 15 lines by measuring width. Rejected: not the
   printed line; breaks change per device width.

### Why per-surah files, not per-page

No printed line mixes two surahs (verified across all 604 pages), because a surah
starts on its own header/bismillah lines. Per-surah files load once with the
surah text, match `loadSurah`, and avoid page lookup maps and crossing fetches at
page boundaries. Page and line numbers are kept on each line for provenance and a
future page view.

## Decisions

### Source and shape

- Add `scripts/quran-data/fetch-mushaf-layout.mjs` (network, run manually):
  fetch `{base}/verses/by_page/{1..604}?words=true&per_page=50&word_fields=line_number,page_number,position,char_type_name,text_qpc_hafs`
  with eight concurrent workers and bounded retries. The base defaults to
  `https://api.quran.com/api/v4` and can be overridden by
  `QURAN_FOUNDATION_PUBLIC_API_BASE`.
- Group returned words by `page_number`, then by `line_number`. Keep
  `char_type_name === 'word'` as a word ref and `'end'` as a marker ref. Ignore
  any synthetic header/bismillah lines: the API returns words only, so they never
  exist in this source. Deduplicate by `word.id`.
- Assign each word its 1-based ordinal among that ayah's `word` refs. QF
  `position` includes the ayah marker, so it is not the ordinal.
- Emit `data/sources/mushaf-layout.json`:
  `{ api, pages: [{ page, lines: [{ line, words: [[surah, ayah, ordinal]] }] }] }`
  where `ordinal === 0` marks the ayah's end marker.
- Validate before writing: 604 pages; 1..15 lines per page; 6,236 ayat; 77,429
  word refs; 6,236 marker refs; no duplicate word ids; no line with two surahs;
  per-ayah counts equal Tanzil except exactly `37:130`.
- Also validate word alignment: fetch `text_qpc_hafs`, normalize both sides
  (strip diacritics, unify alef/ya/waw variants, drop standalone hamza), and
  compare each ordinal to the corresponding Tanzil word. The allowed exceptions
  are exactly `37:130` (merge), `12:39` and `12:41` (orthographic). Any other
  mismatch fails the fetch.
- Preserve QF's marker line assignment, including the 566 markers that open the
  next line. Do not normalize them: this is the line model the reference renderer
  uses.
- Pin the file's sha256 in `scripts/quran-data/sources.mjs` and add layout totals
  to `EXPECTED`.
- `build.mjs` verifies the pin, then emits
  `public/data/mushaf/lines/{surah}.json`:
  `{ surah, lines: [{ page, line, words: [[ayah, ordinal]] }] }` sorted by page
  then line. Ordinals stay QF ordinals; no text is stored.
- `verify.mjs` checks the committed output without network: 114 files, every
  ayah covered exactly once, one marker per ayah, single-surah lines, and every
  ordinal within that ayah's Tanzil word count (with the 37:130 exception).
- Committed sizes from the probe: source ~1.05 MB, output ~910 KB (~235 KB
  gzipped). Each surah file averages ~8 KB; the largest is roughly 60 KB.

### Mapping stored words to line words

- `storedToOrdinal(ayah, stored)` maps a stored index to the QF ordinal whose
  range contains it. Outside a merged word it is `stored - ayah.b`. For 37:130,
  both stored 3 and stored 4 map to ordinal 3.
- `ordinalRange(ayah, ordinal)` returns the stored indices that one layout word
  covers. Let `S = ayah.w - ayah.b` (provider words) and `L` the number of QF
  words for the ayah. When `S === L` the range is
  `[ayah.b + ordinal, ayah.b + ordinal]`. Otherwise distribute in order:
  `start = ayah.b + floor((ordinal - 1) * S / L) + 1`,
  `end = ayah.b + floor(ordinal * S / L)`, with the last layout word absorbing
  the remainder. For 37:130 (`S = 4`, `L = 3`, `b = 0`) the third word covers
  stored 3..4, so `إل ياسين` renders as one visual word with both words'
  tajweed. The `b` offset is applied to every range, so ayah 1 of a
  basmala-prefixed surah maps ordinal 1 to `b + 1`, not to the basmala.
- A layout word covering several stored words concatenates their characters and
  inserts one space character between them.
- `lineAt(lines, ayah, stored)`: the line holding `[ayah, ordinal]`, with the
  ordinal from `storedToOrdinal`. When `stored` is null, the first line
  containing the ayah. The panel's existing hold rule keeps the previous stored
  index when the ayah has not changed.

### Text ownership: QF gives lines, Tanzil gives glyphs

The layout source carries no text at runtime. It only says which
`(surah, ayah, ordinal)` refs belong to a printed line and where the ayah
markers sit. Every character rendered still comes from
`public/data/quran/{surah}.json` (Tanzil text + tajweed ranges), through
`ayahWordChars`. QF's `text_qpc_hafs` is fetched during generation only, to
validate the alignment, then discarded.

The glyphs are Amiri, the existing scripture face (`next/font`, weight 400,
`--font-amiri`, already preloaded), with `Scheherazade New` / `Noto Naskh
Arabic` as fallbacks. This is the same stack the ayah line uses today. Line mode
does not add QCF/QPC per-page fonts or QF glyph codes (`code_v2`):
those are a different encoding, come as 604 page fonts (95 MB for hafs-v2), and
cannot carry the per-character tajweed ranges this app colours. The result is the
printed line's _contents_, typeset in Tanzil orthography with Amiri; spacing
absorbs the metric difference from the printed Madinah face.

Concrete example, page 2 line 1:

```text
QF refs:   [2:1, 1] [2:1, marker] [2:2, 1] [2:2, 2] ...
Tanzil 2:1: بسم الله الرحمن الرحيم الم   (w=5, b=4; stored 1..4 = basmala)
Mapping:   ordinal 1 -> ayah.b + 1 = stored 5 -> الم
```

For 37:130 (`S = 4`, `L = 3`), layout ordinal 3 maps to stored 3..4 and renders
`إل ياسين` as one visual word. Nothing else diverges: counts match for all other
ayat, and the letter audit found only two spelling differences that do not move
a boundary (12:39, 12:41).

This is the same join the timing pipeline already relies on: provider word
number -> `+ basmala` -> stored index. Line mode adds no new alignment
assumption; it reads the same ordinal the highlight already uses.

### Width and justification

The panel sits inside the player column, whose design-system width is
`max-w-lg` (512 px). On mobile it is full width minus the panel's 12 px gutters;
on desktop it is capped at 512 px and centered by that column. No new desktop
breakpoint is needed; the fit measurement reads the container's `clientWidth`,
so it adapts to both.

To make a line reach both margins like a printed line, line mode adds a
justification option to `QuranLine`:

- `justify-content: space-between` in RTL, so the first word starts at the right
  margin and the last ends at the left margin.
- Lines that are much shorter than the container (fewer than 5 words, or natural
  width below ~55% of the available width) stay centered, so a two-word line at
  the end of a surah does not get absurd gaps. The threshold is tuned on a
  screenshot.
- Font size stays per-line as today: lines that fit render at 20 px and are
  spread by spacing; only lines whose natural width exceeds the container shrink.
- The toggle is a prop (`justify`), so the ayah fallback and other uses keep the
  current centered layout.

### Service

- New `src/services/mushaf-lines/index.ts`, pure and provider-agnostic:
  types, `loadSurahLines(surah, { signal, basePath })`, `storedToOrdinal`,
  `ordinalRange`, `lineAt`, and `buildMushafLineWords(line, surahData, active)`.
- `buildMushafLineWords` maps refs to `QuranLineWord[]`:
  - word ref -> `chars` from `ayahWordChars` for the ordinal's stored range,
  - marker ref -> `{ markerNumber: ayah }`,
  - state: refs before the active ref are `spoken`, it is `current`, refs after
    are `upcoming`.
- The 85% timing fallback does not use the line builder. It keeps today's
  whole-ayah rendering, so the existing promise ("the whole ayah is highlighted")
  and the About copy stay true.

### Panel

- `FollowAlongPanel` loads `loadSurahLines(surah)` alongside the surah text and
  timings. The layout load is non-fatal (`catch -> null`): a missing or broken
  layout file must not blank the panel, it only selects the ayah fallback.
- When `active.fallback` is false, the `line` memo resolves the active line and
  calls `buildMushafLineWords`. When it is true, the existing ayah builder runs
  unchanged.
- Render with the same `QuranLine`, `maxFontSize={20}`, `minFontSize={12}`.
- Use the layout only when lines loaded, the active word was found, and refs
  resolve. Otherwise use the current ayah line. No user-visible error.
- ARIA label: add `followAlong.line` (`السطر {line}`, `Line {line}`, German
  equivalent) using the printed line number. The fallback keeps
  `followAlong.ayah`.
- The ahkam key keeps reading the current word's chars from the rendered line.

### QuranLine measurement fix

`fitFontSize` is currently a no-op in practice: `.line` is a wrapping flex
container, so in Chromium `scrollWidth === clientWidth` and the function always
returns `maxFontSize`. Today's ayat are short enough that this never showed; a
16-word printed line exposes it by wrapping instead of shrinking.

`QuranLine` must measure the unwrapped content width: temporarily set
`white-space: nowrap` and `flex-wrap: nowrap` (or measure an offscreen clone),
read `scrollWidth`, apply `fitFontSize`, then restore the normal wrapping style.
No state styling changes. Add a test with a stubbed element proving a long line
gets a smaller font size, and keep `fitFontSize`'s pure unit tests.

If the longest line still exceeds the panel at 12 px, remove `.line`'s
`padding-inline` in line mode before going below 12 px. Wrapping is the last
resort, not the design.

### Visual

- State styling is unchanged: opacity and scale are already driven by
  `data-state`; inline markers already force opacity 1. The module only gains
  the marker face, the marker rule, and the justification rule.
- Ayah markers switch from the Quranpedia SVG disc to the **Ayat Quran 2**
  freeware font used by `open-quran-view`:
  - copy `AyatQuran2-PVKGm.ttf` to `public/fonts/ayat-quran-2.ttf`;
  - add `@font-face { font-family: 'AyatMarker'; src: url('/fonts/ayat-quran-2.ttf') format('truetype'); font-display: swap; }`;
  - render the marker ref as `﴾{ayah}﴿` in that face, at `1.6em` so the
    medallion matches the old 1.5em disc and the number stays legible;
  - delete `src/components/ayah-marker.tsx`, `src/components/ayah-marker.test.tsx`
    and `public/ayah-marker.svg`; nothing else uses them.
  - credit elharrak / FontSpace in `docs/follow-along/mushaf-lines.md`.
- No font-size animation. Line changes are discrete, like ayah changes today.
- The 566 markers that QF assigns to the start of the next line render there.
  This matches the reference renderer; confirm on a screenshot of page 6
  (2:30/2:31) before calling the visual done.

## Tests

- Layout source: a data test asserting the pinned invariants above, including
  the normalized word audit and the allowed exceptions.
- `src/services/mushaf-lines/index.test.ts`: stored/ordinal mapping, 37:130
  ranges and inverse lookup, ayah 1 basmala offset (2:1 renders `الم`, not
  `بسم`), `lineAt` with a null stored index, multi-ayah lines, and a marker that
  opens a line (page 6, 2:30/2:31).
- `src/components/follow-along-panel.test.tsx` (new or extended): a line that
  spans two ayat renders both halves and the inline marker; only the active word
  is `current`; the 85% fallback still renders the whole ayah through the old
  path; a missing layout file falls back.
- `src/components/quran-line.test.tsx`: a long line shrinks its font size
  instead of staying at `maxFontSize` (stubbed measurement).
- `scripts/quran-data/verify.mjs`: coverage and ordinal bounds for the committed
  output.

## Documentation

- `docs/follow-along/README.md`: the word list now comes from the printed line;
  the non-goal "no full mushaf page view" stays true.
- New `docs/follow-along/mushaf-lines.md`: endpoint, provenance, fetch and verify
  commands, file shape, 37:130 handling, marker-line behavior, per-surah split.
- `docs/follow-along/decisions.md`: add D23 recording the line as the unit, the
  QF ordinal mapping, the 37:130 alignment, the marker placement, and the ayah
  fallback.

## What is left to the builder

- Exact wording of `followAlong.line` in German.
- Whether `buildMushafLineWords` reuses `buildLineStates` or adds a line-scoped
  variant. Recommendation: a new pure function, keep the old one untouched.
- The screenshot check for the marker placement and the longest line at 360 px;
  if the line still overflows at 12 px, apply the padding reduction above.
