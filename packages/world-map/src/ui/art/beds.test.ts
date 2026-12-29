import { describe, expect, it } from 'vitest';
import { bedAt, type Bed } from './beds';

describe('ground that is finer than the tiles', () => {
  const bed: Bed = { ground: [100, 200, 180, 260], scale: 16 };
  const seen = (...spot: [east: number, north: number]) => bedAt(spot, [bed, { ground: [900, 900, 950, 950], scale: 4 }]);

  it('is as fine as it was painted wherever a reader stands on it', () => {
    expect([seen(140, 230), seen(100, 200), seen(180, 260)]).toEqual([16, 16, 16]);
  });

  it('lets a zoom go on towards it as long as it stays in sight, without a step', () => {
    expect(seen(190, 230)).toBe(16);
    expect(seen(280, 230)).toBeCloseTo(4);
    const way = Array.from({ length: 400 }, (_, step) => seen(180 + step / 2, 230));
    expect(Math.max(...way.slice(1).map((fine, step) => Math.log2(way[step] / fine)))).toBeLessThan(0.05);
    expect(seen(-4000, -4000)).toBeLessThan(0.1);
  });
});
