import { describe, expect, it } from 'vitest';

import { LinkSource, Riwaya } from '@/types';

import { repairAyah } from '../timings/word-timings';
import { followAlongBlockReason } from './capabilities';

describe('Warsh follow-along gate', () => {
  it('blocks Warsh until the recitation is audited and opted in', () => {
    const moshaf = {
      id: '14',
      recitationCode: 'yassen-jazairi/r1',
      riwaya: Riwaya.Warsh,
      hasTimings: true,
    };
    expect(
      followAlongBlockReason(LinkSource.MP3QURAN_V4, moshaf, true, false)
    ).toBe('warsh-unaudited');
    expect(
      followAlongBlockReason(LinkSource.MP3QURAN_V4, moshaf, true, true)
    ).toBeNull();
    expect(
      followAlongBlockReason(LinkSource.MP3QURAN_V4, moshaf, false, true, true)
    ).toBeNull();
    expect(
      followAlongBlockReason(LinkSource.MP3QURAN_V4, moshaf, false, true, false)
    ).toBe('offline');
  });

  it('blocks al-Asbahani Warsh recitations via tariqCode or name even when opted in', () => {
    const asbahaniTariq = {
      id: '177',
      recitationCode: 'yassen-jazairi/r1',
      name: 'وَرْش عَن نَافِع',
      tariqCode: 'asbahani',
      tariqName: 'الأَصْبَهَانِي',
      riwaya: Riwaya.Warsh,
      hasTimings: true,
    };
    const asbahaniAr = {
      id: '14',
      recitationCode: 'yassen-jazairi/r1',
      name: 'ورش عن نافع من طريق أبي بكر الأصبهاني - مرتل',
      riwaya: Riwaya.Warsh,
      hasTimings: true,
    };
    const asbahaniEn = {
      id: '14',
      recitationCode: 'yassen-jazairi/r1',
      name: 'Warsh via al-Asbahani',
      riwaya: Riwaya.Warsh,
      hasTimings: true,
    };
    expect(
      followAlongBlockReason(LinkSource.MP3QURAN_V4, asbahaniTariq, true, true)
    ).toBe('warsh-unaudited');
    expect(
      followAlongBlockReason(LinkSource.MP3QURAN_V4, asbahaniAr, true, true)
    ).toBe('warsh-unaudited');
    expect(
      followAlongBlockReason(LinkSource.MP3QURAN_V4, asbahaniEn, true, true)
    ).toBe('warsh-unaudited');
  });

  it('drops malformed and out-of-range Warsh timing rows', () => {
    const rows = [
      { ayah: 1, word: 1, startMs: 0, endMs: 100 },
      { ayah: 1, word: 99, startMs: 0, endMs: 100 },
      { ayah: 1, word: 2, startMs: 100, endMs: 50 },
    ];
    expect([...repairAyah(rows, 2).words.keys()]).toEqual([1]);
  });
});
