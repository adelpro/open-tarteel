# Data sources

Everything the mode reads is pinned by identity and hash. A build that cannot
reproduce these digests must fail, not warn.

## 1. Arabic text: Tanzil Uthmani v1.0.2

| Field       | Value                                                              |
| ----------- | ------------------------------------------------------------------ |
| Name        | Tanzil Quran Text (Uthmani, version 1.0.2)                         |
| Origin      | <https://tanzil.net>                                               |
| Pinned copy | `github.com/cpfair/quran-tajweed/files/7281388/quran-uthmani.txt`  |
| SHA-256     | `abe6447a5d29bb126383ba9120628060cf96dc9ef5b402a506fc251f6ed0b9a2` |
| Size        | 1,376,504 bytes, 28 comment lines                                  |
| Records     | 6,236 ayahs, 114 surahs (1:7, 2:286, 9:129, 112:4, 114:6)          |
| Licence     | CC BY 3.0 + Tanzil terms of use                                    |

The file must stay verbatim: no stripping, no normalisation, no reordering. The
basmala stays inside ayah 1 exactly as Tanzil stores it.

Verified: all 6,236 stored ayah strings are byte-identical to this copy.

## 2. Tajweed: cpfair/quran-tajweed

| Field   | Value                                                              |
| ------- | ------------------------------------------------------------------ |
| Repo    | <https://github.com/cpfair/quran-tajweed>                          |
| Commit  | `6689c33bf3d903d1ef75bef62a83750e0a5a7737` (2017-04-16)            |
| Path    | `output/tajweed.hafs.uthmani-pause-sajdah.json`                    |
| SHA-256 | `151d616ad37a4cc21a80f20d5e1104c5b408375107ddd4d71247dea4c05ebf67` |
| Records | 6,236 ayah records, 60,057 annotations, 18 distinct rules          |
| Licence | CC BY 4.0 (annotations)                                            |

Shape: `{annotations: [{rule, start, end}], ayah, surah}` in mushaf order.
Offsets are half-open codepoint ranges into that ayah's text, **basmala
included**. 40 overlapping pairs exist; the later annotation wins when building
a per-character map.

Two rule ids differ from the historical consumer map:
`idghaam_mutajanisayn` and `idghaam_mutaqaribayn` (the map had
`idghaam_mutajaanisain`, `idghaam_mutaqaaribain`), leaving 71 annotations
unstyled until the map is fixed.

## 3. English: Itqan CMS asset 9

| Field            | Value                                                                            |
| ---------------- | -------------------------------------------------------------------------------- |
| Catalogue        | <https://api.cms.itqan.dev/packages/>                                            |
| Package          | `english-translation`, asset_version_id **9**, resolved 1.0.0                    |
| Download         | `storage.cms.itqan.dev/media/uploads/assets/9/versions/None/tr-ab-en_hilali.csv` |
| SHA-256          | `598d2890df64e4246b3f80734b54516b8ea1108fe141da362cfcb4f4ccc23a56`               |
| Internal version | `english_hilali_khan`, `v1.1.1-csv.1`, updated 2025-01-15                        |
| Rows             | 6,236, `id` 1..6236, all ayahs present                                           |
| Publisher field  | IslamHouse (distributor); text: Al-Hilali & Khan, Darussalam                     |
| Licence          | **CC BY-ND**, not verifiable through the API, recorded from the gallery page     |

Real CSV header is `id,sura,aya,translation,footnotes`, not the
`surah,ayah,text` the package metadata declares. Validate the header, never the
manifest.

### CC BY-ND constraints

| Allowed                           | Not allowed                                                     |
| --------------------------------- | --------------------------------------------------------------- |
| Verbatim copies, whole or in part | Edited text                                                     |
| Format shifting for display       | Removing verse numbers or footnote markers from the stored copy |
| Rendering choices in the UI       | Merging commentary into the text                                |

So: one file, unmodified, hash-pinned, header intact. Parsing happens in memory;
the leading `N. ` prefix and `[n]` markers are hidden at render time only.

## 4. Word timings: Quran Foundation

| Field    | Value                                                                    |
| -------- | ------------------------------------------------------------------------ |
| Endpoint | `/content/api/v4/chapter_recitations/{id}/{chapter}?segments=true`       |
| Auth     | OAuth2 client credentials, token at `oauth2.quran.foundation`            |
| Reciters | 14 chapter reciters; id 168 excluded (repeats for children)              |
| Shape    | `audio_file.timestamps[].segments = [[wordIndex, start, end]]` per verse |

OAuth responses return segment times as floats and a negative `duration` field;
never trust `duration`. The public API (`api.quran.com/api/v4`) returns the same
content with integer times.

## 5. Word timings: MP3Quran v4

| Field     | Value                                                                       |
| --------- | --------------------------------------------------------------------------- |
| Endpoint  | `/v4/recitations/{code}/surahs/{n}/word-timings`                            |
| Host      | `api.mp3quran.net` (production v4 API; docs at `docs.mp3quran.net`)         |
| Flag      | `NEXT_PUBLIC_ENABLE_MP3QURAN_V4`                                            |
| Catalogue | 299 recitations, 236 Hafs                                                   |
| Shape     | `data.words = [[ayah, position, start, end, occurrence]]`, `data.estimated` |
| Basmala   | `ayah: 0` row in `ayah-timings`, `-1` istiadhah; absent for surah 1 and 9   |

`occurrence` counts repeated phrases (`1`, `2`, …); `repairAyah` keeps every
occurrence. Quran Foundation single-surah timings also deduplicate `ayah` +
`word` segments into one upstream call and cache publicly for 24h at the API
route (`max-age=86400, stale-while-revalidate=604800`).

## 6. Printed line layout: Quran Foundation

| Field    | Value                                                                          |
| -------- | ------------------------------------------------------------------------------ |
| Endpoint | `api.quran.com/api/v4/verses/by_page/{1..604}`                                 |
| Shape    | `verses[].words[]` with `line_number`, `position`, `char_type_name`            |
| Pinned   | `data/sources/mushaf-layout.json`, SHA-256 in `scripts/quran-data/sources.mjs` |
| Totals   | 604 pages, 8,820 lines, 6,236 ayahs, 77,429 words, 6,236 markers               |
| Licence  | Quran Foundation content terms; the output is line membership only             |

The fetch keys each word by the page it was requested for, not by
`word.page_number`: that field occasionally names the page the verse was
requested from. The source is regenerated with `yarn data:fetch:layout` and
verified offline with `--check`. Details: [mushaf-lines.md](mushaf-lines.md).

## 7. Ayah marker face: Ayat Quran 2

| Field    | Value                                                           |
| -------- | --------------------------------------------------------------- |
| File     | `public/fonts/ayat-quran-2.ttf` (869 KB)                        |
| Designer | elharrak                                                        |
| Source   | <https://www.fontspace.com/ayat-quran-286-font-f111904>         |
| Listed   | FontSpace category **Freeware / Donations**                     |
| Use      | The ayah number medallion `﴾{number}﴿` in the follow-along line |

The font's name table carries the designer's copyright line and a blog URL. The
FontSpace listing is the recorded licence source. Confirm redistribution and
commercial-use terms with the designer before relying on this face outside the
current app; replacing it with an OFL face is the fallback if that confirmation
is not available.

## 8. Scripture face: DigitalKhatt Madina

| Field   | Value                                                                  |
| ------- | ---------------------------------------------------------------------- |
| File    | `public/fonts/digitalkhatt-madina.otf` (1.3 MB)                        |
| Family  | DigitalKhatt Madina Quranic                                            |
| Source  | the `digitalkhatt.otf` shipped by `open-quran-view`                    |
| SHA-256 | `1df4fbe15aeba013a7ce7fcc89cddba1e5ba3798e451dca7aec7bdd53b442aae`     |
| Licence | SIL Open Font License 1.1; text in `public/fonts/OFL-DigitalKhatt.txt` |

This is the optional printed-Madinah face. Amiri remains the fallback and
covers the two marks DigitalKhatt lacks (`U+06EA` at 11:41, `U+06EB` at 12:11).
Use the **Madina Quranic** variant: the upstream `madina.woff2` is the newer
"New Madina" design, and `alshamiyafont` is the 1978 "Old Madina" edition.

## Provider logos (About page)

The four marks in `public/images/providers/` are local typographic wordmarks
drawn for this app, not copied trademark artwork. They are served from the app
so the credits section works offline.

| File                   | Provider         | Source         |
| ---------------------- | ---------------- | -------------- |
| `mp3quran.svg`         | MP3Quran         | local wordmark |
| `quran-foundation.svg` | Quran Foundation | local wordmark |
| `itqan.svg`            | Itqan            | local wordmark |
| `qurani-ai.svg`        | Qurani.ai        | local wordmark |

## Attribution block (About page)

- Tanzil Quran Text (Uthmani v1.0.2): CC BY 3.0 + Tanzil terms.
- quran-tajweed @ `6689c33`: CC BY 4.0.
- Printed line layout: Quran Foundation content API, line membership only.
- Ayah marker face: Ayat Quran 2 by elharrak, FontSpace freeware listing.
- Scripture face: DigitalKhatt Madina Quranic, SIL OFL 1.1.
- English: _The Noble Qur'an_, Al-Hilali & Khan (Darussalam), via QuranEnc -
  CC BY-ND, unmodified.
- Quran.com / Quran Foundation and MP3Quran: provider terms.
  (ICMC 2005).

## 9. Warsh sources (experimental — Warsh via al-Azraq / ورش عن نافع عن طريق الأزرق)

Both the Warsh Qur'an text and the Warsh ahkam tajweed dataset (as well as the
twelve audited MP3Quran v4 recitations) are designed specifically for **Warsh ʿan
Nāfiʿ via ṭarīq al-Azraq (`ورش عن نافع عن طريق الأزرق`)**. The King Fahd Warsh
text carries al-Azraq _taqlil_ dots (`U+06EA`) and _badal_/_naql_ orthography,
and the ahkam registers are authored for al-Azraq; ṭarīq al-Asbahani is
explicitly excluded in both `scripts/probe-warsh-v4.mjs` and
`src/services/reciters/capabilities.ts`.

| Layer            | Source                                                                                                                                                      | Identity / caveat                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Text             | [QUD normalized King Fahd Warsh corpus](https://github.com/QUD-Technologies/quranic-phonemizer/blob/main/corpus_sources/warsh/scripts/king-fahd/quran.json) | SHA-256 `c65267308a52de126376c0fa9a3e1e04532e090c7eb578cc3d78c074f4b4302d`; 6,214 verses / 77,425 words (al-Azraq orthography), no basmala inside ayah 1; upstream URL and licence not recorded by QUD                                                                                                                                                                                                                                                                                                 |
| Tajweed (ahkam)  | `quranic-phonemizer==3.0.5` (`MIT`) → `data/sources/warsh-tajweed.json`                                                                                     | SHA-256 `52af8dd130d4ea90e6c2a4f34a1cc9cea6d826b93de008f291ddbdbc1a71846f`, `canonDigest` `cfd0519a9e2f1d4a190a84ea7f83709b`; 6,214 / 6,214 exact byte matches (0 blocked), 50,083 raw annotations across 6,136 verses; follows the default al-Azraq _taqlil_ profile matching the King Fahd Mushaf; excludes `madd_tabii`, `madd_iwad`, `idgham_mutamathilayn`, orthographic/silent marks, and Lafz al-Jalalah `tafkheem` (matching Hafs); `ishmam` (4 occurrences) is stored raw and left uncoloured |
| Scripture face   | KFGQPC Warsh Uthmanic Script (unmodified)                                                                                                                   | SHA-256 `57e48b5ac7bd7c17fb1f727853376dc9fd01e49d7cfad4dc851981991159cca1`; EULA shipped at `public/fonts/KFGQPC-WARSH-EULA.txt` (use/copy/distribute free, no modification or sale)                                                                                                                                                                                                                                                                                                                   |
| Alternative face | Amiri regular (OFL 1.1)                                                                                                                                     | Covers all 62 Warsh corpus codepoints; Amiri **Quran** is not used (lacks `U+065E` and `U+06D2`)                                                                                                                                                                                                                                                                                                                                                                                                       |
| Word timings     | MP3Quran v4 `warsh_an_nafi` recitations                                                                                                                     | 17 in production catalogue (16 after excluding `tariq.code === 'asbahani'`); 12 al-Azraq recitations pass the ten-surah probe + `alignment.text_source.edition === 'warsh'`, stored as permanent `recitation.code` entries in `src/services/reciters/follow-along-warsh-v4-ids.generated.ts`                                                                                                                                                                                                           |
| Printed lines    | KFGQPC `warsh-2.1.zip` -> `UthmanicWarsh V21.docx` (`data/sources/warsh-mushaf-layout.json`)                                                                | ZIP SHA-256 `45ee1b4f531060aeaca63e426f8ed3fcb8bcc991b0a0ea788d29bbb557b2e5f5`, DOCX SHA-256 `647c7b737fdcde4dff854e6d6b8eebabe4c8c8adb96f3a289f4b0ea2a51c59d8`, output SHA-256 `ca76db2395456bc70265dff0c4801814548da849e3d2b6a2ac8430146a1a7a02`; 604 pages, 8,819 ayah lines, 77,425 word refs, 6,214 markers (0 diffs vs QUD corpus)                                                                                                                                                               |
| Ayah map         | `public/data/quran/warsh/ayah-map.json`                                                                                                                     | Identity over the 6,214 v4 Warsh ayat; unknown keys resolve to `null`                                                                                                                                                                                                                                                                                                                                                                                                                                  |

The build verifies all 62 Warsh corpus codepoints against the bundled font's
cmap, and verifies all 50,083 Warsh tajweed ranges, rule IDs, and 8,819 printed
Warsh lines offline via `yarn data:verify`. Individual al-Azraq reciters may
recite another valid _khilaf_ _wajh_ (such as _fath_ vs _taqlil_ on _dhat
al-yaa_), whereas the text colours follow the pinned al-Azraq _taqlil_ profile
matching the King Fahd Mushaf.
