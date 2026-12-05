# Warsh follow-along design

Date: 2026-12-05
Status: approved by human partner for planning

## Intent

Extend the existing follow-along mode to Warsh ʿan Nāfiʿ using the same data
technique as Hafs: pinned verbatim text, a derived word index, repaired provider
timings, and the unchanged `QuranLine` renderer. Ship first with the ayah-line
fallback (no printed Warsh line layout), letter-level tajweed colours off until
the attribution layer is complete.

## Approved decisions

- **Faces:** Amiri regular (OFL 1.1, already bundled via `next/font`) and
  KFGQPC Warsh Uthmanic Script. Amiri Quran is rejected: it lacks `U+065E` and
  `U+06D2` from the Warsh corpus.
- **Settings UI:** two separate persisted face controls, not one filtered
  selector: "Hafs face" (DigitalKhatt / Amiri) and "Warsh face"
  (KFGQPC Warsh / Amiri). This lets a listener preconfigure both riwayat and
  removes invalid face/riwaya combinations.
- **KFGQPC font:** bundle the unmodified file only. Its embedded EULA grants
  use/copy/distribute free of cost and forbids sale, modification, alteration
  and reverse engineering. Ship the EULA verbatim as
  `public/fonts/KFGQPC-WARSH-EULA.txt`.
- **Text source:** QUD phonemizer normalized King Fahd Warsh corpus,
  `corpus_sources/warsh/scripts/king-fahd/quran.json`, SHA-256
  `c65267308a52de126376c0fa9a3e1e04532e090c7eb578cc3d78c074f4b4302d`.
  6,214 verses / 77,425 words. Upstream pin from the repo README:
  `c6017e688cc599d88f6fdb1a19cafc9c51d024b3530955f1a878f17d26b9bcbc`.
- **Font file:** SHA-256
  `57e48b5ac7bd7c17fb1f727853376dc9fd01e49d7cfad4dc851981991159cca1`, the
  identical blob shipped by QUD phonemizer and Misraj renderer.
- **Timing source:** MP3Quran v4 only. Five recitations carry `warsh_an_nafi`
  (`14, 16, 26, 27, 50`); reciter 14 has full 114-surah coverage. A live probe
  over surahs 1, 2, 5, 18, 55, 67, 87, 114 found zero word-count mismatches
  against the QUD corpus. Quran Foundation's public catalogue exposes only
  Hafs reciters and is out of scope.
- **Gate:** Warsh is opt-in and audited per recitation, never enabled by merely
  removing the Hafs check. Default off. Only MP3Quran v4 recitations that pass
  the probe are selectable.
- **Colours:** no Warsh tajweed annotations ship yet. The phonemizer's Warsh
  workstream 13 still reports 23 verse-level blockers, so a 100% letter-level
  overlay is not claimed. The ahkam key is hidden for Warsh.
- **Line layout:** Hafs printed-line layout stays as-is. Warsh uses the existing
  ayah-line fallback path. Printed Warsh line membership is a later project.

## Goals

- Load Warsh text through the same `loadSurah(surah, { basePath })` loader.
- Reuse `repairAyah`, `groupByAyah`, `wordAt`, `ayahAt` and `QuranLine`
  unchanged.
- Let a user choose Amiri or KFGQPC Warsh for the Warsh line, and keep
  DigitalKhatt for Hafs.
- Fail the build when a pinned hash, word count, font coverage or ayah-map
  invariant drifts.

## Non-goals / anti-goals

- No recitation judgement, scoring, or mistake detection.
- No Warsh tajweed colours until the overlay is complete.
- No page-glyph fonts (`P001.ttf`, QCF-style) — they cannot carry per-character
  rule ranges (same reason as D24).
- No substitution of Hafs text under Warsh audio.
- No modification, subsetting or re-encoding of the KFGQPC font.

## Constraints

- Verbatim text; derive indices, never store them as text.
- Keep repetitions as interval lists; drop malformed/out-of-range rows; 85%
  per-ayah coverage fallback.
- Offline-first: all fonts and data ship locally.
- All three locales (`ar`, `en`, `de`) stay in sync.
- Every percentage and hash in the UI comes from the manifest.
- The renderer and timing engine remain riwaya-agnostic.
