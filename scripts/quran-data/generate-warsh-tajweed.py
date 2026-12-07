#!/usr/bin/env python3
"""Generate pinned Warsh (tariq al-Azraq) tajweed annotations.

Requires quranic-phonemizer==3.0.5. Emits raw rule IDs only when the
phonemizer's exact output text is byte-identical to the pinned QUD King Fahd
Warsh corpus. Excludes noisy orthographic/baseline rules (madd_tabii, izhar,
lam_qamariyyah, lam_shamsiyyah, hamza_wasl_*, waqf_*, iltiqa_*,
idgham_mutamathilayn, madd_iwad) and derives Warsh-specific weight rules:
  - warsh_lam_taghliz: heavy lam after sad/tah/zah (excluding Lafz al-Jalalah)
  - warsh_raa_tarqeeq: light raa
"""

import argparse
import hashlib
import importlib.metadata
import json
import re
from collections import Counter
from pathlib import Path

from quranic_phonemizer import Phonemizer

PHONEMIZER_VERSION = "3.0.5"
TEXT = Path("data/sources/warsh-text.json")
OUTPUT = Path("data/sources/warsh-tajweed.json")

KEEP_RAW_RULES = frozenset(
    {
        "madd_muttasil",
        "madd_munfasil",
        "madd_lazim",
        "madd_arid_lissukun",
        "madd_leen",
        "madd_silah",
        "madd_badal",
        "madd_mim_al_jam",
        "madd_leen_mahmuz",
        "madd_yaa_zawaid",
        "ghunnah_mushaddadah",
        "qalqala_sughra",
        "qalqala_kubra",
        "qalqala_akbar",
        "idgham_bi_ghunnah",
        "idgham_bila_ghunnah",
        "idgham_shafawi",
        "idgham_mutajanisayn_kamil",
        "idgham_mutajanisayn_naqis",
        "idgham_mutaqaribayn",
        "ikhfaa",
        "ikhfaa_shafawi",
        "iqlab",
        "naql",
        "ibdal_hamza",
        "tashil",
        "taqlil",
        "imala",
        "ishmam",
    }
)

ALL_OUTPUT_RULES = sorted(
    KEEP_RAW_RULES | {"warsh_lam_taghliz", "warsh_raa_tarqeeq"}
)

DIACRITICS_RE = re.compile(r"[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640]")
DIVINE_NAME_RE = re.compile(r"^(?:و|ف|ب|ت|أ|ا|ل|ء)*(?:ا?لله|اللهم|لله)$")
TAGHLIZ_TRIGGERS = ("ص", "ط", "ظ")


def sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def skeleton(word: str) -> str:
    return DIACRITICS_RE.sub("", word)


def is_warsh_lam_taghliz(word_text: str) -> bool:
    sk = skeleton(word_text)
    if DIVINE_NAME_RE.match(sk):
        return False
    last_lam = sk.rfind("ل")
    if last_lam < 0 or not any(ch in sk[:last_lam] for ch in TAGHLIZ_TRIGGERS):
        raise AssertionError(
            f"Unexpected non-trigger tafkheem on lam in word {word_text!r} (skeleton={sk!r})"
        )
    return True


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--check", action="store_true")
    parser.add_argument("--limit", type=int)
    parser.add_argument("--allow-blocked", action="store_true")
    args = parser.parse_args()

    installed = importlib.metadata.version("quranic-phonemizer")
    if installed != PHONEMIZER_VERSION:
        raise SystemExit(
            f"expected quranic-phonemizer=={PHONEMIZER_VERSION}, got {installed}"
        )

    corpus = json.loads(TEXT.read_text(encoding="utf-8"))
    verses: dict[tuple[int, int], list[dict]] = {}
    for record in corpus.values():
        key = (int(record["surah"]), int(record["ayah"]))
        verses.setdefault(key, []).append(record)
    for words in verses.values():
        words.sort(key=lambda word: word["id"])

    reader = Phonemizer(riwayah="warsh", script="uthmani", stop_edition=None)
    keys = sorted(verses)
    if args.limit:
        keys = keys[: args.limit]

    canon_digest = None
    variant = None
    rule_counts: Counter[str] = Counter()
    verses_out = []
    blocked = []

    for surah, ayah in keys:
        text = " ".join(word["text"] for word in verses[(surah, ayah)])
        ref = f"{surah}:{ayah}"
        try:
            result = reader.analyse(ref)
        except Exception as exc:
            blocked.append([ref, f"analyse:{type(exc).__name__}"])
            verses_out.append({"surah": surah, "ayah": ayah, "annotations": []})
            continue

        if result.text() != text:
            blocked.append([ref, "text_mismatch"])
            verses_out.append({"surah": surah, "ayah": ayah, "annotations": []})
            continue

        analysis = result.analysis
        if canon_digest is None:
            canon_digest = analysis.canon_digest
            variant = dict(analysis.variant)

        rules = {occ.id.value: occ.rule_id.value for occ in result.rule_occurrences}
        seen: set[tuple[str, int, int]] = set()
        found: list[list[object]] = []

        for unit in result.source().units:
            if not unit.ranges:
                continue
            unit_rules = {
                rules[occ_id.value]
                for occ_id in unit.rule_occurrence_ids
                if occ_id.value in rules
            }
            emitted: list[str] = [r for r in unit_rules if r in KEEP_RAW_RULES]

            if "tafkheem" in unit_rules and "ل" in unit.text:
                word_text = analysis.words[unit.word_id.value].text
                if is_warsh_lam_taghliz(word_text):
                    emitted.append("warsh_lam_taghliz")

            if "tarqeeq" in unit_rules and "ر" in unit.text:
                emitted.append("warsh_raa_tarqeeq")

            for rule_id in emitted:
                for start, end in unit.ranges:
                    if not (0 <= start < end <= len(text)):
                        raise AssertionError(
                            f"{ref}: out-of-range {rule_id} [{start}, {end}) for len={len(text)}"
                        )
                    key_tuple = (rule_id, start, end)
                    if key_tuple not in seen:
                        seen.add(key_tuple)
                        found.append([rule_id, start, end])
                        rule_counts[rule_id] += 1

        found.sort(key=lambda row: (int(row[1]), int(row[2]), str(row[0])))
        verses_out.append({"surah": surah, "ayah": ayah, "annotations": found})

    if blocked and not args.allow_blocked:
        raise SystemExit(f"warsh tajweed generation blocked on {len(blocked)} verse(s): {blocked[:5]}")

    annotated_verses = sum(1 for v in verses_out if v["annotations"])
    total_annotations = sum(len(v["annotations"]) for v in verses_out)

    output = {
        "schema": 1,
        "phonemizer": PHONEMIZER_VERSION,
        "riwayah": "warsh",
        "tariq": "al-azraq",
        "canonDigest": canon_digest,
        "variant": variant,
        "textSha256": sha256(TEXT),
        "rules": ALL_OUTPUT_RULES,
        "totals": {
            "verses": len(verses_out),
            "annotatedVerses": annotated_verses,
            "annotations": total_annotations,
            "blocked": len(blocked),
            "ruleCounts": dict(sorted(rule_counts.items())),
        },
        "blocked": blocked,
        "verses": verses_out,
    }

    payload = json.dumps(output, ensure_ascii=False, separators=(",", ":")) + "\n"
    if args.check:
        current = OUTPUT.read_text(encoding="utf-8")
        if current != payload:
            raise SystemExit("warsh tajweed artifact is stale; regenerate it")
        print(
            f"verified {OUTPUT}: {len(verses_out)} verses, "
            f"{total_annotations} annotations, sha256={hashlib.sha256(payload.encode('utf-8')).hexdigest()}"
        )
    else:
        OUTPUT.write_text(payload, encoding="utf-8")
        print(
            f"wrote {OUTPUT}: {len(verses_out)} verses, "
            f"{annotated_verses} annotated, {total_annotations} annotations, "
            f"{len(blocked)} blocked, canonDigest={canon_digest}, "
            f"sha256={hashlib.sha256(payload.encode('utf-8')).hexdigest()}"
        )


if __name__ == "__main__":
    main()
