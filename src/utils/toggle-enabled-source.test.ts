import { describe, expect, it } from 'vitest';

import { LinkSource } from '@/types';

import { toggleEnabledSource } from './toggle-enabled-source';

describe('toggleEnabledSource', () => {
  it('turns on a provider that is off', () => {
    expect(
      toggleEnabledSource([LinkSource.QURAN_FOUNDATION], LinkSource.ITQAN)
    ).toEqual([LinkSource.QURAN_FOUNDATION, LinkSource.ITQAN]);
  });

  it('turns off a provider that is on', () => {
    expect(
      toggleEnabledSource(
        [LinkSource.QURAN_FOUNDATION, LinkSource.ITQAN],
        LinkSource.ITQAN
      )
    ).toEqual([LinkSource.QURAN_FOUNDATION]);
  });

  it('keeps the last enabled provider', () => {
    const enabled = [LinkSource.ITQAN];

    expect(toggleEnabledSource(enabled, LinkSource.ITQAN)).toBe(enabled);
  });
});
