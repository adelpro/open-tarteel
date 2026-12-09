# Warsh data blueprint: text, ahkam, and KFGQPC layout

A standalone, reproducible specification for sourcing, verifying, and consuming Warsh 'an Nafi' via al-Azraq (`ورش عن نافع عن طريق الأزرق`) across three decoupled layers — Qur'an word text and font coverage, per-codepoint ahkam (tajweed) annotations with a per-riwayah UI profile, and exact King Fahd Glorious Qur'an Printing Complex (KFGQPC) Madina Warsh per-line layout.

All numbers, digests, and parsing rules below were audited directly against all `6,214` ayahs (`77,425` words) in the Warsh Madani corpus. Al-Asbahani (`ورش عن طريق الأصبهاني`) recitations and different verse-numbering systems (such as Hafs Kufic `6,236` ayahs) are explicitly out of scope and excluded at capability/build gates.

---

## Pinned provenance summary

Every upstream input is pinned by SHA-256 or cryptographic canon digest. Builds reject any floating branch, "latest" tag, or digest mismatch.

| Layer                                | Source                                                                                                    | Pinned identity & digest                                                                                                                                                                                                                                | Verified counts                                                                     | License / terms                                              |
| ------------------------------------ | --------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| Warsh text (`WARSH_TEXT`)            | QUD `quranic-phonemizer` normalized KFGQPC Warsh word corpus                                              | Git blob `bf2da89a116deed3caf32b8a62f085b1252e945d`, SHA-256 `c65267308a52de126376c0fa9a3e1e04532e90c7eb578cc3d78c074f4b4302d`, `corpusSha256` `01e602d0b38c4204db553846e066c4264974d7fe99063b325d173238fde82565`                                       | `6,214` ayahs, `77,425` words, `0` basmala tokens                                   | Upstream license not recorded by QUD                         |
| Warsh font (`WARSH_FONT`)            | KFGQPC Uthmanic Warsh typeface (`public/fonts/kfgqpc-warsh.ttf`)                                          | TTF SHA-256 `57e48b5ac7bd7c17fb1f727853376dc9fd01e49d7cfad4dc851981991159cca1`; EULA SHA-256 `fab9ab52b630bc37eeda7ff3754fe2f427c1d768a092e66c14026a74e616f0db`                                                                                         | `62` / `62` unique non-space codepoints covered                                     | Free to use, copy, and distribute unmodified per KFGQPC EULA |
| Warsh ahkam (`WARSH_TAJWEED`)        | `quranic-phonemizer==3.0.5` (`riwayah="warsh"`, `script="uthmani"`)                                       | `tariq: al-azraq`, `canonDigest: cfd0519a9e2f1d4a190a84ea7f83709b`, `warsh-tajweed.json` SHA-256 `52af8dd130d4ea90e6c2a4f34a1cc9cea6d826b93de008f291ddbdbc1a71846f`                                                                                     | `50,083` spans across `6,136` ayahs (`0` blocked verses)                            | MIT                                                          |
| Warsh mushaf layout (`WARSH_LAYOUT`) | KFGQPC official package `fonts.qurancomplex.gov.sa/files/fonts/warsh-2.1.zip` -> `UthmanicWarsh V21.docx` | ZIP SHA-256 `45ee1b4f531060aeaca63e426f8ed3fcb8bcc991b0a0ea788d29bbb557b2e5f5`, DOCX SHA-256 `647c7b737fdcde4dff854e6d6b8eebabe4c8c8adb96f3a289f4b0ea2a51c59d8`, layout JSON SHA-256 `ca76db2395456bc70265dff0c4801814548da849e3d2b6a2ac8430146a1a7a02` | `604` pages, `8,819` ayah lines, `6,214` ayahs, `77,425` word refs, `6,214` markers | KFGQPC free use/distribution                                 |

---

## Part 1 — Warsh Qur'an text and font pipeline

### Why Hafs text and ayah indexing cannot be reused

The Warsh Madani text differs from Hafs Kufic (`6,236` ayahs, `77,878` Tanzil words, `448` basmala words) in three structural ways:

- **Verse count and boundaries:** Warsh Madani has `6,214` ayahs (for example, Al-Baqara `285` vs `286`, An-Nisa `175` vs `176`, and Al-Ma'ida `122` vs `120`).
- **Orthography and reading differences:** Consonants, vowel marks, naql, badal, and waqf markers differ across hundreds of verses.
- **No numbered basmala word tokens:** Inside the Warsh corpus, `b` is always `0` — words inside each ayah are already in provider 1..N order without subtracting leading basmala words.

### Fetching and building the text bundle

In this repository, fetching and building are split cleanly between `scripts/quran-data/fetch-warsh-text.mjs` and `scripts/quran-data/build-warsh.mjs`:

1. **Fetch (`fetch-warsh-text.mjs`):**
   - Queries the GitHub Git Blob URL pinned in `WARSH_TEXT.url`, base64-decodes `body.content`, and verifies `sha256(buffer) === WARSH_TEXT.sha256` before writing `data/sources/warsh-text.json`.
   - Supports `--check` to verify the cached local blob offline without network access.
2. **Input word record shape:**
   - Top-level JSON object keyed by record key (`Object.values(...)`), where each value has `{ id, surah, ayah, text }`.
   - Words within each `(surah, ayah)` are sorted by ascending numeric `id`.
   - Build fails immediately if any single word entry contains an embedded ASCII space (`' '`), ensuring `text.split(' ')` is bijective with word count `w`.
3. **Runtime output schemas (`public/data/quran/warsh/`):**
   - **Per-surah JSON (`{1..114}.json`):** Matches the Hafs surah bundle shape so components can consume both identically:
     ```json
     {
       "surah": 1,
       "ayahs": [
         {
           "t": "word1 word2 ...",
           "w": 4,
           "b": 0,
           "r": [["warsh_lam_taghliz", 0, 5]]
         }
       ]
     }
     ```
   - **Ayah map (`ayah-map.json`):** `{ "schema": 1, "mapping": { "surah:ayah": ayahNumber } }` containing all `6,214` valid Warsh verse keys. Note that MP3Quran v4 recitations whose `alignment.text_source.edition` is `'warsh'` already align with Madani `6,214`-ayah indices.
   - **Manifest (`manifest.json`):** Records text digest, phonemizer version/canonDigest, totals, `corpusSha256`, and per-surah SHA-256 digests (`files`).

### Font coverage and EULA requirements

- Ship `public/fonts/kfgqpc-warsh.ttf` alongside verbatim `public/fonts/KFGQPC-WARSH-EULA.txt` in the static assets directory.
- Do **not** subset, re-encode, decompile, or modify the font binary — the KFGQPC EULA explicitly forbids modifying, decompiling, or reverse-engineering the font software while permitting free copy and distribution alongside the license file.
- At verify time (`scripts/quran-data/verify.mjs`), parse the TrueType `cmap` table (supporting subtable formats `4` and `12`) and assert every non-space codepoint used across all `6,214` Warsh verses (`62` unique codepoints) is mapped in the font.

---

## Part 2 — Warsh ahkam (tajweed) pipeline and per-riwayah rules

### Generating deterministic annotations (`generate-warsh-tajweed.py`)

Annotations are generated offline against the exact fetched `data/sources/warsh-text.json` using pinned `quranic-phonemizer==3.0.5` (`Phonemizer(riwayah="warsh", script="uthmani", stop_edition=None)`):

1. **Byte-identical gate:** For every `(surah, ayah)` key sorted in mushaf order, construct `text = " ".join(word["text"] for word in words)` and require `result.text() == text`. Any mismatch or exception records a blocked verse and aborts unless `--allow-blocked` is passed. All `6,214` verses pass with `0` blocked verses.
2. **Kept raw rules (`KEEP_RAW_RULES`, 29 IDs):**
   - Madd: `madd_muttasil`, `madd_munfasil`, `madd_lazim`, `madd_arid_lissukun`, `madd_leen`, `madd_silah`, `madd_badal`, `madd_mim_al_jam`, `madd_leen_mahmuz`, `madd_yaa_zawaid`
   - Ghunnah & Qalqalah: `ghunnah_mushaddadah`, `qalqala_sughra`, `qalqala_kubra`, `qalqala_akbar`
   - Idgham: `idgham_bi_ghunnah`, `idgham_bila_ghunnah`, `idgham_shafawi`, `idgham_mutajanisayn_kamil`, `idgham_mutajanisayn_naqis`, `idgham_mutaqaribayn`
   - Ikhfa & Iqlab: `ikhfaa`, `ikhfaa_shafawi`, `iqlab`
   - Warsh pillars & phonetics: `naql`, `ibdal_hamza`, `tashil`, `taqlil`, `imala`, `ishmam`
3. **Excluded noisy/orthographic rules:** Baseline rules such as `madd_tabii`, `izhar`, `lam_qamariyyah`, `lam_shamsiyyah`, `hamza_wasl_*`, `waqf_*`, `iltiqa_*`, `idgham_mutamathilayn`, and `madd_iwad` are filtered out so visual highlighting stays focused on actionable recitation rules.
4. **Derived Warsh-specific weight rules (`+2` IDs -> `31` total emitted IDs):**
   - `warsh_lam_taghliz`: Emitted when raw rule `tafkheem` covers a unit containing `'ل'`, the containing word's diacritic-stripped skeleton (`[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640]` stripped) has `'ص'`, `'ط'`, or `'ظ'` before the final `'ل'`, and the word is **not** Lafz al-Jalalah (`DIVINE_NAME_RE = ^(?:و|ف|ب|ت|أ|ا|ل|ء)*(?:ا?لله|اللهم|لله)$`). Any unexpected non-trigger heavy lam raises an assertion failure.
   - `warsh_raa_tarqeeq`: Emitted when raw rule `tarqeeq` covers a unit containing `'ر'`.
5. **Half-open character ranges:** Each range `[rule_id, start, end]` is deduplicated into a sorted list (`start`, `end`, `rule_id`), verified against `0 <= start < end <= len(text)`, and persisted in `data/sources/warsh-tajweed.json` with `textSha256`, `canonDigest`, and `totals` (`50,083` annotations across `6,136` annotated verses).

**Honest scope note:** The phonemizer's default `warsh` analysis follows the standard al-Azraq _taqlil_ profile matching the KFGQPC Madina print; an individual al-Azraq reciter may read another valid _khilaf_ _wajh_.

### Separate per-riwayah UI profile (`RiwayaAhkamProfile`)

Do not merge Warsh rules into Hafs's 6-group `AHKAM_GROUPS` profile — keep a separate `RiwayaAhkamProfile` selected at runtime via `ahkamProfileForRiwaya(riwaya)` (implemented in [src/services/quran-text/rules.ts](../../src/services/quran-text/rules.ts)).

| Group key  | Arabic label   | English label    | CSS variable / fallback            | Mapped `WARSH_RULE_GROUPS` raw IDs                                                                                                                                      |
| ---------- | -------------- | ---------------- | ---------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `madd`     | `مد`           | `Madd`           | `var(--tajweed-madd, #e0a63c)`     | `madd_muttasil`, `madd_munfasil`, `madd_lazim`, `madd_arid_lissukun`, `madd_leen`, `madd_silah`, `madd_badal`, `madd_mim_al_jam`, `madd_leen_mahmuz`, `madd_yaa_zawaid` |
| `ghunnah`  | `غنة`          | `Ghunnah`        | `var(--tajweed-ghunnah, #58b4ae)`  | `ghunnah_mushaddadah`                                                                                                                                                   |
| `qalqalah` | `قلقلة`        | `Qalqalah`       | `var(--tajweed-qalqalah, #d96a6a)` | `qalqala_sughra`, `qalqala_kubra`, `qalqala_akbar`                                                                                                                      |
| `idgham`   | `إدغام`        | `Idgham`         | `var(--tajweed-idgham, #8f7fd4)`   | `idgham_bi_ghunnah`, `idgham_bila_ghunnah`, `idgham_shafawi`, `idgham_mutajanisayn_kamil`, `idgham_mutajanisayn_naqis`, `idgham_mutaqaribayn`                           |
| `ikhfa`    | `إخفاء`        | `Ikhfa`          | `var(--tajweed-ikhfa, #6a9fd9)`    | `ikhfaa`, `ikhfaa_shafawi`                                                                                                                                              |
| `iqlab`    | `إقلاب`        | `Iqlab`          | `var(--tajweed-iqlab, #d98fc4)`    | `iqlab`                                                                                                                                                                 |
| `hamz`     | `نقل وإبدال`   | `Naql & Ibdal`   | `var(--tajweed-hamz, #357a1c)`     | `naql`, `ibdal_hamza`, `tashil`                                                                                                                                         |
| `taqlil`   | `تقليل وإمالة` | `Taqlil & Imala` | `var(--tajweed-taqlil, #b84a0c)`   | `taqlil`, `imala`                                                                                                                                                       |
| `lam_raa`  | `تغليظ وترقيق` | `Lam & Raa`      | `var(--tajweed-lam-raa, #1d4f91)`  | `warsh_lam_taghliz`, `warsh_raa_tarqeeq`                                                                                                                                |

- `ishmam` (`4` occurrences in `warsh-tajweed.json`) is allowed by the build gate (`EXPECTED_WARSH.allowedRules`) but intentionally left unmapped in `WARSH_RULE_GROUPS` so rare lexical marks stay uncolored without crowding the 9-entry legend.
- **Overlap resolution:** Multiple annotations may cover the same codepoint (for example, `naql` and `madd_badal`, or `taqlil` and `madd_arid_lissukun`). Preserve every covering rule ID on `AyahChar.rules` so the rule key lights all active groups on the current word, and select the single winning glyph colour for `AyahChar.rule` using explicit precedence (`WARSH_AHKAM_PRECEDENCE`, highest first):
  `taqlil` > `hamz` > `lam_raa` > `qalqalah` > `iqlab` > `ikhfa` > `idgham` > `ghunnah` > `madd`.

---

## Part 3 — Warsh per-line Mushaf al-Madina layout

### Why Hafs layout, developer tables, and QUL cannot substitute

- **Hafs layout cannot be reused:** `public/data/mushaf/lines/` has `8,820` lines across `604` pages indexing `6,236` Hafs ayahs and `77,429` word refs. Mapping it onto `6,214`-ayah Warsh text fails on verse numbering, word counts, and printed Warsh line breaks.
- **KFGQPC developer tables (`warshData_v10.{json,csv,sql,html}`) are ayah-level only:** They record `page`, `line_start`, and `line_end` per ayah, but contain no per-word line markers inside `aya_text`. They serve as an independent page/line-span cross-check (`0 / 6,214` mismatches), not as a primary word-to-line extractor.
- **QUL (`qul.tarteel.ai`) currently has no Warsh layout:** All `12` published QUL mushaf layouts are Hafs or IndoPak/Nastaleeq; QUL's `qpc-warsh-script-wbw` has `page_number`, `juz_number`, and `hizb_number`, with no `line_number`.
- **Why `V21.docx` is pinned over `V30.docx`:** KFGQPC also distributes `warsh-3.0.zip` (ZIP SHA-256 `e5d46d18336b16eb8d8e3a2585ed5cb7fe9c91b9149a43d7b319069c43fb0777`, `warsh-3.0/KFGQPC Warsh V30.docx` SHA-256 `7c790bf5daca2b2092ecab10e692b1f1406180f72e0423051cccdc017ec16754`). Both contain `8,819` ayah lines, but V30 adopts extended KFGQPC Arabic codepoints (`U+0870..`) and splits two tokens differently on pages `378` and `441`. `UthmanicWarsh V21.docx` matches both our pinned `KFGQPC Warsh` TTF glyph set and `public/data/quran/warsh/` with **zero** word-count differences and **zero** normalized-letter differences across all `6,214` ayahs.

### Pin snippet for `scripts/quran-data/sources.mjs`

```js
/**
 * Official KFGQPC Madina Warsh MS Word package (`UthmanicWarsh V21.docx`).
 * Explicit `<w:br/>` and `<w:br w:type="page"/>` runs inside `word/document.xml`
 * encode every printed line and page break with 0 word-count differences vs
 * `WARSH_TEXT`. Built by `fetch-warsh-layout.mjs`.
 */
export const WARSH_LAYOUT = {
  id: 'warsh-mushaf-layout',
  zipUrl: 'https://fonts.qurancomplex.gov.sa/files/fonts/warsh-2.1.zip',
  zipSha256: '45ee1b4f531060aeaca63e426f8ed3fcb8bcc991b0a0ea788d29bbb557b2e5f5',
  docxMember: 'UthmanicWarsh V21.docx',
  docxSha256:
    '647c7b737fdcde4dff854e6d6b8eebabe4c8c8adb96f3a289f4b0ea2a51c59d8',
  path: 'data/sources/warsh-mushaf-layout.json',
  sha256: 'ca76db2395456bc70265dff0c4801814548da849e3d2b6a2ac8430146a1a7a02',
};

export const EXPECTED_WARSH_LAYOUT = {
  pages: 604,
  lines: 8819,
  ayahs: 6214,
  words: 77425,
  markers: 6214,
};

export const WARSH_LAYOUT_OUTPUT_DIR = 'public/data/mushaf/warsh/lines';
```

Note: Do not blindly reuse `sha256` verification on the output `data/sources/warsh-mushaf-layout.json` in CI without also pinning the generated intermediate JSON's SHA-256 (just like `LAYOUT.sha256` for Hafs). `WARSH_LAYOUT.zipSha256` and `WARSH_LAYOUT.docxSha256` guarantee deterministic upstream input bytes before parsing `word/document.xml`.

### Parsing algorithm (`scripts/quran-data/fetch-warsh-layout.mjs`)

Mirror `fetch-mushaf-layout.mjs` (same atomic JSON output semantics and `--check` offline verification flag):

1. **Archive extraction & digest checks:**
   - Download `WARSH_LAYOUT.zipUrl` (or read a local copy in `--check` / offline mode) and verify `sha256(zipBuffer) === WARSH_LAYOUT.zipSha256`.
   - Extract `UthmanicWarsh V21.docx` from the outer ZIP and verify `sha256(docxBuffer) === WARSH_LAYOUT.docxSha256`.
   - Open `UthmanicWarsh V21.docx` as an inner ZIP archive and read `word/document.xml` (WordprocessingML namespace `http://schemas.openxmlformats.org/wordprocessingml/2006/main`).
2. **Walking paragraphs and explicit breaks:**
   - Iterate direct `<w:p>` children of `<w:body>` in document order (note: the document has `342` paragraphs and `0` tables).
   - Concatenate `<w:t>` text inside each `<w:p>` to classify the paragraph kind:
     - `header`: trimmed text starts with `'سُورَةُ'`. Increment `surah` counter (`1..114`) on encountering the header.
     - `basmala`: trimmed text starts with `'بِسْمِ'`, has `<= 5` whitespace tokens, and contains no Arabic-Indic digits `[٠-٩]`. (Pages for surahs other than Al-Fatiha and At-Tawba place header and basmala on their own printed lines; they are counted when computing 1-based physical `line` numbers on each page, then skipped when emitting word refs.)
     - `ayahs`: all remaining text paragraphs.
   - Maintain a page list `pages = [[]]`. Walk child nodes of each `<w:p>` in order:
     - On `<w:t>`: append text to the current line buffer.
     - On `<w:br/>` **with** `w:type="page"`: flush non-empty buffer to the current page as `(kind, surah, text)`, and push a new empty page to `pages`. (Do **not** split on `<w:lastRenderedPageBreak/>`, which is Word's cached render hint and occurs `471` times independently of the `603` explicit `<w:br w:type="page"/>` breaks.)
     - On `<w:br/>` **without** `w:type="page"`: flush non-empty buffer to the current page as `(kind, surah, text)` — this marks each printed line ending.
     - At end of `<w:p>`: flush any non-empty buffer to the current page.
3. **Tokenization & `[surah, ayah, ordinal]` emission:**
   - Maintain `curSurah`, `curAyah` (starts at `1` whenever `surah` advances), and `curOrd` (`0`-based counter incremented per word within an ayah).
   - For each page `1..604` and 1-based line number `1..N` (`8` lines on pages `1..2`, `15` lines on all `602` pages `3..604`), skip `kind !== 'ayahs'`.
   - Split the line text on whitespace (`.trim().split(/\s+/u)` handles both ASCII spaces and `\u00a0` non-breaking spaces used before ayah numbers).
   - Ignore standalone ornamental tokens matching `/^[۞۩]+$/u`.
   - For each remaining token:
     - If it is pure Arabic-Indic digits `/^[٠-٩]+$/u`: parse `ayahNum`, assert `ayahNum === curAyah`, emit `[surah, curAyah, 0]` marker ref, increment `curAyah`, and reset `curOrd = 0`.
     - If it ends with Arabic-Indic digits `/^(.+?)([٠-٩]+)$/u`: strip digits -> word token (`wPart`), emit `[surah, curAyah, ++curOrd]` (unless `wPart` is purely ornamental), assert `ayahNum === curAyah`, emit `[surah, curAyah, 0]`, increment `curAyah`, and reset `curOrd = 0`.
     - Otherwise: emit `[surah, curAyah, ++curOrd]`.
4. **Cross-page ayahs:**
   - Four madani ayahs split across a page boundary without special casing — flushing at `<w:br w:type="page"/>` preserves the split naturally. For example, Surah `4` ayah `44` places word ordinals `8..14` on page `85` line `15` and word ordinals `15..23` plus end marker `0` on page `86` line `1`.
5. **Mandatory build-time audit before writing files:**
   - Assert `pages.length === 604`, pages `3..604` all have `15` printed lines, `0` empty `ayahs` lines, and `0` mixed-surah lines.
   - Assert exact global totals: `114` surahs, `8,819` ayah lines, `6,214` ayahs, `77,425` word refs, `6,214` markers.
   - For every `(surah, ayah)` in `public/data/quran/warsh/{1..114}.json`, compare token count and diacritic-stripped Arabic letters against the DOCX tokens: require **`0` word-count mismatches** and **`0` normalized-letter mismatches** (note: Warsh has `0` merged-word exceptions like Hafs's `37:130`).

### Source and runtime JSON schemas (compatible with existing `SurahLines`)

1. **Intermediate source (`data/sources/warsh-mushaf-layout.json`):**
   Matches `data/sources/mushaf-layout.json`:
   ```json
   {
     "source": "UthmanicWarsh V21.docx",
     "docxSha256": "647c7b737fdcde4dff854e6d6b8eebabe4c8c8adb96f3a289f4b0ea2a51c59d8",
     "pages": [
       {
         "page": 1,
         "lines": [
           {
             "line": 3,
             "words": [
               [1, 1, 1],
               [1, 1, 2],
               [1, 1, 3],
               [1, 1, 4],
               [1, 1, 5],
               [1, 1, 0],
               [1, 2, 1]
             ]
           }
         ]
       }
     ]
   }
   ```
2. **Runtime per-surah files (`public/data/mushaf/warsh/lines/{1..114}.json` + `public/data/mushaf/warsh/manifest.json`):**
   Matches `SurahLines` in [src/services/mushaf-lines/index.ts](../../src/services/mushaf-lines/index.ts) verbatim (`[ayah, ordinal]`, no redundant `surah` inside every tuple):
   ```json
   {
     "surah": 1,
     "lines": [
       {
         "page": 1,
         "line": 3,
         "words": [
           [1, 1],
           [1, 2],
           [1, 3],
           [1, 4],
           [1, 5],
           [1, 0],
           [2, 1]
         ]
       }
     ]
   }
   ```
   Because `SurahData` for Warsh has `b: 0` on every ayah, `ordinal` maps 1:1 to `storedIndex` (`ordinalRange(ayah, layoutCount, ordinal) === [ordinal, ordinal]`), `buildMushafLineWords` works with `riwaya` passed through (preserving `WARSH_AHKAM_PRECEDENCE` on overlapping codepoints), `FollowAlongPanel` swaps `loadSurahLines(surah, { basePath: '/data/mushaf/warsh/lines' })` when `riwaya === Riwaya.Warsh`, and `cacheOfflineFollowAlongAssets` includes `/data/mushaf/warsh/lines/${surah}.json` (already matched by the `/data/mushaf/` service worker route in [src/sw.ts](../../src/sw.ts)).

---

## Independent verification checklist for another project

When porting this three-part Warsh pipeline to another app, verify these invariants in CI:

1. **Digest lock:** Verify SHA-256 digests on the QUD text blob, `kfgqpc-warsh.ttf`, `warsh-tajweed.json`, `warsh-2.1.zip`, and `UthmanicWarsh V21.docx` before building derived outputs.
2. **No crossed riwayat:** Never index the `6,214`-ayah Warsh text or `8,819`-line KFGQPC Warsh layout with Hafs `6,236`-ayah / `8,820`-line data, and never feed al-Asbahani audio timings into the al-Azraq corpus.
3. **Bijective word counts:** Assert `corpus words === layout word refs === 77,425` and `0` per-ayah word-count diffs across all `6,214` ayahs.
4. **Line-span cross-check:** Optionally compare parsed `min/max` `(page, line)` per `(surah, ayah)` against KFGQPC `warshData_v10.json` — both agree with `0` page mismatches and `0` `line_start`/`line_end` mismatches across all `6,214` ayahs.
5. **Font cmap completeness:** Verify every non-space codepoint (`62` distinct codepoints) exists in `kfgqpc-warsh.ttf`'s TrueType `cmap` table and render multi-line & cross-page ayahs (such as `2:281` and `4:44`) visually in headless Chromium.
