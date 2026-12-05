import { describe, expect, it } from 'vitest';

import { LinkSource, Riwaya } from '@/types';

import { repairAyah } from '../timings/word-timings';
import { followAlongBlockReason } from './capabilities';

describe('Warsh follow-along gate', () => {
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
});
