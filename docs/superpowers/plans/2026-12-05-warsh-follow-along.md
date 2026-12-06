# Warsh follow-along Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Show a word-synced Warsh ayah line in the existing follow-along mode, using Amiri regular or the unmodified KFGQPC Warsh face, with the Hafs data technique and renderer reused unchanged.

**Architecture:** Add a riwaya dimension only at the data and settings edges: a pinned Warsh text bundle keyed by `(surah, ayah)`, an ayah-number map to the provider's 6,236-verse space, and a per-recitation audited allowlist. `QuranLine`, `word-timings.ts` and `follow-along/index.ts` stay untouched; `FollowAlongPanel` selects the data path and font, and uses the existing ayah-line fallback.

**Tech Stack:** Next.js 15, TypeScript, Jotai, CSS modules, existing `scripts/quran-data`, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-05-warsh-follow-along-design.md`

## Global Constraints

- Bundled KFGQPC Warsh font: SHA-256 `57e48b5ac7bd7c17fb1f727853376dc9fd01e49d7cfad4dc851981991159cca1`, **unmodified**, with `public/fonts/KFGQPC-WARSH-EULA.txt` shipped verbatim.
- Warsh text source: SHA-256 `c65267308a52de126376c0fa9a3e1e04532e090c7eb578cc3d78c074f4b4302d`, 6,214 verses / 77,425 words.
- Amiri regular only; `Amiri Quran` is rejected for lacking `U+065E` and `U+06D2`.
- Verbatim text; derive word indices; no text normalisation or editing.
- Keep repeated timing intervals; drop malformed/out-of-range rows; 85% per-ayah coverage fallback.
- Offline-first: fonts and data ship locally. All three locales (`ar`, `en`, `de`) stay in sync.
- Every percentage and hash shown in the UI comes from a manifest.
- Warsh is opt-in, default off, and audited per recitation. No global removal of the `not-hafs` gate.
- No Warsh tajweed colours yet; no printed Warsh line layout yet.

## Review Focus

- A stored Hafs font choice with a Warsh reciter must resolve to a valid Warsh face, never DigitalKhatt — Task 1.
- A provider ayah absent from the 6,214-verse Warsh corpus (e.g. `2:286`) must not crash or silently drop the line — Task 2.
- A malformed or out-of-range timing row must be dropped without changing the fallback logic — Task 3.
- A font missing any Warsh corpus codepoint must fail the build — Task 1.
- A non-audited Warsh reciter must stay blocked even when the opt-in is on — Task 3.

---

### Task 1: Warsh faces and the riwaya-aware font selector

**Files:**

- Create: `public/fonts/kfgqpc-warsh.ttf`, `public/fonts/KFGQPC-WARSH-EULA.txt`
- Create: `src/constants/scripture-font.test.ts`
- Modify: `src/constants/scripture-font.ts`, `src/components/follow-along.module.css`, `src/app/(ar)/settings/page.tsx`, `src/components/follow-along-panel.tsx`, `src/components/player.tsx`, `src/locales/ar.json`, `src/locales/en.json`, `src/locales/de.json`, `scripts/quran-data/verify.mjs`

**Interfaces:**

- Produces: `ScriptureFont = 'amiri' | 'digitalkhatt' | 'warsh'`
- Produces: `warshScriptureFontAtom = createAtomWithStorage<ScriptureFont>('warsh-scripture-font', 'warsh')`, restricted to `'warsh' | 'amiri'`.
- Produces: `fontForRiwaya(riwaya: Riwaya, hafsFont: ScriptureFont, warshFont: ScriptureFont): ScriptureFont` — Hafs → hafsFont; Warsh → warshFont; all other riwayat → `'amiri'`.
- Produces: `SCRIPTURE_FONT_METRICS.warsh = { maxFontSize: 21, minFontSize: 10 }`
- Consumes: `Riwaya` from `@/types`; `scriptureFontAtom` (existing Hafs face).

- [ ] **Step 1: Write the failing font-selection test**

```ts
it('uses the Warsh face only for Warsh reciters', () => {
  expect(fontForRiwaya(Riwaya.Warsh, 'digitalkhatt', 'warsh')).toBe('warsh');
  expect(fontForRiwaya(Riwaya.Warsh, 'digitalkhatt', 'amiri')).toBe('amiri');
  expect(fontForRiwaya(Riwaya.Hafs, 'digitalkhatt', 'warsh')).toBe(
    'digitalkhatt'
  );
  expect(fontForRiwaya(Riwaya.Qaloon, 'digitalkhatt', 'warsh')).toBe('amiri');
});
```

- [ ] **Step 2: Run it to see it fail**

Run: `npx vitest --run src/constants/scripture-font.test.ts`
Expected: FAIL, `fontForRiwaya` is not exported.

- [ ] **Step 3: Add the unmodified font and its EULA**

Copy the blob with SHA-256 `57e48b5a…` to `public/fonts/kfgqpc-warsh.ttf`; write the EULA extracted from name-table ID 13 verbatim to `public/fonts/KFGQPC-WARSH-EULA.txt`. Do not subset or modify the font binary.

- [ ] **Step 4: Add the CSS face**

Add `@font-face { font-family: 'KFGQPC Warsh'; src: url('/fonts/kfgqpc-warsh.ttf') format('truetype'); font-display: swap; }` and a `.line[data-scripture-font='warsh']` rule with `'KFGQPC Warsh', var(--font-amiri), serif` to `follow-along.module.css`.

- [ ] **Step 5: Implement the font selector helper**

Add `warshScriptureFontAtom` to `src/jotai/atom.ts`, implement `fontForRiwaya` in `scripture-font.ts`, and add the `warsh` metrics entry.

- [ ] **Step 6: Run the font-selection test**

Run: `npx vitest --run src/constants/scripture-font.test.ts`
Expected: PASS.

- [ ] **Step 7: Add a second face control in Settings**

Keep the existing Hafs `Segmented<ScriptureFont>` unchanged. Add a second `Segmented<ScriptureFont>` beside it, bound to `warshScriptureFontAtom`, with options KFGQPC Warsh (`'warsh'`) and Amiri (`'amiri'`). Add `settings.warshScriptureFont`, `settings.warshScriptureFontDigitalKhatt`-style label keys and a distinct description in all three locales. Do not filter either control by the currently selected reciter.

- [ ] **Step 8: Pass riwaya to the panel and choose the face there**

Add `riwaya: Riwaya` to `FollowAlongPanelProps`; pass it from `player.tsx`; read both face atoms and call `fontForRiwaya(riwaya, scriptureFont, warshScriptureFont)` before reading `SCRIPTURE_FONT_METRICS` and before setting `scriptureFont` on `QuranLine`.

- [ ] **Step 9: Commit the binary, EULA, code and tests**

The font-coverage build gate is in Task 2 because it consumes the pinned Warsh corpus produced there.

```bash
git add public/fonts src/constants/scripture-font.ts src/constants/scripture-font.test.ts src/components/follow-along.module.css src/app/'(ar)'/settings/page.tsx src/components/follow-along-panel.tsx src/components/player.tsx src/locales scripts/quran-data/verify.mjs
git commit -m "feat(follow-along): add Warsh faces and riwaya-aware font choice"
```

---

### Task 2: Pinned Warsh text bundle and ayah map

**Files:**

- Create: `scripts/quran-data/fetch-warsh-text.mjs`, `scripts/quran-data/warsh-ayah-map.mjs`
- Create: `src/services/quran-text/warsh.test.ts`
- Modify: `scripts/quran-data/sources.mjs`, `scripts/quran-data/build.mjs`, `scripts/quran-data/verify.mjs`, `package.json`
- Generate: `public/data/quran/warsh/{1..114}.json`, `public/data/quran/warsh/ayah-map.json`, `public/data/quran/warsh/manifest.json`

**Interfaces:**

- Produces: `loadSurah(surah, { basePath: '/data/quran/warsh' })` returns the existing `SurahData` shape with `annotations: []` for every ayah.
- Produces: `resolveWarshAyah(map: WarshAyahMap, surah: number, providerAyah: number): number | null`.
- Consumes: the pinned QUD corpus and the project's 6,236-verse index.

- [ ] **Step 1: Write the failing map test**

```ts
it('maps a normal ayah and marks an absent one as null', () => {
  expect(resolveWarshAyah(map, 2, 1)).toBe(1);
  expect(resolveWarshAyah(map, 2, 286)).toBeNull();
});
```

- [ ] **Step 2: Run it to see it fail**

Run: `npx vitest --run src/services/quran-text/warsh.test.ts`
Expected: FAIL, `resolveWarshAyah` is not exported.

- [ ] **Step 3: Fetch and pin the corpus**

`fetch-warsh-text.mjs` downloads the QUD blob by SHA-256, verifies the digest `c6526730…`, writes `data/sources/warsh-text.json` (gitignored), and `--check` verifies without network. Add the pin to `sources.mjs` alongside `LAYOUT`.

- [ ] **Step 4: Build the per-surah bundle**

Extend `build.mjs` to emit `public/data/quran/warsh/{surah}.json` from the word records: group by `(surah, ayah)`, join word `text` with one U+0020, set `wordCount` from the word records, and set `basmalaWords` using the same normalised-letter detection as the Hafs builder. Set `annotations` to `[]` for every ayah. Write `manifest.json` with source hashes, 6,214 verses, 77,425 words and a corpus fingerprint.

- [ ] **Step 5: Build the ayah map**

`warsh-ayah-map.mjs` emits `{ "2:1": 1, …, "2:286": null }` for all 6,236 provider verses. Derive it from the 51 surahs whose counts differ, then validate by comparing the corpus word count per mapped verse with MP3Quran v4 word-timing maximum indices for reciter 14 across all 114 surahs. Any mismatch fails generation.

- [ ] **Step 6: Implement the resolver and verification**

Implement `resolveWarshAyah`; add to `verify.mjs` the invariants: 114 files, 6,214 verses, 77,425 words, 6,236 map keys, byte-identical regeneration, no annotations. Add `data:fetch:warsh` and `data:check:warsh` scripts to `package.json`.

- [ ] **Step 7: Run build and verification**

Run: `yarn data:fetch:warsh --check && yarn data:build && yarn data:verify && npx vitest --run src/services/quran-text/warsh.test.ts`
Expected: all pass; regeneration byte-identical.

- [ ] **Step 8: Add the font-coverage build gate**

In `scripts/quran-data/verify.mjs`, assert that every codepoint used by the pinned Warsh corpus exists in `public/fonts/kfgqpc-warsh.ttf` and in the Amiri face. A missing codepoint exits non-zero. This consumes the Warsh corpus, so it cannot run in Task 1.

- [ ] **Step 9: Commit**

```bash
git add scripts/quran-data package.json public/data/quran/warsh src/services/quran-text/warsh.test.ts
git commit -m "feat(follow-along): pin Warsh text bundle, ayah map and font gate"
```

---

### Task 3: Warsh provider probe and recitation gate

**Files:**

- Create: `scripts/probe-warsh-v4.mjs`, `src/services/reciters/follow-along-warsh-v4-ids.generated.ts`, `src/services/reciters/capabilities.warsh.test.ts`
- Modify: `src/services/reciters/capabilities.ts`, `package.json`

**Interfaces:**

- Produces: `FOLLOW_ALONG_WARSH_V4_IDS: ReadonlySet<string>` generated from the probe.
- Produces: `FollowAlongBlock` gains `'warsh-unaudited'`.
- Consumes: `repairAyah` coverage from `src/services/timings/word-timings.ts` and the Task 2 ayah map.

- [ ] **Step 1: Write the failing gate test**

```ts
it('blocks Warsh until the recitation is audited and opted in', () => {
  const moshaf = { id: '14', riwaya: Riwaya.Warsh, hasTimings: true };
  expect(
    followAlongBlockReason(LinkSource.MP3QURAN_V4, moshaf, true, false)
  ).toBe('warsh-unaudited');
  expect(
    followAlongBlockReason(LinkSource.MP3QURAN_V4, moshaf, true, true)
  ).toBeNull();
});
it('drops malformed and out-of-range Warsh timing rows', () => {
  const rows = [
    { ayah: 1, word: 1, startMs: 0, endMs: 100 },
    { ayah: 1, word: 99, startMs: 0, endMs: 100 },
    { ayah: 1, word: 2, startMs: 100, endMs: 50 },
  ];
  expect([...repairAyah(rows, 2).words.keys()]).toEqual([1]);
});
```

- [ ] **Step 2: Run it to see it fail**

Run: `npx vitest --run src/services/reciters/capabilities.warsh.test.ts`
Expected: FAIL.

- [ ] **Step 3: Probe and generate the allowlist**

Probe the five `warsh_an_nafi` recitations (`14, 16, 26, 27, 50`) on surahs `1, 2, 9, 18, 36, 49, 55, 67, 87, 114`; apply the same pooled 85% rule as the Hafs probe, using the Task 2 map for word counts. Write passing IDs to `follow-along-warsh-v4-ids.generated.ts`. Fail the script on transport errors so a partial run cannot publish a list.

- [ ] **Step 4: Extend the gate**

Add a fourth parameter `warshEnabled = false` to `followAlongBlockReason`. For `Riwaya.Warsh`, return `'warsh-unaudited'` unless `source === MP3QURAN_V4`, the ID is in `FOLLOW_ALONG_WARSH_V4_IDS`, and `warshEnabled` is true. Leave the Hafs branch unchanged. Update every test that calls the function with the new default.

- [ ] **Step 5: Run the gate tests**

Run: `npx vitest --run src/services/reciters/capabilities.warsh.test.ts src/services/reciters/capabilities.test.ts`
Expected: PASS; existing Hafs assertions unchanged.

- [ ] **Step 6: Commit**

```bash
git add scripts/probe-warsh-v4.mjs src/services/reciters package.json
git commit -m "feat(follow-along): audit and gate Warsh v4 recitations"
```

---

### Task 4: Panel wiring, opt-in setting and fallback

**Files:**

- Modify: `src/jotai/atom.ts`, `src/app/(ar)/settings/page.tsx`, `src/components/follow-along-panel.tsx`, `src/components/player.tsx`, `src/components/reciters-list.tsx`, `src/components/follow-along-panel.test.tsx`, `src/locales/ar.json`, `src/locales/en.json`, `src/locales/de.json`

**Interfaces:**

- Produces: `warshFollowAlongAtom = createAtomWithStorage<boolean>('warsh-follow-along', false)`.
- Consumes: `resolveWarshAyah`, `fontForRiwaya`, `FOLLOW_ALONG_WARSH_V4_IDS`, `followAlongBlockReason(..., warshEnabled)`, `canUseFollowAlong` extended with the Warsh opt-in.

- [ ] **Step 1: Write the failing panel test**

```tsx
it('renders Warsh text, no ahkam key, and the ayah-line fallback', () => {
  render(
    <FollowAlongPanel
      audio={null}
      source={LinkSource.MP3QURAN_V4}
      moshafId="14"
      surah={2}
      riwaya={Riwaya.Warsh}
    />
  );
  expect(screen.getByText(/الْحَمْدُ/)).toBeTruthy();
  expect(screen.queryByRole('list', { name: /ahkam/i })).toBeNull();
});
```

- [ ] **Step 2: Run it to see it fail**

Run: `npx vitest --run src/components/follow-along-panel.test.tsx`
Expected: FAIL, `riwaya` prop is not accepted.

- [ ] **Step 3: Add the opt-in setting**

Add `warshFollowAlongAtom` with storage key `warsh-follow-along`, default `false`. Add a settings row under Follow-along with a Switch and an experimental warning; add `settings.warshFollowAlong*` keys in all three locales.

- [ ] **Step 4: Wire the panel**

For `Riwaya.Warsh`, call `loadSurah(surah, { basePath: '/data/quran/warsh' })`, map the active provider ayah with `resolveWarshAyah`, keep `printedLine = null` so the existing ayah-line path renders, and hide `AhkamRuleKey`. Pass `resolveScriptureFont(scriptureFont, riwaya)` to `QuranLine` and its metrics. For Hafs, leave the printed-line path untouched.

- [ ] **Step 5: Pass the gate state from Player**

In `player.tsx`, pass `riwaya` and compute the block with `followAlongBlockReason(source, moshaf, isOnline, warshEnabled)`; when `warshFollowAlongAtom` is false, the returned `'warsh-unaudited'` reason disables the mode with the existing reason UI.

- [ ] **Step 6: Update the reciter-list follow-along filter**

In `reciters-list.tsx`, read `warshFollowAlongAtom`; change the `followAlongOnly` filter at line 158 to `canUseFollowAlong(r.source, r.moshaf, true, warshEnabled)`. Keep the existing `enabledSourcesAtom`, riwaya and download filters unchanged. Toggling the Warsh setting in Settings must add/remove audited Warsh recitations from the "Follow-along only" result immediately.

- [ ] **Step 7: Run tests and type check**

Run: `npx vitest --run src/components/follow-along-panel.test.tsx && npx tsc --noemit`
Expected: PASS.

- [ ] **Step 8: Commit**

```bash
git add src/jotai/atom.ts src/components src/locales
git commit -m "feat(follow-along): wire Warsh line and reciter filter behind opt-in setting"
```

---

### Task 5: Documentation and attribution

**Files:**

- Modify: `docs/follow-along/README.md`, `docs/follow-along/data-sources.md`, `docs/follow-along/decisions.md`, `docs/follow-along/audit-results.md`, `src/components/follow-along-about.tsx`

**Interfaces:**

- Consumes: manifest values from Task 2 and probe results from Task 3.

- [ ] **Step 1: Add source rows**

In `data-sources.md`, add the Warsh text pin, the font hash and EULA path, the MP3Quran v4 Warsh allowlist size, and the codepoint-coverage result. State explicitly that Amiri Quran is not used.

- [ ] **Step 2: Amend decisions**

Add D26 (Warsh via pinned QUD corpus, ayah-line first), D27 (Amiri regular and unmodified KFGQPC Warsh, Amiri Quran rejected), D28 (per-recitation Warsh audit behind an opt-in), D29 (no Warsh colours until overlay is complete). Amend D12 to say Hafs plus audited Warsh.

- [ ] **Step 3: Update accuracy copy**

In `README.md`, `audit-results.md` and the About block, report only measured Warsh numbers from the manifest/probe; do not type percentages. State that no timing accuracy or tajweed correctness is claimed.

- [ ] **Step 4: Verify and commit**

Run: `yarn lint && npx tsc --noemit && npx vitest --run`
Expected: PASS.

```bash
git add docs/follow-along src/components/follow-along-about.tsx
git commit -m "docs(follow-along): record Warsh sources and decisions"
```
