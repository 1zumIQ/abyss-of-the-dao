import { describe, expect, it } from 'vitest';
import type { Vein } from '../life/living';
import { airOf, linesOf } from './ribbons';

describe('linesOf', () => {
  const vein = (paths: Vein['paths'], more: Partial<Vein> = {}): Vein => ({ kind: 'vein', paths, hue: [1, 1, 1], width: 1, gap: 10, tail: 3, speed: 2, strength: 1, ...more });
  const starts = (layer: Vein) => linesOf(layer).map(([{ along }]) => along);

  it('gives every line lights of its own', () => {
    const [first, second] = starts(vein([[[0, 0], [10, 0]], [[0, 5], [10, 5]]]));
    expect(first).toBe(0);
    expect(second % 10).not.toBeCloseTo(0);
  });

  it('leads a light onward to the next line, over the way between them', () => {
    expect(starts(vein([[[0, 0], [10, 0]], [[14, 0], [20, 0]]], { onward: true }))[1]).toBeCloseTo(14);
  });

  it('hands a light to a branch where it leaves the trunk', () => {
    const [, branch, apart] = starts(vein([[[0, 0], [20, 0]], [[8, 0.5], [8, 9]], [[8, 40], [8, 50]]], { join: 1 }));
    expect(branch).toBeCloseTo(8, 0);
    expect(apart).toBeCloseTo(2 * 10 * 7.3);
  });
});

describe('airOf', () => {
  const corner = linesOf({ kind: 'vein', paths: [[[0, 0], [15, 0], [30, 0], [30, 15], [30, 30]]], hue: [1, 1, 1], width: 1, gap: 10, tail: 3, speed: 2, strength: 1 })[0];

  it('begins and ends where its line does', () => {
    const air = airOf(corner, 8);
    for (const end of [0, corner.length - 1]) {
      expect(air[end].x).toBeCloseTo(corner[end].x);
      expect(air[end].y).toBeCloseTo(corner[end].y);
    }
  });

  it('rounds a corner as widely as the light reaches', () => {
    const middle = Math.floor(corner.length / 2);
    const inside = ({ x, y }: { x: number; y: number }) => (30 - x + y) / Math.SQRT2;
    expect(inside(corner[middle])).toBeCloseTo(0);
    expect(inside(airOf(corner, 8)[middle])).toBeGreaterThan(1);
    expect(inside(airOf(corner, 14)[middle])).toBeGreaterThan(inside(airOf(corner, 8)[middle]) * 1.5);
  });
});
