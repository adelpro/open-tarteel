import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { Riwaya } from '@/types';

import {
  ahkamProfileForRiwaya,
  ayahChars,
  ayahWordChars,
  ruleGroup,
  ruleGroupsForWord,
  TAJWEED_RULE_GROUPS,
  WARSH_AHKAM_GROUPS,
  WARSH_RULE_GROUPS,
} from './rules';
import type { AyahData } from './types';

const DIR = join(process.cwd(), 'public/data/quran');
const WARSH_DIR = join(DIR, 'warsh');

const load = (surah: number): { ayahs: AyahData[] } =>
  JSON.parse(readFileSync(join(DIR, `${surah}.json`), 'utf8'));

const loadWarsh = (surah: number): { ayahs: AyahData[] } =>
  JSON.parse(readFileSync(join(WARSH_DIR, `${surah}.json`), 'utf8'));

describe('tajweed rule map', () => {
  it('covers every rule id that appears in the data', () => {
    const unknown = new Set<string>();
    const rules = new Set<string>();

    for (let surah = 1; surah <= 114; surah++) {
      for (const ayah of load(surah).ayahs) {
        for (const [rule] of ayah.r) {
          rules.add(rule);
          if (!TAJWEED_RULE_GROUPS[rule]) unknown.add(rule);
        }
      }
    }

    expect([...unknown]).toEqual([]);
    expect(rules.size).toBe(18);
  });

  it('maps the two spellings the old map missed', () => {
    expect(ruleGroup('idghaam_mutajanisayn')).toBe('idgham');
    expect(ruleGroup('idghaam_mutaqaribayn')).toBe('idgham');
  });

  it('returns null for unknown and empty rules', () => {
    expect(ruleGroup(null)).toBeNull();
    expect(ruleGroup(undefined)).toBeNull();
    expect(ruleGroup('nope')).toBeNull();
  });

  it('covers every non-ishmam Warsh rule id in the generated data', () => {
    const unknown = new Set<string>();
    const seen = new Set<string>();

    for (let surah = 1; surah <= 114; surah++) {
      for (const ayah of loadWarsh(surah).ayahs) {
        for (const [rule] of ayah.r) {
          seen.add(rule);
          if (rule !== 'ishmam' && !WARSH_RULE_GROUPS[rule]) {
            unknown.add(rule);
          }
        }
      }
    }

    expect([...unknown]).toEqual([]);
    expect(seen.has('warsh_lam_taghliz')).toBe(true);
    expect(seen.has('warsh_raa_tarqeeq')).toBe(true);
    expect(seen.has('taqlil')).toBe(true);
    expect(seen.has('naql')).toBe(true);
    expect(ahkamProfileForRiwaya(Riwaya.Warsh)?.groups).toEqual(
      WARSH_AHKAM_GROUPS
    );
    expect(ahkamProfileForRiwaya(Riwaya.Qaloon)).toBeNull();
  });
});

describe('ayahChars', () => {
  it('places the rule on the exact codepoint', () => {
    const ayah = load(112).ayahs[0];
    const chars = ayahChars(ayah);

    expect(chars).toHaveLength(ayah.t.length);
    expect(chars[49]).toEqual({
      ch: 'ٱ',
      rule: 'hamzat_wasl',
      rules: ['hamzat_wasl'],
    });
    expect(chars[61]).toEqual({
      ch: 'د',
      rule: 'qalqalah',
      rules: ['qalqalah'],
    });
    expect(chars[39]).toEqual({ ch: 'ق', rule: null, rules: [] });
  });

  it('ignores out-of-range annotations instead of crashing', () => {
    const ayah: AyahData = {
      t: 'abc',
      w: 1,
      b: 0,
      r: [['madd_2', 2, 99]],
    };
    expect(ayahChars(ayah).map((char) => char.rule)).toEqual([
      null,
      null,
      'madd_2',
    ]);
  });
});

describe('ayahWordChars', () => {
  it('splits 112:1 into eight words with the basmala first', () => {
    const ayah = load(112).ayahs[0];
    const words = ayahWordChars(ayah);
    const stored = ayah.t.split(' ');

    expect(words).toHaveLength(8);
    expect(words[0].chars.map((char) => char.ch).join('')).toBe(stored[0]);
    expect(words[6].chars.map((char) => char.ch).join('')).toBe(stored[6]);
    expect(words[6].chars[0].rule).toBe('hamzat_wasl');
  });
});

describe('ruleGroupsForWord', () => {
  it('returns every rule group on a word, de-duplicated', () => {
    expect(
      ruleGroupsForWord([
        { rule: 'madd_2' },
        { rule: 'ghunnah' },
        { rule: 'madd_6' },
        { rule: null },
      ])
    ).toEqual(new Set(['madd', 'ghunnah']));
  });

  it('returns an empty set for a word with no annotated rules', () => {
    expect(ruleGroupsForWord([{ rule: null }, { rule: undefined }])).toEqual(
      new Set()
    );
  });

  it('retains all overlapping rule groups on a word', () => {
    expect(
      ruleGroupsForWord(
        [{ rule: 'naql', rules: ['madd_badal', 'naql'] }],
        Riwaya.Warsh
      )
    ).toEqual(new Set(['madd', 'hamz']));
  });
});

describe('Warsh al-Azraq golden verses', () => {
  it('2:2 marks Warsh lam taghliz on الصَّلَوٰةَ and ibdal on يُومِنُونَ', () => {
    const words = ayahWordChars(loadWarsh(2).ayahs[1], Riwaya.Warsh);
    const yuminun = words[1];
    const salah = words[4];

    expect(yuminun.chars.some((c) => c.rule === 'ibdal_hamza')).toBe(true);
    expect(ruleGroupsForWord(yuminun.chars, Riwaya.Warsh)).toEqual(
      new Set(['hamz'])
    );
    expect(
      salah.chars.some((c) => c.ch === 'ل' && c.rule === 'warsh_lam_taghliz')
    ).toBe(true);
  });

  it('2:3 gives naql visual precedence over madd_badal while keeping both in ruleGroupsForWord', () => {
    const words = ayahWordChars(loadWarsh(2).ayahs[2], Riwaya.Warsh);
    const bilakhirah = words.find((w) =>
      w.chars
        .map((c) => c.ch)
        .join('')
        .includes('بِالَاخِرَةِ')
    );
    expect(bilakhirah).toBeDefined();
    if (!bilakhirah) return;

    const overlapChar = bilakhirah.chars.find(
      (c) => c.rules.includes('naql') && c.rules.includes('madd_badal')
    );
    expect(overlapChar).toBeDefined();
    if (!overlapChar) return;
    expect(overlapChar.rule).toBe('naql');
    expect(ruleGroupsForWord(bilakhirah.chars, Riwaya.Warsh)).toEqual(
      new Set(['hamz', 'madd', 'lam_raa'])
    );
  });

  it('2:125 marks taqlil, ghunnah, raa tarqeeq, and ibdal', () => {
    const words = ayahWordChars(loadWarsh(2).ayahs[124], Riwaya.Warsh);
    const nar = words[words.length - 3];
    const bisa = words[words.length - 2];

    expect(ruleGroupsForWord(nar.chars, Riwaya.Warsh)).toEqual(
      new Set(['ghunnah', 'taqlil', 'lam_raa'])
    );
    expect(ruleGroupsForWord(bisa.chars, Riwaya.Warsh)).toEqual(
      new Set(['hamz'])
    );
  });

  it('2:232 follows Hafs and never emits warsh_lam_taghliz on وَاللَّهُ', () => {
    const ayah = loadWarsh(2).ayahs[231];
    expect(ayah.t).toContain('وَاللَّهُ');
    expect(ayah.r.some(([rule]) => rule === 'warsh_lam_taghliz')).toBe(false);
  });

  it('11:41 marks qalqalah, raa tarqeeq, and taqlil on مُجْر۪يٰهَا', () => {
    const words = ayahWordChars(loadWarsh(11).ayahs[40], Riwaya.Warsh);
    const mujrayha = words.find((w) =>
      w.chars
        .map((c) => c.ch)
        .join('')
        .includes('مُجْر۪يٰهَا')
    );
    expect(mujrayha).toBeDefined();
    if (!mujrayha) return;
    expect(ruleGroupsForWord(mujrayha.chars, Riwaya.Warsh)).toEqual(
      new Set(['qalqalah', 'lam_raa', 'taqlil'])
    );
  });

  it('20:1 and 93:1 mark imala and taqlil without being overwritten by madd', () => {
    const surah20 = ayahWordChars(loadWarsh(20).ayahs[0], Riwaya.Warsh);
    expect(ruleGroupsForWord(surah20[0].chars, Riwaya.Warsh)).toEqual(
      new Set(['taqlil'])
    );
    expect(
      ruleGroupsForWord(surah20[surah20.length - 1].chars, Riwaya.Warsh)
    ).toEqual(new Set(['taqlil']));
    expect(ruleGroupsForWord(surah20[4].chars, Riwaya.Warsh)).toEqual(
      new Set(['madd'])
    );

    const surah93 = ayahWordChars(loadWarsh(93).ayahs[0], Riwaya.Warsh);
    expect(surah93[0].chars.some((c) => c.rule === 'taqlil')).toBe(true);
    expect(ruleGroupsForWord(surah93[0].chars, Riwaya.Warsh)).toEqual(
      new Set(['taqlil'])
    );
  });
});
