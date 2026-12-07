import { Riwaya } from '@/types';

import type { AyahData } from './types';
import { wordSpans } from './words';

/** Display group for a tajweed rule id. */
export type TajweedGroup =
  | 'madd'
  | 'ghunnah'
  | 'qalqalah'
  | 'idgham'
  | 'ikhfa'
  | 'iqlab'
  | 'hamz'
  | 'taqlil'
  | 'lam_raa'
  | 'wasl'
  | 'shams'
  | 'silent';

export interface RiwayaAhkamProfile {
  riwaya: Riwaya;
  /** Ordered display groups shown in AhkamRuleKey and TajweedLegend. */
  groups: readonly TajweedGroup[];
  /** Precedence order when multiple rules cover the same codepoint (first wins). */
  precedence: readonly TajweedGroup[];
  /** Maps raw dataset rule IDs for this riwaya to a display group. */
  ruleToGroup: Readonly<Record<string, TajweedGroup>>;
}

/**
 * Every rule id in the Hafs cpfair dataset. The two idghaam spellings are the
 * dataset's (`mutajanisayn`, `mutaqaribayn`); the historical map used different
 * ones and left 71 annotations unstyled.
 */
export const TAJWEED_RULE_GROUPS: Readonly<Record<string, TajweedGroup>> = {
  madd_2: 'madd',
  madd_246: 'madd',
  madd_6: 'madd',
  madd_muttasil: 'madd',
  madd_munfasil: 'madd',
  ghunnah: 'ghunnah',
  qalqalah: 'qalqalah',
  idghaam_ghunnah: 'idgham',
  idghaam_no_ghunnah: 'idgham',
  idghaam_shafawi: 'idgham',
  idghaam_mutajanisayn: 'idgham',
  idghaam_mutaqaribayn: 'idgham',
  ikhfa: 'ikhfa',
  ikhfa_shafawi: 'ikhfa',
  iqlab: 'iqlab',
  hamzat_wasl: 'wasl',
  lam_shamsiyyah: 'shams',
  silent: 'silent',
};

/**
 * Every mapped rule id in the Warsh (tariq al-Azraq) dataset from
 * quranic-phonemizer. Rare lexical marks (e.g. `ishmam`, 4 occurrences) stay
 * unmapped so they remain uncoloured without crowding the rule key.
 */
export const WARSH_RULE_GROUPS: Readonly<Record<string, TajweedGroup>> = {
  madd_muttasil: 'madd',
  madd_munfasil: 'madd',
  madd_lazim: 'madd',
  madd_arid_lissukun: 'madd',
  madd_leen: 'madd',
  madd_silah: 'madd',
  madd_badal: 'madd',
  madd_mim_al_jam: 'madd',
  madd_leen_mahmuz: 'madd',
  madd_yaa_zawaid: 'madd',
  ghunnah_mushaddadah: 'ghunnah',
  qalqala_sughra: 'qalqalah',
  qalqala_kubra: 'qalqalah',
  qalqala_akbar: 'qalqalah',
  idgham_bi_ghunnah: 'idgham',
  idgham_bila_ghunnah: 'idgham',
  idgham_shafawi: 'idgham',
  idgham_mutajanisayn_kamil: 'idgham',
  idgham_mutajanisayn_naqis: 'idgham',
  idgham_mutaqaribayn: 'idgham',
  ikhfaa: 'ikhfa',
  ikhfaa_shafawi: 'ikhfa',
  iqlab: 'iqlab',
  naql: 'hamz',
  ibdal_hamza: 'hamz',
  tashil: 'hamz',
  taqlil: 'taqlil',
  imala: 'taqlil',
  warsh_lam_taghliz: 'lam_raa',
  warsh_raa_tarqeeq: 'lam_raa',
};

/**
 * The Hafs rules that describe a sound the reciter makes: madd, ghunnah,
 * qalqalah, idgham, ikhfa, iqlab.
 *
 * The dataset also annotates `hamzat_wasl`, `lam_shamsiyyah` and `silent`, which
 * are facts about how the text is written and where a reading starts, not about
 * the voice. Those stay uncoloured: only an ahkam is worth marking on the line.
 */
export const AHKAM_GROUPS: readonly TajweedGroup[] = [
  'madd',
  'ghunnah',
  'qalqalah',
  'idgham',
  'ikhfa',
  'iqlab',
];

/**
 * Option W1: 6 shared ahkam plus the 3 Warsh al-Azraq pillars (naql/ibdal/tashil,
 * taqlil/imala, and conditional lam taghliz / raa tarqeeq).
 */
export const WARSH_AHKAM_GROUPS: readonly TajweedGroup[] = [
  ...AHKAM_GROUPS,
  'hamz',
  'taqlil',
  'lam_raa',
];

const WARSH_AHKAM_PRECEDENCE: readonly TajweedGroup[] = [
  'taqlil',
  'hamz',
  'lam_raa',
  'qalqalah',
  'iqlab',
  'ikhfa',
  'idgham',
  'ghunnah',
  'madd',
];

const HAFS_PROFILE: RiwayaAhkamProfile = {
  riwaya: Riwaya.Hafs,
  groups: AHKAM_GROUPS,
  precedence: AHKAM_GROUPS,
  ruleToGroup: TAJWEED_RULE_GROUPS,
};

const WARSH_PROFILE: RiwayaAhkamProfile = {
  riwaya: Riwaya.Warsh,
  groups: WARSH_AHKAM_GROUPS,
  precedence: WARSH_AHKAM_PRECEDENCE,
  ruleToGroup: WARSH_RULE_GROUPS,
};

const AHKAM_SET_BY_RIWAYA: ReadonlyMap<Riwaya, ReadonlySet<TajweedGroup>> =
  new Map([
    [Riwaya.Hafs, new Set(AHKAM_GROUPS)],
    [Riwaya.Warsh, new Set(WARSH_AHKAM_GROUPS)],
  ]);

export function ahkamProfileForRiwaya(
  riwaya: Riwaya
): RiwayaAhkamProfile | null {
  if (riwaya === Riwaya.Hafs) return HAFS_PROFILE;
  if (riwaya === Riwaya.Warsh) return WARSH_PROFILE;
  return null;
}

export const isAhkamGroup = (
  group: TajweedGroup,
  riwaya: Riwaya = Riwaya.Hafs
): boolean => Boolean(AHKAM_SET_BY_RIWAYA.get(riwaya)?.has(group));

export const TAJWEED_LABELS: Readonly<
  Record<TajweedGroup, { ar: string; en: string }>
> = {
  madd: { ar: 'مد', en: 'Madd' },
  ghunnah: { ar: 'غنة', en: 'Ghunnah' },
  qalqalah: { ar: 'قلقلة', en: 'Qalqalah' },
  idgham: { ar: 'إدغام', en: 'Idgham' },
  ikhfa: { ar: 'إخفاء', en: 'Ikhfa' },
  iqlab: { ar: 'إقلاب', en: 'Iqlab' },
  hamz: { ar: 'نقل وإبدال', en: 'Naql & Ibdal' },
  taqlil: { ar: 'تقليل وإمالة', en: 'Taqlil & Imala' },
  lam_raa: { ar: 'تغليظ وترقيق', en: 'Lam & Raa' },
  wasl: { ar: 'وصل', en: 'Wasl' },
  shams: { ar: 'شمسية', en: 'Shamsiyyah' },
  silent: { ar: 'صامت', en: 'Silent' },
};

/**
 * Colour per group. A CSS variable wins when the theme sets one, so light and
 * dark palettes can tune contrast without touching the component.
 */
export const TAJWEED_COLORS: Readonly<Record<TajweedGroup, string>> = {
  madd: 'var(--tajweed-madd, #e0a63c)',
  ghunnah: 'var(--tajweed-ghunnah, #58b4ae)',
  qalqalah: 'var(--tajweed-qalqalah, #d96a6a)',
  idgham: 'var(--tajweed-idgham, #8f7fd4)',
  ikhfa: 'var(--tajweed-ikhfa, #6a9fd9)',
  iqlab: 'var(--tajweed-iqlab, #d98fc4)',
  hamz: 'var(--tajweed-hamz, #357a1c)',
  taqlil: 'var(--tajweed-taqlil, #b84a0c)',
  lam_raa: 'var(--tajweed-lam-raa, #1d4f91)',
  wasl: 'var(--tajweed-wasl, #9aa4b2)',
  shams: 'var(--tajweed-shams, #c9b458)',
  silent: 'var(--tajweed-silent, #8b93a1)',
};

export const ruleGroup = (
  rule: string | null | undefined,
  riwaya: Riwaya = Riwaya.Hafs
): TajweedGroup | null => {
  if (!rule) return null;
  const profile = ahkamProfileForRiwaya(riwaya);
  if (!profile) return null;
  return profile.ruleToGroup[rule] ?? null;
};

/** Every distinct rule group covering one word, in first-seen order. */
export const ruleGroupsForWord = (
  chars: readonly {
    rule?: string | null;
    rules?: readonly string[];
  }[],
  riwaya: Riwaya = Riwaya.Hafs
): Set<TajweedGroup> => {
  const groups = new Set<TajweedGroup>();
  for (const char of chars) {
    const candidates =
      char.rules && char.rules.length > 0
        ? char.rules
        : char.rule
          ? [char.rule]
          : [];
    for (const candidate of candidates) {
      const group = ruleGroup(candidate, riwaya);
      if (group) groups.add(group);
    }
  }
  return groups;
};

export interface AyahChar {
  ch: string;
  /** Winning rule id that colours this codepoint, or null. */
  rule: string | null;
  /** All raw rule ids covering this codepoint, preserving overlaps. */
  rules: readonly string[];
}

const pickWinningRule = (
  rules: readonly string[],
  riwaya: Riwaya
): string | null => {
  if (rules.length === 0) return null;
  if (riwaya === Riwaya.Hafs || rules.length === 1) {
    return rules[rules.length - 1] ?? null;
  }
  const profile = ahkamProfileForRiwaya(riwaya);
  if (!profile) return rules[rules.length - 1] ?? null;

  let bestRule = rules[0] ?? null;
  let bestRank = Number.MAX_SAFE_INTEGER;
  for (const rule of rules) {
    const group = profile.ruleToGroup[rule];
    const rank = group ? profile.precedence.indexOf(group) : -1;
    const effectiveRank = rank >= 0 ? rank : Number.MAX_SAFE_INTEGER;
    if (effectiveRank < bestRank) {
      bestRule = rule;
      bestRank = effectiveRank;
    }
  }
  return bestRule;
};

/**
 * One entry per codepoint, preserving all covering rules and selecting a
 * single display rule. For Hafs, later annotations win where ranges overlap,
 * matching cpfair's precedence. For Warsh, the profile precedence picks the
 * glyph colour while keeping all overlapping rules on `rules`.
 */
export function ayahChars(
  ayah: AyahData,
  riwaya: Riwaya = Riwaya.Hafs
): AyahChar[] {
  const rulesAt: string[][] = Array.from({ length: ayah.t.length }, () => []);
  for (const [rule, start, end] of ayah.r) {
    for (
      let index = Math.max(0, start);
      index < Math.min(end, ayah.t.length);
      index++
    ) {
      if (!rulesAt[index].includes(rule)) {
        rulesAt[index].push(rule);
      }
    }
  }
  return Array.from(ayah.t, (ch, index) => {
    const rules = rulesAt[index];
    return {
      ch,
      rule: pickWinningRule(rules, riwaya),
      rules,
    };
  });
}

export interface AyahWordChars {
  storedIndex: number;
  chars: AyahChar[];
}

/** Split an ayah into its stored words, each with per-character rules. */
export function ayahWordChars(
  ayah: AyahData,
  riwaya: Riwaya = Riwaya.Hafs
): AyahWordChars[] {
  const chars = ayahChars(ayah, riwaya);
  return wordSpans(ayah.t).map(({ start, end }, position) => ({
    storedIndex: position + 1,
    chars: chars.slice(start, end),
  }));
}
