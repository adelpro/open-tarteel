# Decisions

Numbered so later discussions can cite them. Each is a call, not a preference.

| #   | Decision                                                                 | Why                                                                      |
| --- | ------------------------------------------------------------------------ | ------------------------------------------------------------------------ |
| D1  | Ship inside Open Tarteel as a player mode, not a separate package        | One codebase, one release; the provider layer already exists here        |
| D2  | Mode name is تتبّع التلاوة / Follow-along                                | Describes the task; avoids musical framing                               |
| D4  | Store Tanzil text verbatim, never edit it                                | Tanzil terms allow verbatim copies; no modification                      |
| D5  | Word index is derived from the verbatim text, not stored as text         | One coordinate space with tajweed offsets                                |
| D6  | Only word-timing providers can serve the mode                            | Ayah-only providers cannot follow a word                                 |
| D7  | Quran Foundation is locked; MP3Quran v4 is locked to audited recitations | v4 has no word-timing flag, so curation is the only honest gate          |
| D8  | Exclude MP3Quran/QF recitation id 168                                    | Repeats words for children; 5,516 malformed rows                         |
| D9  | Repetitions are index → interval list, not one interval                  | Reciters repeat phrases; first-wins would blank the repeat               |
| D10 | Malformed segment rows are dropped before counting                       | Providers ship `[12231]`-style rows and negative durations               |
| D11 | Fall back to ayah-level below 85% index coverage                         | One threshold, measurable, visible in the About page                     |
| D12 | Hafs only, enforced by `moshaf.riwaya`                                   | No other riwayah has word timings today                                  |
| D13 | English translation is served unmodified                                 | CC BY-ND: no edits, no derived corpus                                    |
| D14 | Percentages are computed at build time and shipped                       | Typed numbers rot; derived ones cannot                                   |
| D17 | Mode is behind `NEXT_PUBLIC_ENABLE_FOLLOW_ALONG`                         | Kill switch, on in staging first                                         |
| D18 | Badge "Word-by-word" only for word _timings_                             | Qurani.ai has word audio, not word timings                               |
| D20 | No durations or harakat counts are displayed                             | Both are scoring inputs; the mode is explicitly not judgement            |
| D21 | The mode is the line; the spectrum is never hidden                       | Pitch drawn on the voice read as judging it; the line is the claim       |
| D22 | The line preference is stored (`follow-along-line`), default on          | A reading preference must survive reloads; off hides the mode            |
| D23 | Render the printed Madinah line, not the active ayah                     | The printed line is the unit a reader sees; the ayah is not              |
| D24 | Two scripture faces: DigitalKhatt default, Amiri fallback                | Printed look by default, reference Naskh and missing-mark fallback       |
| D25 | Word highlight leads by 0.5 s by default, configurable in Settings       | The reader sees the word before hearing it; half a second is the default |

D20 still applies after D21: nothing in the mode displays durations, harakat
counts, or a verdict. The pitch contour and the ahkam rail are deleted, not
parked; see [cleanup-pitch-contour.md](cleanup-pitch-contour.md).

D23 details: line membership is pinned from the Quran Foundation content API and
joined to Tanzil by `(ayah, word ordinal)`, with the basmala offset and the
37:130 merge handled in `src/services/mushaf-lines`. Markers use the Ayat Quran 2
face from `open-quran-view`, not the Quranpedia SVG. Missing layout data or a
timing coverage below 85% falls back to the ayah line. Data and counts:
[mushaf-lines.md](mushaf-lines.md).

D24 details: `scriptureFontAtom` (`scripture-font`) defaults to DigitalKhatt
Madina Quranic and offers Amiri. Amiri stays in the font stack for the two marks
DigitalKhatt lacks. D25 details: `wordAnticipationAtom` (`word-anticipation`)
defaults to 500 ms and offers 0 / 500 / 1000; the panel applies it to both the
ayah and the word lookup.
