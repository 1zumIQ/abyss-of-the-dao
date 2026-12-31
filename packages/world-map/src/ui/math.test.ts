import { describe, expect, it } from 'vitest';
import { along, bezier, chance, clamp, wander } from './math';

describe('clamp', () => {
  it('gives the lower bound where the two leave no room', () => {
    expect([clamp(-3), clamp(0.4), clamp(9, 0, 5), clamp(4, 6, 2)]).toEqual([0, 0.4, 5, 6]);
  });
});

describe('along', () => {
  const keys = [[0, 0], [1, 10], [2, 10], [4, 60], [5, 20]] as const;

  it('goes through its keys and never beyond them', () => {
    for (const [time, value] of keys) expect(along(keys, time)).toBeCloseTo(value);
    const values = Array.from({ length: 601 }, (_, step) => along(keys, step / 100 - 0.5));
    expect(Math.min(...values)).toBe(0);
    expect(Math.max(...values)).toBe(60);
    for (let time = 1; time <= 2; time += 0.1) expect(along(keys, time)).toBeCloseTo(10);
  });
});

describe('chance', () => {
  it('spreads evenly over neighbouring keys', () => {
    const shares = Array.from({ length: 10 }, () => 0);
    for (let east = 0; east < 40; east += 1) for (let north = 0; north < 50; north += 1) shares[Math.floor(chance(east, north) * 10)] += 1;
    for (const share of shares) expect(Math.abs(share - 200)).toBeLessThan(60);
  });
});

describe('wander', () => {
  it('never leaps, and never repeats itself', () => {
    const film = Array.from({ length: 400 }, (_, moment) => wander(moment / 20, 7));
    expect(Math.min(...film)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...film)).toBeLessThanOrEqual(1);
    for (const [moment, value] of film.slice(1).entries()) expect(Math.abs(value - film[moment])).toBeLessThan(0.08);
    expect(new Set(Array.from({ length: 20 }, (_, beat) => wander(beat, 7).toFixed(6))).size).toBe(20);
  });
});

describe('bezier', () => {
  it('goes evenly along a straight line', () => {
    const even = bezier(0.25, 0.25, 0.75, 0.75);
    for (const share of [0, 0.1, 0.5, 0.9, 1]) expect(even(share)).toBeCloseTo(share, 3);
  });

  it('knows the halfway points that browsers give for their own easings', () => {
    expect(bezier(0.25, 0.1, 0.25, 1)(0.5)).toBeCloseTo(0.8024, 3);
    expect(bezier(0.42, 0, 1, 1)(0.5)).toBeCloseTo(0.3154, 3);
  });
});
