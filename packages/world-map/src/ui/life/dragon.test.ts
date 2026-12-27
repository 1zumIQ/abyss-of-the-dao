import type { Point } from '@daoyuan/world-map/atlas';
import { describe, expect, it } from 'vitest';
import { DRAGON } from '../art/dragon';
import { glimmerAt, lateAlong } from './dragon';

describe('glimmerAt', () => {
  const glimmers = Array.from({ length: 6000 }, (_, tenth) => glimmerAt(tenth / 10));

  it('comes again and again, and leaves the eyes dark for most of the time', () => {
    const begins = glimmers.filter((glimmer, tenth) => glimmer > 0 && glimmers[tenth - 1] === 0);
    expect(begins.length).toBeGreaterThan(12);
    expect(glimmers.filter((glimmer) => glimmer === 0).length).toBeGreaterThan(glimmers.length * 0.7);
  });

  it('is faint, and never comes or goes at once', () => {
    expect(Math.max(...glimmers)).toBeLessThan(0.4);
    for (const [tenth, glimmer] of glimmers.slice(1).entries()) expect(Math.abs(glimmer - glimmers[tenth]), `at ${tenth / 10}`).toBeLessThan(0.03);
  });
});

describe('lateAlong', () => {
  it('lets fire run from the first joint of a spine to its last, and to what lies beside it a little later', () => {
    const late = lateAlong([[0, 0], [1000, 0], [1000, 1000]]);
    expect(late([0, 0])).toBe(0);
    expect(late([1000, 1000])).toBeCloseTo(1, 1);
    const [near, far] = [late([500, 60]), late([500, 300])];
    expect(near).toBeCloseTo(0.25, 1);
    expect(far).toBeGreaterThan(near);
    expect(far).toBeLessThan(late([1000, 0]));
  });

  it('gets to the bones of the dragon one after the other', () => {
    const late = lateAlong(DRAGON.spine);
    const joints = DRAGON.spine.map((joint: Point) => late(joint));
    expect(joints).toEqual([...joints].sort((a, b) => a - b));
    for (const [east, north] of DRAGON.ridges.flat()) {
      expect(late([east, north])).toBeGreaterThanOrEqual(0);
      expect(late([east, north])).toBeLessThan(1);
    }
  });
});
