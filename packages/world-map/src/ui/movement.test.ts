import { describe, expect, it } from 'vitest';
import { FLOATS } from './atmosphere';
import { driftOf } from './movement';

const HOUR = 3600;
const moments = Array.from({ length: HOUR }, (_, second) => second);

describe('driftOf', () => {
  it('keeps every floating thing within its reach', () => {
    for (const float of FLOATS) {
      const drifts = moments.map((clock) => driftOf(float, clock));
      expect(Math.max(...drifts.map(([east]) => Math.abs(east)))).toBeLessThanOrEqual(float.swing ?? 0);
      expect(Math.max(...drifts.map(([, north]) => Math.abs(north)))).toBeLessThanOrEqual(float.rise);
    }
  });

  it('moves less than the air around it can give, so the paint never folds', () => {
    for (const { rise, swing = 0, air } of FLOATS) expect(Math.hypot(rise, swing) / air).toBeLessThan(0.5);
  });

  it('gives each of them a moment of its own', () => {
    const starts = FLOATS.map((float) => driftOf({ ...float, rise: 1, swing: 1 }, 0).join());
    expect(new Set(starts).size).toBe(FLOATS.length);
  });
});
