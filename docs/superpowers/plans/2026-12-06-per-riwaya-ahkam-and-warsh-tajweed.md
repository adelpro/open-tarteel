# Per-Riwaya Ahkam, Warsh Tajweed & Filter Modal Fix — Re-evaluated Plan

Date: 2026-12-06
Status: locked and executed (Phase 2, Tasks 6–10)
Branch / Worktree: `feat/warsh-follow-along` (`/home/adelpro/.local/share/opencode-v2-home/opencode/worktree/ea3ebd/warsh-follow-along`)
Preceding plan: `docs/superpowers/plans/2026-12-05-warsh-follow-along.md` (Phase 1, Tasks 1–5 shipped at `315680d`)

---

## 1. Ground-Truth Findings (Why We Started Over)

Re-evaluating from first principles invalidated two major assumptions from the earlier paused draft (`scripts/quran-data/generate-warsh-tajweed.py`):

1. **No "23 blocked verses" exist in `quranic-phonemizer==3.0.5`.**
   Running `Phonemizer(riwayah="warsh", script="uthmani", stop_edition=None)` across all **6,214** verses of our pinned `data/sources/warsh-text.json` produced:
   - **6,214 / 6,214 (100.0%) exact byte-identical text matches**
   - **0 exceptions**
   - **0 text mismatches**
   - **48 distinct rule IDs** with exact character ranges, backed by authored al-Azraq classical registers (`Al-Wafi`, `Al-Nashr`, `khilaf.yaml`, `ledger.yaml`, `single_hamza.yaml`, `inclination.json`, `hamza_meetings.json`, `riwayat/warsh/lam.py`, `riwayat/warsh/raa.py`) and an internal structural validator (`validate(bundle)`).
     The earlier "23 blockers" figure came from an older upstream workstream note rather than a live run on `3.0.5`.

2. **Three defects were found in the paused untracked draft `scripts/quran-data/generate-warsh-tajweed.py`:**
   - **Yellow flood (`madd_tabii`):** It mapped `madd_tabii` (**40,672** occurrences) into `madd`. By contrast, Hafs `cpfair` (`data/sources/tajweed.json`) has only **9,028** `madd_2` annotations (small alif/waw/yaa & silah), not every ordinary long vowel. Mapping `madd_tabii` floods nearly every word and collides with `taqlil` (e.g., `93:1` `وَالضُّح۪ىٰ` carries both `taqlil` and `madd_tabii` on `ىٰ`).
   - **Discarded all Warsh-distinctive rules:** It forced Warsh into Hafs's 6 global groups, throwing away `naql` (3,176), `taqlil` (1,892), `imala` (1), `ibdal_hamza` (1,141), `tashil` (58), `ishmam` (4), `madd_mim_al_jam` (877), `madd_leen_mahmuz` (302), conditional Warsh Lam `tafkheem` (تغليظ اللام), and Warsh Raa `tarqeeq` (ترقيق الراء).
   - **Prematurely collapsed rule IDs & ignored overlap precedence:** It wrote collapsed group names (`madd`, `idgham`, …) instead of raw rule IDs (unlike Hafs `AyahData.r`), and let arbitrary iteration order decide overlaps (e.g., `2:3` `بِالَاخِرَةِ` where `َا` carries both `naql` and `madd_badal`).

3. **Hafs stays on `cpfair/quran-tajweed` (verified).**
   Probing `Phonemizer(riwayah="hafs", script="uthmani")` against our pinned Tanzil Uthmani text gave **0 / 7** exact matches (phonemizer inserts kashida `ـٰ`, omits basmala in ayah 1, and carries pause marks). Replacing Hafs would break our Tanzil verbatim invariant (D4/D5) with zero gain.

---

## 2. Candidate Paths Evaluated From the Ground Up

| Path                                                                               | Source / Licence                                                                                 | Warsh Coverage & Accuracy                                                                                                                                                                                                                                                                                     | Per-Riwaya Fit                                                    | Trade-offs / What You Lose                                                                                                                                                                                                                | Verdict                                                  |
| ---------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| **Path 1 — `quranic-phonemizer==3.0.5`**                                           | QUD Technologies, PyPI (`MIT`), rule engine + authored Warsh al-Azraq dataset                    | **6,214 / 6,214 (100%)** byte-identical to our pinned QUD Warsh text; 48 rule IDs incl. all Warsh pillars (`naql`, `taqlil`, `imala`, `ibdal_hamza`, `tashil`, `madd_badal`, `madd_mim_al_jam`, `madd_leen_mahmuz`, `lam` taghliz, `raa` tarqeeq, `ishmam`); exposes `canon_digest`                           | High — raw rule IDs map cleanly into a Warsh ahkam profile        | Only Hafs + Warsh today (no Qaloon/Duri yet); reflects one authored al-Azraq `khilaf` default profile (must disclose in About/docs); needs Python only at source-generation time (output JSON is hash-pinned so CI/builds stay Node-only) | **Recommended primary source**                           |
| **Path 2 — `M97Chahboun/ahkam_tajweed`**                                           | Rust crate `tajweed_rules` (`MIT / Apache-2.0`), Itqan `#682`                                    | Supports Hafs + Warsh with `RuleMatch { start_index, end_index }`, **but** author candidly stated on Itqan `#682` (Post #7) that rules were written primarily via AI (Gemini) + visual checks against a printed mushaf, and reviewers flagged real bugs (`التقاء الساكنين`, `مد الصلة`, Warsh Raa exceptions) | Medium                                                            | Lower scholarly provenance than Open Tarteel's trust bar; unvalidated on King Fahd Warsh corpus encoding; adds Rust build step                                                                                                            | **Reject as primary** (optional offline diff check only) |
| **Path 3 — `quranpedia/tajweed-engine`**                                           | Quranpedia team (Eng. Mahmoud Karmoul), 182 declarative Arabic rules, JS/TS/Python, Itqan `#660` | Strong scholarly authoring and clean rule/matcher/renderer split, **but** Hafs-centric today; no verified Warsh al-Azraq rule branch against our pinned King Fahd Warsh text                                                                                                                                  | High conceptually, not ready for Warsh data                       | Cannot ship Warsh today without authoring a new Warsh rule branch ourselves                                                                                                                                                               | **Track for future Hafs / multi-riwaya**                 |
| **Path 4 — `COLR`/`CPAL` Colour Fonts or Page-Glyph Fonts**                        | QPC V4 Tajweed (QUL) / SVG mushafs                                                               | Hafs page-glyph only; no open Unicode Warsh COLR font exists matching our text                                                                                                                                                                                                                                | Conflicts with D24 & word-synced `QuranLine`                      | Loses per-character rule ranges, active-word `AhkamRuleKey` highlighting, theme contrast control, and single coordinate space                                                                                                             | **Reject**                                               |
| **Path 5 — Hybrid Pipeline (Path 1 + Raw Rule IDs + Golden Scholarly Audit Gate)** | Path 1 generator + pinned raw rule JSON + golden verse test suite in CI                          | **100%** verified text alignment + explicit regression tests on classical Warsh signature verses (`2:2`, `2:3`, `2:125`, `11:41`, `12:11`, `20:1`, `41:44`, `93:1`, etc.) + transparent khilaf documentation                                                                                                  | Highest — decouples raw data from per-riwaya UI grouping/palettes | Slightly more upfront generator & test design than a quick hardcoded map, but prevents every bug we caught in the old draft                                                                                                               | **Recommended execution path**                           |

---

## 3. Architecture: Per-Riwaya Ahkam System

Instead of one global `AHKAM_GROUPS` array in `src/services/quran-text/rules.ts`, introduce a **per-riwaya ahkam profile registry** while keeping `QuranLine` and `AhkamRuleKey` data-driven and riwaya-agnostic.

### 3.1 Data Contract (Raw Rule IDs, Never Collapsed Groups)

- `data/sources/warsh-tajweed.json` (generated once by Python script, pinned by SHA-256 in `scripts/quran-data/sources.mjs`, just like `data/sources/tajweed.json`):
  - Metadata: `schema: 1`, `phonemizer: "3.0.5"`, `canonDigest`, `variant` (active al-Azraq khilaf defaults), `textSha256`, `totals` (`verses: 6214`, `annotatedVerses`, `annotations`, `blocked: 0`, `ruleCounts`).
  - Per-verse annotations: `[rawRuleId, start, end]` in exact codepoint coordinates of `warsh-text.json`.
- **Critical filtering at generation time (avoiding raw phonemizer noise):**
  - **Exclude orthographic/non-ahkam or flooding rules:** `madd_tabii` (40,672 — ordinary 2-count vowels), `izhar`, `izhar_shafawi`, `lam_qamariyyah`, `lam_shamsiyyah`, `hamza_wasl_*`, `waqf_*`, `iltiqa_*`, `pausal_alif`, `orthographic_silence`.
  - **Specialize `tafkheem` and `tarqeeq`:** In `quranic-phonemizer`, generic `tafkheem` (27,480) fires on every emphatic letter (`ص ض ط ظ ق غ خ`) and generic `tarqeeq` (59,149) fires on every non-emphatic letter. Emit **only** the conditional Warsh weight rules:
    - `warsh_lam_taghliz`: `tafkheem` on `ل` (decision needed: Warsh `ص/ط/ظ` triggers only, or also Lafz al-Jalalah `الله` — see Open Decisions below).
    - `warsh_raa_tarqeeq`: `tarqeeq` on `ر` (Warsh's signature Raa tarqeeq).
  - **Emit all Warsh-distinctive + shared voiced ahkam raw IDs:**
    - Shared: `madd_muttasil`, `madd_munfasil`, `madd_lazim`, `madd_arid_lissukun`, `madd_leen`, `madd_silah`, `ghunnah_mushaddadah`, `qalqala_sughra`, `qalqala_kubra`, `qalqala_akbar`, `idgham_bi_ghunnah`, `idgham_bila_ghunnah`, `idgham_shafawi`, `idgham_mutajanisayn_kamil`, `idgham_mutajanisayn_naqis`, `idgham_mutaqaribayn`, `ikhfaa`, `ikhfaa_shafawi`, `iqlab` (and evaluate whether `idgham_mutamathilayn` stays in `idgham` or is excluded to match Hafs `cpfair`).
    - Warsh-specific: `naql`, `ibdal_hamza`, `tashil`, `taqlil`, `imala`, `madd_badal`, `madd_mim_al_jam`, `madd_leen_mahmuz`, `ishmam`, `warsh_lam_taghliz`, `warsh_raa_tarqeeq`.
- `scripts/quran-data/build-warsh.mjs` merges `data/sources/warsh-tajweed.json` into `public/data/quran/warsh/{1..114}.json` (`AyahData.r`) and records the tajweed source identity, SHA-256, `canonDigest`, and annotation totals in `public/data/quran/warsh/manifest.json`.

### 3.2 Multi-Rule Overlap Preservation

In Warsh, a single letter legitimately carries two voiced rules at once (for example `2:3` `بِالَاخِرَةِ`: `َا` has both `naql` and `madd_badal`; `2:125` `أَضْطَرُّهُۥٓ`: `ۥٓ` has both `madd_munfasil` and `madd_silah`).

- Upgrade `AyahChar` in `src/services/quran-text/rules.ts`:
  - Keep `rule: string | null` as the **winning display rule** determined by the active riwaya's explicit **precedence order** (e.g., for Warsh: `taqlil`/`imala` > `naql`/`ibdal_hamza`/`tashil` > `warsh_lam_taghliz`/`warsh_raa_tarqeeq` > `madd_*` > `qalqalah`/`ghunnah`/`idgham`/`ikhfa`/`iqlab`), so Warsh-signature rules are never hidden behind a broader rule.
  - Add `rules: readonly string[]` (all raw rules covering that codepoint) so `ruleGroupsForWord()` lights up **every** active group in `AhkamRuleKey` (on `بِالَاخِرَةِ`, both `نقل` / `تخفيف الهمز` AND `مد` AND `ترقيق الراء` highlight together).

### 3.3 Per-Riwaya Ahkam Profile Registry (`ahkamProfileForRiwaya`)

```ts
export interface RiwayaAhkamProfile {
  riwaya: Riwaya;
  /** Ordered display groups shown in AhkamRuleKey / TajweedLegend. */
  groups: readonly AhkamGroup[];
  /** Precedence order when multiple rules cover the same codepoint (first wins). */
  precedence: readonly AhkamGroup[];
  /** Maps raw dataset rule IDs for this riwaya to a display group. */
  ruleToGroup: Readonly<Record<string, AhkamGroup>>;
}
```

- **Hafs profile (`Riwaya.Hafs`):** Exact existing 6 groups (`madd`, `ghunnah`, `qalqalah`, `idgham`, `ikhfa`, `iqlab`) + existing `cpfair` map. **Zero visual or behavioural change for Hafs.**
- **Other riwayat without a verified ahkam dataset (e.g., `Qaloon`):** `ahkamProfileForRiwaya(riwaya)` returns `null`, and `FollowAlongPanel` hides `AhkamRuleKey` cleanly — replacing the hardcoded `riwaya !== Riwaya.Warsh` check at `src/components/follow-along-panel.tsx:343`.
- **Warsh profile (`Riwaya.Warsh`) — two granularity options to choose from:**

#### Option W1 — Compact Warsh (9 groups: 6 shared + 3 Warsh pillars) _(Recommended)_

| #   | Group ID   | Arabic Label | English Label  | Included Raw Warsh Rule IDs                                                                                                                                             |
| --- | ---------- | ------------ | -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | `madd`     | مد           | Madd           | `madd_muttasil`, `madd_munfasil`, `madd_lazim`, `madd_arid_lissukun`, `madd_leen`, `madd_silah`, `madd_badal`, `madd_mim_al_jam`, `madd_leen_mahmuz`, `madd_yaa_zawaid` |
| 2   | `ghunnah`  | غنة          | Ghunnah        | `ghunnah_mushaddadah`                                                                                                                                                   |
| 3   | `qalqalah` | قلقلة        | Qalqalah       | `qalqala_sughra`, `qalqala_kubra`, `qalqala_akbar`                                                                                                                      |
| 4   | `idgham`   | إدغام        | Idgham         | `idgham_bi_ghunnah`, `idgham_bila_ghunnah`, `idgham_shafawi`, `idgham_mutajanisayn_kamil`, `idgham_mutajanisayn_naqis`, `idgham_mutaqaribayn`                           |
| 5   | `ikhfa`    | إخفاء        | Ikhfa          | `ikhfaa`, `ikhfaa_shafawi`                                                                                                                                              |
| 6   | `iqlab`    | إقلاب        | Iqlab          | `iqlab`                                                                                                                                                                 |
| 7   | `hamz`     | نقل وإبدال   | Naql & Ibdal   | `naql`, `ibdal_hamza`, `tashil`                                                                                                                                         |
| 8   | `taqlil`   | تقليل وإمالة | Taqlil & Imala | `taqlil`, `imala`                                                                                                                                                       |
| 9   | `lam_raa`  | تغليظ وترقيق | Lam & Raa      | `warsh_lam_taghliz`, `warsh_raa_tarqeeq`                                                                                                                                |

- **Why recommended:** Keeps the total legend to **9 distinct hues** (still separable in both light and dark modes without rainbow fatigue, wraps cleanly into 2 balanced rows on mobile), highlights every major pillar that distinguishes Warsh al-Azraq from Hafs, and keeps raw rule IDs in the data so splitting later is a UI-only change.

#### Option W2 — Detailed Warsh (11 groups — Dar Al-Maarifah Warsh granularity)

Splits Group 7 into `naql` (نقل) + `ibdal_tashil` (إبدال وتسهيل), splits Group 9 into `taghliz_lam` (تغليظ اللام) + `tarqeeq_raa` (ترقيق الراء), and optionally splits `madd_badal` (مد بدل) out of `madd` (12 groups).

- **Trade-off:** Higher pedagogical specificity per rule, **but** 11–12 distinct colours degrade visual distinguishability on both light and dark surfaces and crowd the `AhkamRuleKey` bar on small mobile screens.

_(Note: `ishmam` occurs only 4 times in the entire Warsh mushaf — `11:77`, `12:11`, `29:33`, `67:27`. Keep its raw ID in the JSON; either fold it into a note/uncoloured or include it in `taqlil`/special marks rather than dedicating a permanent legend slot for 4 words.)_

### 3.4 Visual & Design Discipline

- Load `design-taste-frontend` before finalizing the new Warsh `--tajweed-*` CSS colour tokens in light/dark themes and before touching `reciter-filters.tsx` and `AhkamRuleKey`, and run browser verification on desktop + mobile.
- All new Arabic UI labels and About-page copy go through `uslub` (`run_gate` + `fasaha`).

---

## 4. Additional Suggestions & Phased Roadmap

### Included in Phase 2 (This Sprint)

1. **Track A — Per-Riwaya Ahkam Engine + Warsh Tajweed Bundle (Path 5)**
   - Replace the untracked draft `scripts/quran-data/generate-warsh-tajweed.py` with the clean raw-ID generator + SHA-256 pin + `canon_digest`.
   - Refactor `src/services/quran-text/rules.ts`, `src/services/follow-along/ahkam.ts`, `QuranLine`, `AhkamRuleKey`, `TajweedLegend`, and `FollowAlongPanel` to use `ahkamProfileForRiwaya(riwaya)`.
   - Add golden scholarly verse tests (`2:2`, `2:3`, `2:125`, `11:41`, `12:11`, `20:1`, `41:44`, `93:1`) and update `scripts/quran-data/verify.mjs`.
2. **Track B — Reciter Filters Modal Double Scrollbar Fix (`src/components/reciter-filters.tsx`)**
   - Root cause verified in `src/components/reciter-filters.tsx:114,133`: `<dialog>` has `lg:h-fit lg:max-h-[80dvh]` with no `overflow-hidden` / flex column, while the body uses `lg:max-h-[calc(80dvh-7rem)]` (112 px) even though header (56 px) + footer (68 px) = 124 px, creating a 12 px outer scroll alongside the inner scroll.
   - Fix: add `open:flex open:flex-col overflow-hidden max-h-[85dvh] lg:max-h-[80dvh]` to `<dialog>` (using `open:` so closed dialogs retain browser `display: none`), `shrink-0` on header and footer, and `min-h-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-contain` on the body (removing the hardcoded `calc(80dvh - 7rem)` math). Verify desktop + mobile in browser.
3. **Track C — Honest Docs & About Page Update**
   - Amend Decision **D29** in `docs/follow-along/decisions.md` (reflecting 6,214/6,214 exact coverage on `3.0.5`, per-riwaya ahkam profiles, and explicit al-Azraq khilaf defaults).
   - Update `docs/follow-along/data-sources.md` and `docs/follow-along/audit-results.md` with exact measured Warsh tajweed counts, SHA-256, `canonDigest`, and khilaf profile.
   - Update `src/components/follow-along-about.tsx` and `src/locales/{ar,en,de}.json` (gating Arabic via `uslub`) to display Warsh tajweed source/digest from `public/data/quran/warsh/manifest.json` and state explicitly that annotations follow Warsh via al-Azraq defaults and do not score recitation.

### Suggested Follow-Up Tracks (Phase 3 — Separate PRs, Not Blocking Phase 2)

1. **Warsh Focus Toggle ("Warsh differences only" vs "All ahkam"):**
   Because raw rule IDs live in the bundle and the profile registry knows which groups are Warsh-specific, a lightweight Settings or legend toggle can let learners hide the 6 shared Hafs rules and highlight _only_ Warsh-specific rules (`naql`, `ibdal`, `tashil`, `taqlil`, `lam`/`raa`, `madd_badal`) when transitioning from Hafs to Warsh.
2. **Tap/Hover Word Rule Inspector:**
   Because raw rule IDs (`madd_badal`, `madd_mim_al_jam`, `naql`, `tashil`, `ibdal_hamza`, `taqlil`, `imala`) are preserved in `public/data/quran/warsh/{surah}.json`, tapping a word on pause can display its exact Arabic rule name(s) (matching `quranic-phonemizer`'s rule catalogue) with zero data-format migration.
3. **Printed Warsh Mushaf Line Layout:**
   Dedicated spike to evaluate QUL's `qpc-warsh` word-by-word data, `quran-ws/quran-svg`, and Itqan `#382` (`qiraat-ayah-map`) for a verified 15-line Madinah Warsh line-membership bundle to replace the ayah-line fallback.
4. **Additional Riwayat (`Qaloon`, `AlDoori*`, `Shuaba`):**
   With `ahkamProfileForRiwaya(riwaya)` and per-riwaya text bundles already in place, future riwayat only need (a) pinned verbatim text + font coverage check, (b) audited word-timing allowlist, and (c) a verified ahkam source + profile entry.

---

## 5. Phase 2 Task Breakdown (Ready Once Approved)

### Task 6: Pinned Warsh Tajweed Generator & Data Pipeline

- **Files:** Replace `scripts/quran-data/generate-warsh-tajweed.py`, modify `scripts/quran-data/sources.mjs`, `scripts/quran-data/build-warsh.mjs`, `scripts/quran-data/verify.mjs`, `package.json`.
- Generate and pin `data/sources/warsh-tajweed.json` (raw rule IDs, `warsh_lam_taghliz`, `warsh_raa_tarqeeq`, excluding `madd_tabii` and orthographic noise).
- Merge annotations into `public/data/quran/warsh/{1..114}.json`, publish tajweed digest + `canonDigest` + counts in `public/data/quran/warsh/manifest.json`.
- Add build-time verification gates: 6,214/6,214 verses matched, 0 out-of-bounds ranges, 0 unknown raw rule IDs, byte-identical regeneration.

### Task 7: Per-Riwaya Ahkam Registry, Multi-Rule Overlap & UI Wiring

- **Files:** Modify `src/services/quran-text/rules.ts`, `src/services/quran-text/rules.test.ts`, `src/services/follow-along/ahkam.ts`, `src/services/follow-along/ahkam.test.ts`, `src/components/quran-line.tsx`, `src/components/quran-line.test.tsx`, `src/components/ahkam-rule-key.tsx`, `src/components/tajweed-legend.tsx`, `src/components/tajweed-legend.test.tsx`, `src/components/follow-along-panel.tsx`, `src/components/follow-along-panel.test.tsx`, CSS theme tokens.
- Implement `ahkamProfileForRiwaya(riwaya)` with `Hafs` (6 groups, unchanged) and `Warsh` (chosen option W1 or W2) profiles, plus `null` for unsupported riwayat.
- Preserve multi-rule overlaps (`AyahChar.rules`) + explicit per-riwaya precedence for character colouring.
- Add golden scholarly verse tests (`2:2`, `2:3`, `2:125`, `11:41`, `12:11`, `20:1`, `41:44`, `93:1`) and verify contrast on light/dark themes.

### Task 8: Reciter Filters Modal Double Scrollbar Fix

- **Files:** Modify `src/components/reciter-filters.tsx` (and add/update component test).
- Replace hardcoded `calc(80dvh - 7rem)` with `open:flex open:flex-col overflow-hidden` dialog + `shrink-0` header/footer + single `min-h-0 flex-1 overflow-y-auto` body.
- Verify single scrollbar on desktop (1296×894) and mobile viewports via browser check.

### Task 9: Documentation, About Page & Translations

- **Files:** Modify `docs/follow-along/decisions.md`, `docs/follow-along/data-sources.md`, `docs/follow-along/audit-results.md`, `docs/follow-along/README.md`, `src/components/follow-along-about.tsx`, `src/locales/{ar,en,de}.json`.
- Run all Arabic copy through `uslub` (`run_gate` + `fasaha`).
- Read all Warsh tajweed counts and hashes from `public/data/quran/warsh/manifest.json` (never hardcoded).

### Task 10: Full Verification, Rebuild & Deploy

- Run `yarn data:verify`, `yarn lint`, `npx tsc --noemit`, `npx vitest --run`.
- Browser-verify Warsh ahkam rendering + legend + filter modal on desktop and mobile.
- Rebuild OpenNext bundle and deploy to `https://open-tarteel.adelpro.workers.dev` and smoke-test live endpoints.

---

## 6. Locked Decisions

1. **Warsh group granularity:** **Option W1 (9 groups)** — 6 shared (`madd`, `ghunnah`, `qalqalah`, `idgham`, `ikhfa`, `iqlab`) + 3 Warsh pillars (`hamz`: `نقل وإبدال`, `taqlil`: `تقليل وإمالة`, `lam_raa`: `تغليظ وترقيق`); Hafs remains 6 groups unchanged.
2. **Lam taghliz scope (`warsh_lam_taghliz`):** **Warsh `ص/ط/ظ + ل` triggers only** (275 spans across the mushaf), excluding Lafz al-Jalalah to match Hafs behaviour.
3. **Warsh Focus Toggle ("Warsh rules only" vs "All ahkam"):** Deferred to Phase 3 so Phase 2 ships clean and fast.
4. **Tariq scope (`ورش عن نافع عن طريق الأزرق`):** Both the Warsh Qur'an text, the `quranic-phonemizer==3.0.5` ahkam dataset (`tariq="al-azraq"`), and audited recitations are scoped strictly to Warsh via al-Azraq; al-Asbahani recitations are excluded in the probe and runtime capability gate.
