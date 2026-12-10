import { describe, expect, it } from 'vitest';

import { clampStartTime, parseStartTime } from './start-time';

describe('start-time helpers', () => {
  it('parses valid non-negative start times', () => {
    expect(parseStartTime('0')).toBe(0);
    expect(parseStartTime('42')).toBe(42);
    expect(parseStartTime(' 12.5 ')).toBe(12.5);
  });

  it('ignores missing, non-numeric, and negative values', () => {
    expect(parseStartTime(null)).toBeUndefined();
    expect(parseStartTime(undefined)).toBeUndefined();
    expect(parseStartTime('')).toBeUndefined();
    expect(parseStartTime('abc')).toBeUndefined();
    expect(parseStartTime('NaN')).toBeUndefined();
    expect(parseStartTime('Infinity')).toBeUndefined();
    expect(parseStartTime('-5')).toBeUndefined();
  });

  it('clamps start time to track duration', () => {
    expect(clampStartTime(30, 120)).toBe(30);
    expect(clampStartTime(500, 120)).toBe(120);
    expect(clampStartTime(-10, 120)).toBe(0);
    expect(clampStartTime(45, 0)).toBe(45);
  });
});
