import { describe, expect, it } from 'vitest';

import { resolveWarshAyah, type WarshAyahMap } from './warsh';

const map: WarshAyahMap = {
  schema: 1,
  mapping: { '2:1': 1, '2:2': 2 },
};

describe('resolveWarshAyah', () => {
  it('maps a normal ayah and marks an absent one as null', () => {
    expect(resolveWarshAyah(map, 2, 1)).toBe(1);
    expect(resolveWarshAyah(map, 2, 286)).toBeNull();
  });
});
