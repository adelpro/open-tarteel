# Scripture font picker + word anticipation — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans. Steps use checkbox (`- [ ]`) syntax.

**Goal:** Let the reader choose the follow-along scripture face (Amiri or DigitalKhatt Madina) from Settings, and optionally lead each word by 0.5 s or 1 s; the default follows the audio exactly.

**Architecture:** A persisted `scriptureFontAtom` drives a `data-scripture-font` attribute on `QuranLine`; each font gets a local asset, a CSS face, and its own fit metrics. The anticipation is one constant applied to the same clock position used for both the ayah and the word lookup, so the printed line and the highlight move together.

**Tech Stack:** Next.js 16, React 19, Jotai storage atoms, CSS modules, Vitest.

**Spec:** `docs/superpowers/specs/2026-11-28-mushaf-line-follow-along-design.md`

## Font decision

Use **two** faces, not a menu of many:

| Face                            | Role                                   | Source                                                                                                | Licence                                              |
| ------------------------------- | -------------------------------------- | ----------------------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| Amiri                           | Fallback and reference; Tanzil’s Naskh | already loaded via `next/font`                                                                        | OFL 1.1                                              |
| DigitalKhatt **Madina Quranic** | Default; optional printed-Madinah look | the 1.3 MB `digitalkhatt.otf` already used by `open-quran-view`, family `DigitalKhatt Madina Quranic` | OFL 1.1 (pin the file’s SHA and include the licence) |

**Variant:** use **Madina Quranic**. The default is DigitalKhatt; Amiri stays as the fallback. Do not use:

- `madina.woff2` from `DigitalKhatt/madinafont` — its family is **DigitalKhatt New Madina**, a modern design.
- `alshamiyafont` — **Old Madina** (1978 Dar Al-Shamiya), a different historical edition.
- `madina.otf` from `madinafont` — 13.5 MB variable font; too heavy for the player.

DigitalKhatt Madina covers every Tanzil codepoint except `U+06EA` and `U+06EB` (11:41, 12:11). Keep Amiri as the fallback, so those two marks render.

Do not add Scheherazade New or Noto Naskh in this phase. They are easy later, but each adds payload and a separate metrics/visual pass for little distinction.

## Phase 1: Font asset and CSS face

**Files:**

- Create: `public/fonts/digitalkhatt-madina.otf` (or a WOFF2 conversion of the same file)
- Create: `public/fonts/OFL-DigitalKhatt.txt`
- Modify: `src/components/follow-along.module.css`

- [ ] Copy the Madina Quranic file from `open-quran-view`; record its SHA-256 and upstream provenance in `docs/follow-along/data-sources.md`.
- [ ] Add:

```css
@font-face {
  font-family: 'DigitalKhatt Madina';
  src: url('/fonts/digitalkhatt-madina.otf') format('opentype');
  font-display: swap;
}

.line[data-scripture-font='digitalkhatt'] {
  font-family:
    'DigitalKhatt Madina', var(--font-amiri), 'Scheherazade New',
    'Noto Naskh Arabic', serif;
}
```

The base `.line` keeps Amiri for callers that do not pass a face; the follow-along default is DigitalKhatt. The marker font (`AyatMarker`) is untouched.

## Phase 2: Atom, Settings control, locales

**Files:**

- Modify: `src/jotai/atom.ts`
- Modify: `src/app/(ar)/settings/page.tsx`
- Modify: `src/locales/ar.json`, `en.json`, `de.json`

**Interfaces:**

- Produces `ScriptureFont = 'amiri' | 'digitalkhatt'`.
- Produces `scriptureFontAtom = createAtomWithStorage<ScriptureFont>('scripture-font', 'amiri', { getOnInit: true })`.

- [ ] Add the atom next to `followAlongLineAtom`.
- [ ] In the Follow-along settings group, add a row labelled “Mushaf font” with the existing `Segmented` control:
  - Amiri
  - DigitalKhatt Madina
- [ ] Add locale keys:
  - `settings.scriptureFont` — `خط المصحف` / `Mushaf font` / `Mushaf-Schrift`
  - `settings.scriptureFontDescription` — one line explaining the choice
  - `settings.scriptureFontAmiri`, `settings.scriptureFontDigitalKhatt`
- [ ] Hide or disable the row when follow-along is off? No: the preference can be set before enabling the line, and the same atom can later apply to any scripture view.

## Phase 3: Apply the face and per-font metrics

**Files:**

- Modify: `src/components/follow-along-panel.tsx`
- Modify: `src/components/quran-line.tsx` (only if a font-specific line-height prop is needed)
- Modify: `src/components/follow-along.module.css`

**Interfaces:**

- `QuranLineProps` gains `font?: ScriptureFont`, rendered as `data-scripture-font`.
- A small map:

```ts
const SCRIPTURE_METRICS = {
  amiri: { maxFontSize: 20, minFontSize: 10, lineHeight: 1.9 },
  digitalkhatt: { maxFontSize: 21, minFontSize: 10, lineHeight: 1.8 },
} as const;
```

- [ ] The panel reads `scriptureFontAtom`, passes `font` and the mapped sizes to `QuranLine`.
- [ ] Set `--line-height` on the line from the metrics (or a `data-scripture-font` CSS rule).
- [ ] The fit measurement stays font-agnostic; only the max/min and line-height change.
- [ ] Keep the marker at `1.6em` and re-check its spacing with both faces.

## Phase 4: Word lead setting (default off)

The code name is **anticipation**, not L-cut. The visual leads the audio, which is the mirror of an L-cut; “anticipation” is unambiguous.

**Files:**

- Modify: `src/services/follow-along/index.ts`
- Modify: `src/components/follow-along-panel.tsx`
- Test: `src/services/follow-along/index.test.ts`, `src/components/follow-along-panel.test.tsx`

**Interfaces:**

- `WORD_ANTICIPATION_MS` becomes `0` by default; the setting offers `500` and `1000`.
- The panel computes one clock position and uses it for both lookups:

```ts
const positionMs = timeMs + WORD_ANTICIPATION_MS;
const ayah = ayahAt(data.timings, positionMs) ?? 1;
const providerWord = wordAt(repairedAyah.words, positionMs);
```

- [ ] Change the constant and update its comment to say why zero is the default.
- [ ] Apply `positionMs` to `ayahAt` and `wordAt`; do not add the offset twice.
- [ ] Keep the existing hold-on-silence rule: if `wordAt` returns null and the ayah has not changed, keep the last stored word.
- [ ] Tests:
  - A word starting 500 ms in the future is current when the clock is 500 ms before its start (with 0.5 s anticipation).
  - A word that ended more than 0.5 s ago is no longer current.
  - The ayah lookup and word lookup use the same `positionMs`, so the line and the highlight do not disagree at an ayah boundary.
- [ ] If the chosen lead reads too far ahead on a phone, keep the preference (`0 / 0.5 / 1 s`); do not silently lower it.

## Phase 5: Tests, visual pass, docs

- [ ] Atom persistence test (storage key `scripture-font`, default `digitalkhatt`).
- [ ] Settings test: selecting DigitalKhatt writes the atom; the control reflects the stored value.
- [ ] Panel test: the selected face becomes `data-scripture-font`, and the Amiri fallback is present.
- [ ] Visual pass at 320 / 390 / 512 px, light and dark:
  - Amiri and DigitalKhatt each render the same line, one row, no overflow.
  - The marker medallion and the ahkam key stay centred.
  - The 11:41 / 12:11 marks fall back to Amiri without tofu.
- [ ] Update `docs/follow-along/mushaf-lines.md` (font section) and `data-sources.md` (font SHA, variant, licence).
- [ ] Add a short note to `docs/follow-along/decisions.md` (D24: two faces; D25: 0.5 s anticipation).

## Phase 6: Build and deploy

- [ ] `yarn check`.
- [ ] `CF_BUILD=true NEXT_PUBLIC_APP_URL=https://open-tarteel.adelpro.workers.dev NEXT_PUBLIC_ENABLE_FOLLOW_ALONG=true NEXT_PUBLIC_IS_PREVIEW=true NEXT_PUBLIC_DISABLE_GUN=true SEO_NOINDEX=true corepack yarn build:cf`.
- [ ] `corepack yarn deploy:cf`.
- [ ] Smoke: `/fonts/digitalkhatt-madina.otf` 200; the settings row switches the line face; a phone-sized screenshot of each face.

## Risks

- **DigitalKhatt licence/provenance:** the Madina Quranic file must be pinned with its OFL text and source. If the exact file cannot be cleared, use Amiri only and keep the picker hidden.
- **Metrics:** DigitalKhatt’s baseline and x-height differ; a size that fits in Amiri may look smaller or taller. The per-font metrics map is the tuning point.
- **Anticipation:** zero is the default; 0.5 s and 1 s are available. Check both leads against the voice before recommending either.
- **Payload:** Amiri is already loaded; DigitalKhatt adds ~1.3 MB OTF. Convert to WOFF2 if the install weight matters.
