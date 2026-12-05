import { describe, expect, it } from 'vitest';

import { Riwaya } from '@/types';

import { fontForRiwaya } from './scripture-font';

describe('fontForRiwaya', () => {
  it('uses the Warsh face only for Warsh reciters', () => {
    expect(fontForRiwaya(Riwaya.Warsh, 'digitalkhatt', 'warsh')).toBe('warsh');
    expect(fontForRiwaya(Riwaya.Warsh, 'digitalkhatt', 'amiri')).toBe('amiri');
    expect(fontForRiwaya(Riwaya.Hafs, 'digitalkhatt', 'warsh')).toBe(
      'digitalkhatt'
    );
    expect(fontForRiwaya(Riwaya.Qaloon, 'digitalkhatt', 'warsh')).toBe('amiri');
  });
});
