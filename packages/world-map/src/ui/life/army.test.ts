import { describe, expect, it } from 'vitest';
import { FALLS_ON, FIRST_BANNER, GLIMPSED } from '../art/army';
import { FILMS, FRAMES_A_SECOND } from '../art/films';
import { holds, type Land } from '../art/ground';
import { ARMY_COURSE, driftAt, FALL, FALL_FROM, fallAt, goesByLeft, liesAt, shownAt } from './army';

const LANDS = ['untouched', 'changed'] as const satisfies readonly Land[];
/** Every frame of a screen while it is awake. */
const frames = (land: Land) => Array.from({ length: Math.ceil(ARMY_COURSE.lasts(land) * 60) }, (_, frame) => frame / 60);
const steps = (values: readonly number[]) => values.slice(1).map((value, index) => Math.abs(value - values[index]));

describe('the ice as it falls', () => {
  it('goes in the order in which it breaks', () => {
    const times = Object.values(FALL);
    expect(times).toEqual([...times].sort((a, b) => a - b));
    expect(FALL_FROM).toBeLessThan(FALL.cracks);
  });

  it('is filmed until its snow has settled, while it is still watched', () => {
    const ends = FALL_FROM + FILMS['army-fall'].frames / FRAMES_A_SECOND;
    expect(fallAt(ends - 0.1)?.film).toBe('army-fall');
    expect(fallAt(ends + 0.1)).toBeUndefined();
    expect(ends).toBeGreaterThan(FALL.clears);
    expect(ends).toBeLessThan(ARMY_COURSE.lasts('untouched'));
  });

  it('leaves its new land only once snow hides all of it, and before that clears', () => {
    expect([liesAt(FALL.hidden - 0.01), liesAt(FALL.hidden)]).toEqual(['untouched', 'changed']);
    expect([goesByLeft(FALL.hidden), goesByLeft(FALL.clears)]).toEqual([0, 1]);
  });

  it('shakes the ground around it and no land beyond, and never again once it has fallen', () => {
    const shakes = (land: Land, at: readonly [number, number]) => Math.max(...frames(land).map((since) => ARMY_COURSE.quake(since, land, at)));
    expect(shakes('untouched', [-770, 1550])).toBeGreaterThan(1);
    expect(shakes('untouched', [1500, 0])).toBe(0);
    expect(shakes('changed', [-770, 1550])).toBe(0);
    // It comes to rest before the reader is back.
    expect(ARMY_COURSE.quake(ARMY_COURSE.lasts('untouched') - 3, 'untouched', [-770, 1550])).toBe(0);
  });
});

describe('the camera', () => {
  it.each(LANDS)('goes without a jump, and never faster than one can follow, over the %s land', (land) => {
    const shown = frames(land).map((since) => shownAt(since, land));
    const height = shown.map(([, south, , north]) => north - south);
    const middle = shown.map(([west, , east]) => (west + east) / 2);
    expect(Math.max(...steps(height.map(Math.log2)))).toBeLessThan(0.03);
    expect(Math.max(...steps(middle).map((step, index) => step / height[index]))).toBeLessThan(0.01);
  });

  it.each([['untouched', FALL.clears + 0.8], ['changed', 4]] as const)('is before the first banner when the snow lets go of that, on the %s land', (land, since) => {
    const [west, south, east, north] = shownAt(since, land);
    expect(holds([west, south, east, north], FIRST_BANNER)).toBe(true);
    expect(north - south).toBeLessThan(200);
  });

  it.each(LANDS)('shows the whole host in the end, and stays within what was filmed on the way: the %s land', (land) => {
    const [west, , east] = shownAt(ARMY_COURSE.lasts(land) - 3, land);
    expect(west).toBeLessThan(-1010);
    expect(east).toBeGreaterThan(-520);
    for (const since of frames(land)) {
      const [, south, , north] = shownAt(since, land);
      expect(north).toBeLessThan(FALLS_ON[3]);
      expect(south).toBeGreaterThan(FALLS_ON[1]);
    }
  });
});

describe('the snow on the wall', () => {
  it.each(LANDS)('comes and goes without a jump, and drifts in the end as it did before, on the %s land', (land) => {
    const drifts = frames(land).map((since) => driftAt(since, land));
    for (const part of ['amount', 'gust'] as const) expect(Math.max(...steps(drifts.map((drift) => drift[part])))).toBeLessThan(0.06);
    expect(drifts.at(-1)?.amount).toBeCloseTo(drifts[0].amount, 1);
    expect(drifts.at(-1)?.parted).toBeCloseTo(0, 0);
  });

  it('is gone before the first ice moves, and stays away until the snow of that has settled', () => {
    for (const since of [FALL.cracks, FALL.goes, FALL.clears, 13]) expect(driftAt(since, 'untouched').amount).toBeCloseTo(0);
  });

  it('lets go of the first banner before all else once there is nothing left to fall', () => {
    const parted = [3, 4.5, 9].map((since) => driftAt(since, 'changed').parted);
    expect(parted).toEqual([...parted].sort((a, b) => a - b));
    expect(parted[2]).toBeGreaterThan(400);
  });
});

it('has the banner in the middle of what one sees through the ice', () => {
  const [west, south, east, north] = GLIMPSED;
  expect(Math.hypot(FIRST_BANNER[0] - (west + east) / 2, FIRST_BANNER[1] - (south + north) / 2)).toBeLessThan(40);
});
