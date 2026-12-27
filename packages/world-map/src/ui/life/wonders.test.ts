import type { Point } from '@daoyuan/world-map/atlas';
import { describe, expect, it } from 'vitest';
import { WONDERS } from '../art/wonders';
import { BREACH, leapAt, SOUND } from './kun';
import { glimmerAt, lateAlong } from './wonders';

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
    const { spine, ridges } = WONDERS.dragon;
    const late = lateAlong(spine);
    const joints = spine.map((joint: Point) => late(joint));
    expect(joints).toEqual([...joints].sort((a, b) => a - b));
    for (const [east, north] of ridges.flat()) {
      expect(late([east, north])).toBeGreaterThanOrEqual(0);
      expect(late([east, north])).toBeLessThan(1);
    }
  });
});

it('takes the Kun head first out of the eastern sea, over the snow and into the western sea', () => {
  const crossing = Array.from({ length: 48 }, (_, beat) => {
    const { at: [east, north], length, spine } = leapAt(beat / 4);
    return { east, nose: north + spine[1] * length, tail: north + spine[spine.length - 3] * length };
  });
  // The snow plain reaches 1750 either side of the meridian, and 4335 north.
  expect(crossing.some(({ east, nose, tail }) => east > 1750 && nose > BREACH[1] && tail < BREACH[1])).toBe(true);
  expect(crossing.some(({ east, nose, tail }) => Math.abs(east) < 1750 && Math.min(nose, tail) > 4335)).toBe(true);
  expect(crossing.some(({ east, nose, tail }) => east < -1750 && nose < SOUND[1] && tail > SOUND[1])).toBe(true);
});
